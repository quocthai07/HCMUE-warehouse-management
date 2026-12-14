using System.Data;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockIssues;

namespace WarehouseManagement.Modules.StockRequests;

/// <summary>Lỗi nghiệp vụ của BM02, endpoint chuyển thành Problem Details.</summary>
public class StockRequestException(int status, string title, string? code = null, object? items = null) : Exception(title)
{
    public int Status { get; } = status;
    public string? Code { get; } = code;
    public object? Items { get; } = items;
}

public class StockRequestService(WarehouseDbContext db)
{
    // shortcut: mã lỗi để cục bộ, chuyển sang Common/ErrorCodes khi Sơn đưa lên.
    const string InvalidState = "INVALID_STATE";
    const string InsufficientStock = "INSUFFICIENT_STOCK";

    /// <summary>Danh sách BM02 theo phạm vi vai trò.</summary>
    public async Task<List<StockRequestDto>> ListAsync(long actorId, string role, CancellationToken ct)
    {
        var query = ApplyVisibilityScope(db.Set<StockRequest>().AsNoTracking(), actorId, role);

        var requests = await query
            .Include(r => r.Lines)
            .OrderByDescending(r => r.CreatedAt)
            .ThenByDescending(r => r.Id)
            .ToListAsync(ct);

        return await ToDtosAsync(requests, ct);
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
        var department = body.Department?.Trim() ?? "";
        var receiver = body.Receiver?.Trim() ?? "";
        var purpose = body.Purpose?.Trim() ?? "";

        if (department.Length is 0 or > 120)
            throw BadRequest("Bộ phận không được trống và tối đa 120 ký tự.");
        if (receiver.Length is 0 or > 120)
            throw BadRequest("Người nhận không được trống và tối đa 120 ký tự.");
        if (purpose.Length is 0 or > 250)
            throw BadRequest("Mục đích không được trống và tối đa 250 ký tự.");

        // RBTV4: dùng cùng một mốc UTC cho cả kiểm tra ngày cần (theo giờ VN) và CreatedAt.
        var createdAt = Now();
        var todayVn = DateVietnam(createdAt);
        if (body.NeededOn < todayVn)
            throw BadRequest("Ngày cần không được nhỏ hơn ngày lập.");

        // RBTV3: có >= 1 dòng, SKU hợp lệ, không trùng lặp, số lượng > 0.
        var requestedLines = ValidateAndMapLines(body.Lines);
        var skus = requestedLines.Keys.OrderBy(s => s, StringComparer.Ordinal).ToArray();

        // Mục 3.1: mở transaction ReadCommitted và khóa items theo SKU tăng dần trước khi đọc tồn khả dụng.
        // shortcut: tự khóa SKU tại đây, đổi sang StockService.LockItemsAsync khi Sơn đưa lên.
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM items WHERE sku = ANY({skus}) ORDER BY sku FOR UPDATE", ct);

        var items = await db.Set<Item>().AsNoTracking()
            .Where(i => skus.Contains(i.Sku))
            .ToDictionaryAsync(i => i.Sku, ct);

        var unknownSkus = skus.Where(sku => !items.ContainsKey(sku)).ToList();
        if (unknownSkus.Count > 0)
            throw BadRequest($"Mã hàng không tồn tại: {string.Join(", ", unknownSkus)}.");

        // Kiểm tra tồn khả dụng cho toàn bộ dòng trước khi tạo phiếu.
        var shortages = requestedLines
            .OrderBy(kv => kv.Key, StringComparer.Ordinal)
            .Select(kv => (sku: kv.Key, requested: kv.Value, available: items[kv.Key].Available()))
            .Where(x => x.requested > x.available)
            .Select(x => new RequestLineProblem(x.sku, x.requested, x.available))
            .ToList();

        if (shortages.Count > 0)
            throw Conflict(InsufficientStock, "Không đủ tồn khả dụng để lập đề xuất.", shortages);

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
            Lines = requestedLines
                .OrderBy(kv => kv.Key, StringComparer.Ordinal)
                .Select(kv => new StockRequestLine
                {
                    Sku = kv.Key,
                    Quantity = kv.Value,
                    AvailableAtCreation = items[kv.Key].Available(),
                })
                .ToList(),
        };

        db.Add(request);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return (await ToDtosAsync([request], ct))[0];
    }

    /// <summary>FR04 · Quản lý duyệt toàn bộ BM02 và giữ chỗ (tăng Reserved).</summary>
    public async Task<StockRequestDto> ApproveAsync(long requestId, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);

        // 1. Khóa dòng BM02 trước để tránh 2 quản lý duyệt/từ chối cùng một phiếu.
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stock_requests WHERE id = {requestId} FOR UPDATE", ct);

        var request = await db.Set<StockRequest>()
            .Include(r => r.Lines)
            .FirstOrDefaultAsync(r => r.Id == requestId, ct)
            ?? throw NotFound("Không tìm thấy đề xuất.");

        // RBTV1: cấm tự duyệt phiếu mình lập.
        if (request.CreatedById == actorId || request.RequesterId == actorId)
            throw Forbidden("Không được tự duyệt phiếu mình lập.");

        if (request.Status != StockRequestStatus.Pending)
            throw Conflict(InvalidState, "Đề xuất không ở trạng thái chờ duyệt.");

        // 2. Khóa các SKU theo thứ tự tăng dần để tránh deadlock và chống duyệt cạnh tranh tồn.
        // shortcut: tự khóa SKU tại đây, đổi sang StockService.LockItemsAsync khi Sơn đưa lên.
        var skus = request.Lines.Select(l => l.Sku).OrderBy(s => s, StringComparer.Ordinal).ToArray();
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM items WHERE sku = ANY({skus}) ORDER BY sku FOR UPDATE", ct);

        // Đọc lại Item SAU KHI đã khóa để luôn lấy số OnHand/Reserved mới nhất đã commit.
        var items = await db.Set<Item>()
            .Where(i => skus.Contains(i.Sku))
            .ToDictionaryAsync(i => i.Sku, ct);

        // 3. Kiểm tra lại tồn khả dụng hiện tại của TOÀN BỘ dòng (không giữ hàng một phần).
        var shortages = request.Lines
            .OrderBy(l => l.Sku, StringComparer.Ordinal)
            .Select(l => (l.Sku, Requested: l.Quantity, Available: items.TryGetValue(l.Sku, out var item) ? item.Available() : 0))
            .Where(x => x.Requested > x.Available)
            .Select(x => new RequestLineProblem(x.Sku, x.Requested, x.Available))
            .ToList();

        if (shortages.Count > 0)
            throw Conflict(InsufficientStock, "Không đủ tồn khả dụng.", shortages);

        // 4. Đủ toàn phiếu mới cập nhật Reserved và trạng thái trong cùng 1 transaction.
        foreach (var line in request.Lines)
        {
            items[line.Sku].Reserved += line.Quantity;
        }

        request.Approve(actorId, Now());
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return (await ToDtosAsync([request], ct))[0];
    }

    /// <summary>FR04 · Quản lý từ chối BM02 (bắt buộc có lý do, tồn giữ nguyên).</summary>
    public async Task<StockRequestDto> RejectAsync(long requestId, RejectStockRequestRequest body, long actorId, CancellationToken ct)
    {
        // RBTV4: lý do sau khi bỏ khoảng trắng không được trống.
        var reason = body.Reason?.Trim();
        if (string.IsNullOrEmpty(reason) || reason.Length > 250)
            throw BadRequest("Lý do từ chối không được trống và tối đa 250 ký tự.");

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stock_requests WHERE id = {requestId} FOR UPDATE", ct);

        var request = await db.Set<StockRequest>()
            .Include(r => r.Lines)
            .FirstOrDefaultAsync(r => r.Id == requestId, ct)
            ?? throw NotFound("Không tìm thấy đề xuất.");

        if (request.CreatedById == actorId || request.RequesterId == actorId)
            throw Forbidden("Không được tự xử lý phiếu mình lập.");

        if (request.Status != StockRequestStatus.Pending)
            throw Conflict(InvalidState, "Đề xuất không ở trạng thái chờ duyệt.");

        request.Reject(actorId, reason, Now());
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return (await ToDtosAsync([request], ct))[0];
    }

    static IQueryable<StockRequest> ApplyVisibilityScope(IQueryable<StockRequest> query, long actorId, string role) =>
        role switch
        {
            "MANAGER" => query,
            "CLERK" => query.Where(r => r.Status == StockRequestStatus.Approved || r.Status == StockRequestStatus.Completed),
            "REQUESTER" => query.Where(r => r.RequesterId == actorId),
            _ => query.Where(_ => false),
        };

    static Dictionary<string, int> ValidateAndMapLines(List<CreateStockRequestLineDto?>? lines)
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
        var skus = requests.SelectMany(r => r.Lines).Select(l => l.Sku).Distinct().ToArray();

        // Đọc thông tin tên/ĐVT mặt hàng và issueId bằng 2 câu truy vấn gộp (tránh N+1 query).
        var items = await db.Set<Item>().AsNoTracking()
            .Where(i => skus.Contains(i.Sku))
            .ToDictionaryAsync(i => i.Sku, ct);

        var issueByRequestId = await db.Set<StockIssue>().AsNoTracking()
            .Where(i => requestIds.Contains(i.RequestId))
            .ToDictionaryAsync(i => i.RequestId, i => (long?)i.Id, ct);

        return requests.Select(r => new StockRequestDto(
            r.Id,
            $"DX-{r.Id:D4}",
            r.Status,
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
            issueByRequestId.GetValueOrDefault(r.Id),
            r.Lines
                .OrderBy(l => l.Sku, StringComparer.Ordinal)
                .Select(l =>
                {
                    var item = items[l.Sku];
                    return new StockRequestLineDto(l.Sku, item.Name, item.Unit, l.Quantity, l.AvailableAtCreation);
                })
                .ToList()
        )).ToList();
    }

    static DateOnly DateVietnam(DateTimeOffset utc)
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

    static StockRequestException BadRequest(string title, object? items = null) => new(400, title, null, items);
    static StockRequestException Forbidden(string title) => new(403, title);
    static StockRequestException NotFound(string title) => new(404, title);
    static StockRequestException Conflict(string code, string title, object? items = null) => new(409, title, code, items);
}