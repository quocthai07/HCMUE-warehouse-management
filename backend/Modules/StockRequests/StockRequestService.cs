using System.Data;
using System.Runtime.CompilerServices;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Auth;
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

    /// <summary>FR03 / UC04 · Người yêu cầu tự lập hoặc Thủ kho lập hộ BM02. Lưu khả dụng lúc lập, chưa giữ tồn.</summary>
    public Task<StockRequestDto> CreateAsync(CreateStockRequestRequest body, long actorId, CancellationToken ct) =>
        CreateAsync(body, actorId, "REQUESTER", ct);

    public async Task<StockRequestDto> CreateAsync(CreateStockRequestRequest body, long actorId, string role, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var fingerprint = CreateFingerprint(body);
        if (await db.FindCreatedAsync<StockRequest>("STOCK_REQUEST", actorId, body.ClientRequestId, fingerprint, ct) is { } createdId)
            return (await GetAsync(createdId, actorId, role, ct))!;

        var requesterId = ResolveRequesterForCreate(body.RequesterId, actorId, role);
        if (role == "CLERK")
        {
            var activeRequester = await db.Set<User>().AsNoTracking()
                .AnyAsync(u => u.Id == requesterId && u.IsActive && !(u is WarehouseManager) && !(u is WarehouseClerk), ct);
            if (!activeRequester)
                throw BadRequest("Người yêu cầu không tồn tại hoặc không còn hoạt động.");
        }

        var (department, receiver, purpose) = ValidateHeader(body.Department, body.Receiver, body.Purpose);

        // RBTV4: dùng cùng một mốc UTC cho cả kiểm tra ngày cần (theo giờ VN) và CreatedAt.
        var createdAt = Now();
        ValidateNeededOn(body.NeededOn, createdAt);

        // RBTV3: có >= 1 dòng, SKU hợp lệ, không trùng lặp, số lượng > 0; khóa items theo SKU tăng dần.
        var lines = await LockAndBuildLinesAsync(body.Lines, ct);

        var request = new StockRequest
        {
            RequesterId = requesterId,
            CreatedById = actorId,
            CreatedAt = createdAt,
            Department = department,
            Receiver = receiver,
            Purpose = purpose,
            NeededOn = body.NeededOn,
            Status = StockRequestStatus.Pending,
            ClientRequestId = body.ClientRequestId,
            Lines = lines,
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
    public Task<StockRequestDto> RejectAsync(long requestId, RejectStockRequestRequest body, string? ifMatch, long actorId, CancellationToken ct) =>
        ReviewWithReasonAsync(requestId, body, ifMatch, actorId, "REJECT", "Lý do từ chối",
            (r, reason, now) => r.Reject(actorId, reason, now), ct);

    /// <summary>UC05 · Quản lý trả đề xuất yêu cầu bổ sung (bắt buộc có lý do, tồn giữ nguyên).</summary>
    public Task<StockRequestDto> RequestInfoAsync(long requestId, RejectStockRequestRequest body, string? ifMatch, long actorId, CancellationToken ct) =>
        ReviewWithReasonAsync(requestId, body, ifMatch, actorId, "REQUEST_INFO", "Lý do trả bổ sung",
            (r, reason, now) => r.RequestInfo(actorId, reason, now), ct);

    /// <summary>D02 · Người yêu cầu chủ phiếu hoặc Thủ kho trực tiếp lập hộ sửa và gửi lại đề xuất NEEDS_INFO trên cùng mã.</summary>
    public async Task<StockRequestDto> ResubmitAsync(long requestId, ResubmitStockRequestRequest body, string? ifMatch, long actorId, string role, CancellationToken ct)
    {
        var (department, receiver, purpose) = ValidateHeader(body.Department, body.Receiver, body.Purpose);
        var now = Now();
        ValidateNeededOn(body.NeededOn, now);

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stock_requests WHERE id = {requestId} FOR UPDATE", ct);

        var request = await db.Set<StockRequest>()
            .Include(r => r.Lines)
            .FirstOrDefaultAsync(r => r.Id == requestId, ct)
            ?? throw NotFound("Không tìm thấy đề xuất.");

        // Kiểm tra quyền trước phiên bản và trạng thái (theo mục hợp đồng API & D02).
        EnsureCanResubmit(request, actorId, role, body.RequesterId);
        request.RequireVersion(ifMatch);
        if (request.Status != StockRequestStatus.NeedsInfo)
            throw Conflict(ErrorCodes.InvalidState, "Đề xuất không ở trạng thái chờ bổ sung.");

        var nextLines = await LockAndBuildLinesAsync(body.Lines, ct);
        var before = Snapshot(request);

        var removed = SyncLines(request, nextLines);
        foreach (var orphan in removed)
            db.Remove(orphan);
        request.Resubmit(department, receiver, purpose, body.NeededOn);

        db.Add(AuditEvent.For("STOCK_REQUEST", request.Id, "RESUBMIT", actorId,
            StockRequestStatus.NeedsInfo, request.Status, before: before, after: Snapshot(request)));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return (await ToDtosAsync([request], ct))[0];
    }

    async Task<StockRequestDto> ReviewWithReasonAsync(long requestId, RejectStockRequestRequest body, string? ifMatch,
        long actorId, string action, string label, Action<StockRequest, string, DateTimeOffset> decide, CancellationToken ct)
    {
        var reason = ValidateReviewReason(body.Reason, label);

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

        decide(request, reason, Now());
        db.Add(AuditEvent.For("STOCK_REQUEST", request.Id, action, actorId, StockRequestStatus.Pending, request.Status, reason));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return (await ToDtosAsync([request], ct))[0];
    }

    internal async Task<List<StockRequestLine>> LockAndBuildLinesAsync(List<CreateStockRequestLineDto?>? rawLines, CancellationToken ct)
    {
        var requestedLines = ValidateAndMapLines(rawLines);
        var skus = requestedLines.Keys.OrderBy(s => s, StringComparer.Ordinal).ToArray();

        // Mục 3.1: khóa items theo SKU tăng dần trước khi đọc tồn khả dụng.
        var items = await stock.LockItemsAsync(skus, ct);

        var unknownSkus = skus.Where(sku => !items.ContainsKey(sku)).ToList();
        if (unknownSkus.Count > 0)
            throw BadRequest($"Mã hàng không tồn tại: {string.Join(", ", unknownSkus)}.");
        var inactiveSkus = skus.Where(sku => !items[sku].IsActive).ToList();
        if (inactiveSkus.Count > 0)
            throw BadRequest($"Mặt hàng đã ngưng áp dụng: {string.Join(", ", inactiveSkus)}.");

        var shortages = skus
            .Select(sku => (sku, requested: requestedLines[sku], available: items[sku].Available()))
            .Where(x => x.requested > x.available)
            .Select(x => new StockShortage(x.sku, x.requested, x.available))
            .ToList();

        if (shortages.Count > 0)
            throw Conflict(ErrorCodes.InsufficientStock, "Không đủ tồn khả dụng để lập đề xuất.", shortages);

        return skus
            .Select(sku => new StockRequestLine
            {
                Sku = sku,
                ItemName = items[sku].Name,
                Unit = items[sku].Unit,
                Quantity = requestedLines[sku],
                AvailableAtCreation = items[sku].Available(),
            })
            .ToList();
    }

    internal static List<StockRequestLine> SyncLines(StockRequest request, List<StockRequestLine> nextLines)
    {
        var drafted = nextLines.ToDictionary(l => l.Sku, StringComparer.Ordinal);
        var removed = new List<StockRequestLine>();
        foreach (var existing in request.Lines.ToList())
        {
            if (drafted.Remove(existing.Sku, out var updated))
            {
                existing.ItemName = updated.ItemName;
                existing.Unit = updated.Unit;
                existing.Quantity = updated.Quantity;
                existing.AvailableAtCreation = updated.AvailableAtCreation;
            }
            else
            {
                request.Lines.Remove(existing);
                removed.Add(existing);
            }
        }
        request.Lines.AddRange(drafted.Values);
        return removed;
    }

    internal static string CreateFingerprint(CreateStockRequestRequest body) =>
        body.RequesterId is null
            ? Documents.Fingerprint(new
            {
                body.Department,
                body.Receiver,
                body.Purpose,
                body.NeededOn,
                body.Lines,
                ClientRequestId = (Guid?)null,
            })
            : Documents.Fingerprint(body with { ClientRequestId = null });

    internal static object Snapshot(StockRequest r) => new
    {
        r.RequesterId,
        r.CreatedById,
        r.Department,
        r.Receiver,
        r.Purpose,
        r.NeededOn,
        Lines = r.Lines.OrderBy(l => l.Sku, StringComparer.Ordinal)
            .Select(l => new { l.Sku, l.ItemName, l.Unit, l.Quantity, l.AvailableAtCreation })
            .ToList(),
    };

    /// <summary>Quyền đọc BM02 hiện tại, dùng chung cho danh sách, chi tiết và thông báo.</summary>
    internal static IQueryable<StockRequest> ApplyVisibilityScope(IQueryable<StockRequest> query, long actorId, string role) =>
        role switch
        {
            "MANAGER" => query,
            "CLERK" => query.Where(r => r.Status == StockRequestStatus.Approved
                                     || r.Status == StockRequestStatus.Completed
                                     || (r.CreatedById == actorId && r.RequesterId != actorId)),
            "REQUESTER" => query.Where(r => r.RequesterId == actorId),
            _ => query.Where(_ => false),
        };

    internal static long ResolveRequesterForCreate(long? bodyRequesterId, long actorId, string role) =>
        role switch
        {
            "REQUESTER" => bodyRequesterId is { } target && target != actorId
                ? throw Forbidden("Người yêu cầu không được lập đề xuất đứng tên tài khoản khác.")
                : actorId,
            "CLERK" => bodyRequesterId is { } target && target > 0
                ? target
                : throw BadRequest("Thủ kho lập hộ cần chọn người yêu cầu thực tế."),
            _ => throw Forbidden("Vai trò hiện tại không có quyền lập đề xuất."),
        };

    internal static void EnsureCanResubmit(StockRequest request, long actorId, string role, long? bodyRequesterId = null)
    {
        var isOwnerRequester = role == "REQUESTER" && request.RequesterId == actorId;
        var isProxyClerk = role == "CLERK" && request.CreatedById == actorId && request.RequesterId != actorId;
        if (!isOwnerRequester && !isProxyClerk)
            throw Forbidden("Chỉ người yêu cầu chủ phiếu hoặc thủ kho trực tiếp lập hộ được sửa và gửi lại.");
        if (bodyRequesterId is { } target && target != request.RequesterId)
            throw BadRequest("Không được thay đổi người yêu cầu khi gửi lại đề xuất.");
    }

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

    internal static string ValidateRejectionReason(string? rawReason) =>
        ValidateReviewReason(rawReason, "Lý do từ chối");

    internal static string ValidateReviewReason(string? rawReason, string label)
    {
        var reason = rawReason?.Trim();
        if (string.IsNullOrEmpty(reason) || reason.Length > 250)
            throw BadRequest($"{label} không được trống và tối đa 250 ký tự.");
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
