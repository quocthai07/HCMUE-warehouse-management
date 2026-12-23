using System.Data;
using System.Runtime.CompilerServices;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockIssues;

[assembly: InternalsVisibleTo("WarehouseManagement.UnitTests")]

namespace WarehouseManagement.Modules.StockRequests;

public class StockRequestService(WarehouseDbContext db, StockService stock)
{
    /// <summary>Danh sách BM02 theo phạm vi vai trò.</summary>
    public Task<object> ListAsync(long actorId, string role, Paging paging, CancellationToken ct)
    {
        var requests = ApplyVisibilityScope(db.Set<StockRequest>().AsNoTracking(), actorId, role)
            .Include(r => r.Lines)
            .OrderByDescending(r => r.CreatedAt)
            .ThenByDescending(r => r.Id);
        return paging.ReadOrAllAsync(requests, rows => ToDtosAsync(rows, ct), ct);
    }

    /// <summary>Chi tiết một BM02. Ngoài phạm vi xem trả null để endpoint trả 404.</summary>
    public async Task<StockRequestDto?> GetAsync(long requestId, long actorId, string role, CancellationToken ct)
    {
        var query = ApplyVisibilityScope(db.Set<StockRequest>().AsNoTracking(), actorId, role);

        var request = await query
            .Include(r => r.Lines)
            .FirstOrDefaultAsync(r => r.Id == requestId, ct);

        if (request is null) return null;
        return (await ToDtosAsync([request], ct))[0];
    }

    /// <summary>FR03 · Người yêu cầu tự lập BM02. Lưu khả dụng lúc lập, chưa giữ tồn.</summary>
    public async Task<StockRequestDto> CreateAsync(CreateStockRequestRequest body, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var fingerprint = Documents.Fingerprint(body with { ClientRequestId = null });
        if (await db.FindCreatedAsync<StockRequest>("STOCK_REQUEST", actorId, body.ClientRequestId, fingerprint, ct) is { } createdId)
            return (await GetAsync(createdId, actorId, "REQUESTER", ct))!;

        var (department, receiver, purpose) = ValidateHeader(body.Department, body.Receiver, body.Purpose);

        // RBTV4: dùng cùng một mốc UTC cho cả kiểm tra ngày cần (theo giờ VN) và CreatedAt.
        var createdAt = Now();
        ValidateNeededOn(body.NeededOn, createdAt);

        // RBTV3: có >= 1 dòng, SKU hợp lệ, không trùng lặp, số lượng > 0.
        var requestedLines = ValidateAndMapLines(body.Lines);
        var skus = requestedLines.Keys.OrderBy(s => s, StringComparer.Ordinal).ToArray();

        // Mục 3.1: khóa items theo SKU tăng dần trước khi đọc tồn khả dụng.
        var items = await stock.LockItemsAsync(skus, ct);

        var unknownSkus = skus.Where(sku => !items.ContainsKey(sku)).ToList();
        if (unknownSkus.Count > 0)
            throw BadRequest($"Mã hàng không tồn tại: {string.Join(", ", unknownSkus)}.");
        var inactiveSkus = skus.Where(sku => !items[sku].IsActive).ToList();
        if (inactiveSkus.Count > 0)
            throw BadRequest($"Mặt hàng đã ngưng áp dụng: {string.Join(", ", inactiveSkus)}.");

        // Kiểm tra tồn khả dụng cho toàn bộ dòng trước khi tạo phiếu (chưa giữ chỗ).
        var shortages = requestedLines
            .OrderBy(kv => kv.Key, StringComparer.Ordinal)
            .Select(kv => (sku: kv.Key, requested: kv.Value, available: items[kv.Key].Available()))
            .Where(x => x.requested > x.available)
            .Select(x => new StockShortage(x.sku, x.requested, x.available))
            .ToList();

        if (shortages.Count > 0)
            throw Conflict(ErrorCodes.InsufficientStock, "Không đủ tồn khả dụng để lập đề xuất.", shortages);

        var request = new StockRequest
        {
            RequesterId = actorId,
            CreatedById = actorId,
            CreatedAt = createdAt,
            Department = department,
            Receiver = receiver,
            Purpose = purpose,
            NeededOn = body.NeededOn,
            Status = StockRequestStatus.Pending,
            ClientRequestId = body.ClientRequestId,
            Lines = requestedLines
                .OrderBy(kv => kv.Key, StringComparer.Ordinal)
                .Select(kv => new StockRequestLine
                {
                    Sku = kv.Key,
                    ItemName = items[kv.Key].Name,
                    Unit = items[kv.Key].Unit,
                    Quantity = kv.Value,
                    AvailableAtCreation = items[kv.Key].Available(),
                })
                .ToList(),
        };

        db.Add(request);
        await db.SaveChangesAsync(ct);
        db.Add(AuditEvent.For("STOCK_REQUEST", request.Id, "CREATE", actorId, null, request.Status, fingerprint: fingerprint));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return (await ToDtosAsync([request], ct))[0];
    }

    /// <summary>FR04 · Quản lý duyệt toàn bộ BM02 và giữ chỗ (tăng Reserved).</summary>
    public async Task<StockRequestDto> ApproveAsync(long requestId, string? ifMatch, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);

        // 1. Khóa dòng BM02 trước để tránh 2 quản lý duyệt/từ chối cùng một phiếu.
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stock_requests WHERE id = {requestId} FOR UPDATE", ct);

        var request = await db.Set<StockRequest>()
            .Include(r => r.Lines)
            .FirstOrDefaultAsync(r => r.Id == requestId, ct)
            ?? throw NotFound("Không tìm thấy đề xuất.");

        // RBTV1: cấm tự duyệt phiếu mình lập.
        EnsureNotSelfReview(request, actorId, "Không được tự duyệt phiếu mình lập.");
        request.RequireVersion(ifMatch);
        if (request.Status != StockRequestStatus.Pending)
            throw Conflict(ErrorCodes.InvalidState, "Đề xuất không ở trạng thái chờ duyệt.");

        // 2. Gọi StockService.ReserveAsync trước khi đổi trạng thái sang APPROVED:
        // khóa SKU tăng dần, kiểm tra toàn phiếu, đối chiếu tổng giữ chỗ và tăng Reserved nguyên tử.
        var quantities = request.Lines
            .OrderBy(l => l.Sku, StringComparer.Ordinal)
            .ToDictionary(l => l.Sku, l => l.Quantity);
        var approval = AuditEvent.For("STOCK_REQUEST", request.Id, "APPROVE", actorId, StockRequestStatus.Pending, StockRequestStatus.Approved);
        await stock.ReserveAsync(approval, quantities, ct);

        request.Approve(actorId, Now());
        db.Add(approval);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return (await ToDtosAsync([request], ct))[0];
    }

    /// <summary>FR04 · Quản lý từ chối BM02 (bắt buộc có lý do, tồn giữ nguyên).</summary>
    public async Task<StockRequestDto> RejectAsync(long requestId, RejectStockRequestRequest body, string? ifMatch, long actorId, CancellationToken ct)
    {
        // RBTV4: lý do sau khi bỏ khoảng trắng không được trống.
        var reason = ValidateRejectionReason(body.Reason);

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stock_requests WHERE id = {requestId} FOR UPDATE", ct);

        var request = await db.Set<StockRequest>()
            .Include(r => r.Lines)
            .FirstOrDefaultAsync(r => r.Id == requestId, ct)
            ?? throw NotFound("Không tìm thấy đề xuất.");

        EnsureNotSelfReview(request, actorId, "Không được tự xử lý phiếu mình lập.");
        request.RequireVersion(ifMatch);
        if (request.Status != StockRequestStatus.Pending)
            throw Conflict(ErrorCodes.InvalidState, "Đề xuất không ở trạng thái chờ duyệt.");

        request.Reject(actorId, reason, Now());
        db.Add(AuditEvent.For("STOCK_REQUEST", request.Id, "REJECT", actorId, StockRequestStatus.Pending, request.Status, reason));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return (await ToDtosAsync([request], ct))[0];
    }

    /// <summary>Quyền đọc BM02 hiện tại, dùng chung cho danh sách, chi tiết và thông báo.</summary>
    internal static IQueryable<StockRequest> ApplyVisibilityScope(IQueryable<StockRequest> query, long actorId, string role) =>
        role switch
        {
            "MANAGER" => query,
            "CLERK" => query.Where(r => r.Status == StockRequestStatus.Approved || r.Status == StockRequestStatus.Completed),
            "REQUESTER" => query.Where(r => r.RequesterId == actorId),
            _ => query.Where(_ => false),
        };

    internal static (string Department, string Receiver, string Purpose) ValidateHeader(
        string? rawDepartment, string? rawReceiver, string? rawPurpose)
    {
        var department = rawDepartment?.Trim() ?? "";
        var receiver = rawReceiver?.Trim() ?? "";
        var purpose = rawPurpose?.Trim() ?? "";

        if (department.Length is 0 or > 120)
            throw BadRequest("Bộ phận không được trống và tối đa 120 ký tự.");
        if (receiver.Length is 0 or > 120)
            throw BadRequest("Người nhận không được trống và tối đa 120 ký tự.");
        if (purpose.Length is 0 or > 250)
            throw BadRequest("Mục đích không được trống và tối đa 250 ký tự.");

        return (department, receiver, purpose);
    }

    internal static void ValidateNeededOn(DateOnly neededOn, DateTimeOffset createdAtUtc)
    {
        var todayVn = DateVietnam(createdAtUtc);
        if (neededOn < todayVn)
            throw BadRequest("Ngày cần không được nhỏ hơn ngày lập.");
    }

    internal static string ValidateRejectionReason(string? rawReason)
    {
        var reason = rawReason?.Trim();
        if (string.IsNullOrEmpty(reason) || reason.Length > 250)
            throw BadRequest("Lý do từ chối không được trống và tối đa 250 ký tự.");
        return reason;
    }

    internal static void EnsureNotSelfReview(StockRequest request, long actorId, string message)
    {
        if (request.CreatedById == actorId || request.RequesterId == actorId)
            throw Forbidden(message);
    }

    internal static Dictionary<string, int> ValidateAndMapLines(List<CreateStockRequestLineDto?>? lines)
    {
        if (lines is null || lines.Count == 0)
            throw BadRequest("Đề xuất cần ít nhất một dòng hàng.");

        var map = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var line in lines)
        {
            if (line is null)
                throw BadRequest("Dòng hàng không hợp lệ.");

            var sku = line.Sku?.Trim() ?? "";
            if (sku.Length == 0)
                throw BadRequest("Mã hàng (SKU) không được để trống.");
            if (line.Quantity <= 0)
                throw BadRequest($"Số lượng của mặt hàng {sku} phải lớn hơn 0.");
            if (!map.TryAdd(sku, line.Quantity))
                throw BadRequest($"Mã hàng {sku} bị trùng trong đề xuất.");
        }

        return map;
    }

    async Task<List<StockRequestDto>> ToDtosAsync(List<StockRequest> requests, CancellationToken ct)
    {
        if (requests.Count == 0) return [];

        var requestIds = requests.Select(r => r.Id).ToArray();

        // Đọc phiếu xuất của mọi đề xuất bằng một câu truy vấn gộp (tránh N+1 query).
        var issueByRequestId = await db.Set<StockIssue>().AsNoTracking()
            .Where(i => requestIds.Contains(i.RequestId))
            .Select(i => new { i.RequestId, i.Id, i.Status, i.CreatedAt, i.ApprovedAt, i.CompletedAt })
            .ToDictionaryAsync(i => i.RequestId, ct);

        return requests.Select(r =>
        {
            var issue = issueByRequestId.GetValueOrDefault(r.Id);
            return new StockRequestDto(
                r.Id,
                $"DX-{r.Id:D4}",
                r.Status,
                r.Version,
                r.RequesterId,
                r.CreatedById,
                r.CreatedAt,
                r.Department,
                r.Receiver,
                r.Purpose,
                r.NeededOn,
                r.ReviewedById,
                r.ReviewedAt,
                r.RejectionReason,
                issue?.Id,
                r.Lines
                    .OrderBy(l => l.Sku, StringComparer.Ordinal)
                    .Select(l => new StockRequestLineDto(l.Sku, l.ItemName, l.Unit, l.Quantity, l.AvailableAtCreation))
                    .ToList(),
                issue?.Status,
                issue?.CreatedAt,
                issue?.ApprovedAt,
                issue?.CompletedAt
            );
        }).ToList();
    }

    internal static DateOnly DateVietnam(DateTimeOffset utc)
    {
        var tz = TimeZoneInfo.TryFindSystemTimeZoneById("Asia/Ho_Chi_Minh", out var iana)
            ? iana
            : TimeZoneInfo.FindSystemTimeZoneById("SE Asia Standard Time");
        return DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(utc, tz).DateTime);
    }

    // timestamptz của PostgreSQL lưu tới micro giây, làm tròn để khớp dữ liệu đọc lại.
    static DateTimeOffset Now()
    {
        var now = DateTimeOffset.UtcNow;
        return now.AddTicks(-(now.Ticks % 10));
    }

    static ApiException BadRequest(string title, object? items = null) => new(400, title, null, items);
    static ApiException Forbidden(string title) => new(403, title);
    static ApiException NotFound(string title) => new(404, title);
    static ApiException Conflict(string code, string title, object? items = null) => new(409, title, code, items);
}
