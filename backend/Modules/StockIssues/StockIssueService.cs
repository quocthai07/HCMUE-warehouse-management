using System.Data;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockRequests;

namespace WarehouseManagement.Modules.StockIssues;

public record LineMismatch(string Sku, int Expected, int Actual);

public class StockIssueService(WarehouseDbContext db, StockService stock)
{
    /// <summary>Hàng chờ BM03 cho thủ kho và quản lý, lọc theo trạng thái nếu có.</summary>
    public async Task<List<StockIssueDto>> ListAsync(string? status, CancellationToken ct)
    {
        var query = db.Set<StockIssue>().AsNoTracking().Include(i => i.Request).Include(i => i.Lines);
        var issues = await (string.IsNullOrWhiteSpace(status) ? query : query.Where(i => i.Status == status))
            .OrderByDescending(i => i.CreatedAt).ThenByDescending(i => i.Id).ToListAsync(ct);
        return await ToDtosAsync(issues, ct);
    }

    public async Task<StockIssueDto?> GetAsync(long issueId, CancellationToken ct)
    {
        var issue = await db.Set<StockIssue>().AsNoTracking()
            .Include(i => i.Request).Include(i => i.Lines)
            .FirstOrDefaultAsync(i => i.Id == issueId, ct);
        return issue is null ? null : await ToDtoAsync(issue, ct);
    }

    /// <summary>FR05 · Thủ kho lập BM03 từ BM02 đã duyệt sau khi soạn đủ hàng.</summary>
    public async Task<StockIssueDto> CreateAsync(long requestId, CreateStockIssueRequest body, long actorId, CancellationToken ct)
    {
        if (!body.PreparedInFull) throw BadRequest("Cần xác nhận đã soạn đủ hàng đạt chuẩn.");
        var prepared = ToLineMap(body.Lines?.Select(l => (l.Sku, l.PreparedQuantity)));

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stock_requests WHERE id = {requestId} FOR UPDATE", ct);
        var request = await db.Set<StockRequest>().Include(r => r.Lines)
            .FirstOrDefaultAsync(r => r.Id == requestId, ct);

        // Thủ kho chỉ xem được BM02 đã duyệt hoặc hoàn tất, phiếu khác coi như không có.
        if (request is null || request.Status is not (StockRequestStatus.Approved or StockRequestStatus.Completed))
            throw NotFound("Không tìm thấy đề xuất.");
        if (await db.Set<StockIssue>().AnyAsync(i => i.RequestId == requestId, ct))
            throw Conflict(ErrorCodes.IssueAlreadyExists, "Đề xuất đã có phiếu xuất.");
        if (request.Status != StockRequestStatus.Approved)
            throw Conflict(ErrorCodes.InvalidState, "Đề xuất không ở trạng thái đã duyệt.");

        var approved = request.Lines.ToDictionary(l => l.Sku, l => l.Quantity);
        var mismatches = Compare(approved, prepared);
        if (mismatches.Count > 0) throw BadRequest("Hàng đã soạn không khớp phiếu gốc.", mismatches);
        await stock.CheckReservedAsync(approved, ct);

        var issue = new StockIssue
        {
            RequestId = requestId,
            Request = request,
            CreatedById = actorId,
            CreatedAt = Now(),
            Lines = approved.Select(a => new StockIssueLine { Sku = a.Key, ApprovedQuantity = a.Value }).ToList(),
        };
        db.Add(issue);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            throw Conflict(ErrorCodes.IssueAlreadyExists, "Đề xuất đã có phiếu xuất.");
        }
        await tx.CommitAsync(ct);
        return await ToDtoAsync(issue, ct);
    }

    /// <summary>FR06 · Quản lý đối chiếu phiếu gốc và hàng giữ riêng rồi cho phép giao.</summary>
    public async Task<StockIssueDto> ApproveAsync(long issueId, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var issue = await LockIssueAsync(issueId, ct);
        // Cùng thứ tự với BM02: kiểm tra quyền trên phiếu trước, rồi mới đến trạng thái.
        if (issue.CreatedById == actorId)
            throw new ApiException(403, "Không được tự duyệt phiếu mình lập.");
        if (issue.Status != StockIssueStatus.Pending)
            throw Conflict(ErrorCodes.InvalidState, "Phiếu xuất không ở trạng thái chờ duyệt.");

        await stock.CheckReservedAsync(ApprovedLinesOf(issue), ct);
        issue.Approve(actorId, Now());
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await ToDtoAsync(issue, ct);
    }

    /// <summary>UC05 · Quản lý từ chối BM03. BM02 vẫn APPROVED và giữ nguyên phần giữ (D01 tắt).</summary>
    public Task<StockIssueDto> RejectAsync(long issueId, ReviewStockIssueRequest body, long actorId, CancellationToken ct) =>
        ReviewAsync(issueId, body, actorId, "Lý do từ chối", (issue, reason) => issue.Reject(reason), ct);

    /// <summary>UC05 · Quản lý trả BM03 để thủ kho bổ sung. Không đổi tồn.</summary>
    public Task<StockIssueDto> RequestInfoAsync(long issueId, ReviewStockIssueRequest body, long actorId, CancellationToken ct) =>
        ReviewAsync(issueId, body, actorId, "Lý do trả bổ sung", (issue, reason) => issue.RequestInfo(reason), ct);

    /// <summary>Thủ kho lập phiếu đối chiếu lại hàng đã soạn và gửi BM03 đang trả bổ sung về chờ duyệt, giữ nguyên mã.</summary>
    public async Task<StockIssueDto> ResubmitAsync(long issueId, CreateStockIssueRequest body, long actorId, CancellationToken ct)
    {
        if (!body.PreparedInFull) throw BadRequest("Cần xác nhận đã soạn đủ hàng đạt chuẩn.");
        var prepared = ToLineMap(body.Lines?.Select(l => (l.Sku, l.PreparedQuantity)));

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var issue = await LockIssueAsync(issueId, ct);
        if (issue.CreatedById != actorId)
            throw new ApiException(403, "Chỉ người lập phiếu được gửi lại.");
        if (issue.Status != StockIssueStatus.NeedsInfo)
            throw Conflict(ErrorCodes.InvalidState, "Phiếu xuất không ở trạng thái trả bổ sung.");

        var approved = ApprovedLinesOf(issue);
        var mismatches = Compare(approved, prepared);
        if (mismatches.Count > 0) throw BadRequest("Hàng đã soạn không khớp phiếu gốc.", mismatches);
        await stock.CheckReservedAsync(approved, ct);

        issue.Status = StockIssueStatus.Pending;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await ToDtoAsync(issue, ct);
    }

    async Task<StockIssueDto> ReviewAsync(long issueId, ReviewStockIssueRequest body, long actorId, string label,
        Action<StockIssue, string> decide, CancellationToken ct)
    {
        var reason = body.Reason?.Trim() ?? "";
        if (reason.Length is 0 or > 250) throw BadRequest($"{label} không được trống và tối đa 250 ký tự.");

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var issue = await LockIssueAsync(issueId, ct);
        if (issue.CreatedById == actorId)
            throw new ApiException(403, "Không được tự xử lý phiếu mình lập.");
        if (issue.Status != StockIssueStatus.Pending)
            throw Conflict(ErrorCodes.InvalidState, "Phiếu xuất không ở trạng thái chờ duyệt.");

        decide(issue, reason);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await ToDtoAsync(issue, ct);
    }

    /// <summary>FR07 · Thủ kho xác nhận giao đủ. Trừ tồn và hoàn tất cả hai phiếu đúng một lần.</summary>
    public async Task<StockIssueDto> CompleteAsync(long issueId, CompleteStockIssueRequest body, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var issue = await LockIssueAsync(issueId, ct);

        // Gửi lại sau khi đã hoàn tất: trả dữ liệu cũ, không trừ tồn lần hai.
        if (issue.Status == StockIssueStatus.Completed) return await ToDtoAsync(issue, ct);
        if (issue.Status != StockIssueStatus.Ready)
            throw Conflict(ErrorCodes.InvalidState, "Phiếu xuất chưa được phép bàn giao.");

        var approved = ApprovedLinesOf(issue);
        if (!body.DeliveredInFull || !body.SignedReceipt)
            throw BadRequest("Cần xác nhận đã giao đủ và đã có ký nhận.");
        var conditionNote = body.ConditionNote?.Trim();
        if (string.IsNullOrEmpty(conditionNote) || conditionNote.Length > 200)
            throw BadRequest("Cần ghi tình trạng hàng, tối đa 200 ký tự.");
        var notes = string.IsNullOrWhiteSpace(body.Notes) ? null : body.Notes.Trim();
        if (notes?.Length > 500) throw BadRequest("Ghi chú tối đa 500 ký tự.");
        var now = Now();
        if (body.LeftAt is not { } leftAt || issue.ApprovedAt is null || leftAt < issue.ApprovedAt || leftAt > now)
            throw BadRequest("Giờ rời kho phải từ lúc duyệt phiếu xuất đến hiện tại.");
        var mismatches = Compare(approved, ToLineMap(body.Lines?.Select(l => (l.Sku, l.IssuedQuantity))));
        if (mismatches.Count > 0) throw BadRequest("Số thực xuất phải bằng số đã duyệt ở từng dòng.", mismatches);

        await stock.IssueReservedAsync(approved, ct);
        foreach (var line in issue.Lines)
            line.IssuedQuantity = line.ApprovedQuantity;
        issue.Request.Status = StockRequestStatus.Completed;
        // Npgsql chỉ ghi timestamptz với offset 0.
        issue.Complete(actorId, conditionNote, notes, leftAt.ToUniversalTime(), now);

        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await ToDtoAsync(issue, ct);
    }

    /// <summary>Khóa BM02 rồi BM03 theo thứ tự chung, đọc lại cả hai sau khi khóa.</summary>
    async Task<StockIssue> LockIssueAsync(long issueId, CancellationToken ct)
    {
        var requestId = await db.Set<StockIssue>().Where(i => i.Id == issueId)
            .Select(i => (long?)i.RequestId).FirstOrDefaultAsync(ct)
            ?? throw NotFound("Không tìm thấy phiếu xuất.");
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stock_requests WHERE id = {requestId} FOR UPDATE", ct);
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stock_issues WHERE id = {issueId} FOR UPDATE", ct);
        return await db.Set<StockIssue>()
            .Include(i => i.Lines)
            .Include(i => i.Request).ThenInclude(r => r.Lines)
            .FirstAsync(i => i.Id == issueId, ct);
    }

    /// <summary>Dòng bất biến của BM02 đang APPROVED là căn cứ giữ riêng, BM03 phải khớp từng dòng.</summary>
    static Dictionary<string, int> ApprovedLinesOf(StockIssue issue)
    {
        if (issue.Request.Status != StockRequestStatus.Approved)
            throw Conflict(ErrorCodes.InvalidState, "Đề xuất gốc không còn ở trạng thái đã duyệt.");
        var approved = issue.Request.Lines.ToDictionary(l => l.Sku, l => l.Quantity);
        var mismatches = Compare(approved, issue.Lines.ToDictionary(l => l.Sku, l => l.ApprovedQuantity));
        if (mismatches.Count > 0) throw Conflict(ErrorCodes.InvalidState, "Phiếu xuất không khớp đề xuất gốc.", mismatches);
        return approved;
    }

    async Task<StockIssueDto> ToDtoAsync(StockIssue i, CancellationToken ct) => (await ToDtosAsync([i], ct))[0];

    async Task<List<StockIssueDto>> ToDtosAsync(List<StockIssue> issues, CancellationToken ct)
    {
        var skus = issues.SelectMany(i => i.Lines).Select(l => l.Sku).Distinct().ToList();
        var items = await db.Set<Item>().AsNoTracking()
            .Where(x => skus.Contains(x.Sku)).ToDictionaryAsync(x => x.Sku, ct);
        return issues.Select(i => ToDto(i, items)).ToList();
    }

    static StockIssueDto ToDto(StockIssue i, Dictionary<string, Item> items)
    {
        var r = i.Request;
        return new StockIssueDto(
            i.Id, $"PX-{i.Id:D4}", i.RequestId, $"DX-{i.RequestId:D4}", r.ReviewedAt,
            r.Department, r.Receiver, r.Purpose, i.CreatedAt, i.CreatedById, i.Status,
            i.ApprovedById, i.ApprovedAt,
            i.Lines.OrderBy(l => l.Sku, StringComparer.Ordinal)
                .Select(l => new StockIssueLineDto(l.Sku, items[l.Sku].Name, items[l.Sku].Unit, l.ApprovedQuantity, l.IssuedQuantity))
                .ToList(),
            i.SignedReceipt, i.ConditionNote, i.Notes, i.LeftAt, i.HandedOverById, i.CompletedAt, i.RejectionReason);
    }

    static Dictionary<string, int> ToLineMap(IEnumerable<(string Sku, int Quantity)>? lines)
    {
        var map = new Dictionary<string, int>();
        foreach (var (sku, quantity) in lines ?? [])
            if (string.IsNullOrWhiteSpace(sku) || !map.TryAdd(sku, quantity))
                throw BadRequest("Danh sách dòng có SKU trống hoặc bị lặp.");
        if (map.Count == 0) throw BadRequest("Phiếu cần ít nhất một dòng.");
        return map;
    }

    static List<LineMismatch> Compare(Dictionary<string, int> expected, Dictionary<string, int> actual) =>
        expected.Keys.Union(actual.Keys)
            .Where(sku => !(expected.TryGetValue(sku, out var e) && actual.TryGetValue(sku, out var a) && e == a))
            .Select(sku => new LineMismatch(sku, expected.GetValueOrDefault(sku), actual.GetValueOrDefault(sku)))
            .ToList();

    // timestamptz lưu đến micro giây, làm tròn trước để phản hồi lần đầu và lần gửi lại giống nhau.
    static DateTimeOffset Now()
    {
        var now = DateTimeOffset.UtcNow;
        return now.AddTicks(-(now.Ticks % 10));
    }

    static ApiException BadRequest(string title, object? items = null) => new(400, title, null, items);
    static ApiException NotFound(string title) => new(404, title);
    static ApiException Conflict(string code, string title, object? items = null) => new(409, title, code, items);
}
