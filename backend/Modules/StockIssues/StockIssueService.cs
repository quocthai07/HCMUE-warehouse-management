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
    public Task<object> ListAsync(string? status, Paging paging, CancellationToken ct)
    {
        var query = db.Set<StockIssue>().AsNoTracking().Include(i => i.Request).Include(i => i.Lines);
        var issues = (string.IsNullOrWhiteSpace(status) ? query : query.Where(i => i.Status == status))
            .OrderByDescending(i => i.CreatedAt).ThenByDescending(i => i.Id);
        return paging.ReadOrAllAsync(issues, ToDto, ct);
    }

    public async Task<StockIssueDto?> GetAsync(long issueId, CancellationToken ct)
    {
        var issue = await db.Set<StockIssue>().AsNoTracking()
            .Include(i => i.Request).Include(i => i.Lines)
            .FirstOrDefaultAsync(i => i.Id == issueId, ct);
        return issue is null ? null : ToDto(issue);
    }

    public async Task<StockIssueDto> CreateAsync(long requestId, CreateStockIssueRequest body, long actorId, CancellationToken ct)
    {
        if (!body.PreparedInFull) throw BadRequest("Cần xác nhận đã soạn đủ hàng đạt chuẩn.");
        var prepared = ToLineMap(body.Lines?.Select(l => (l.Sku, l.PreparedQuantity)));

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var fingerprint = Documents.Fingerprint(new { requestId, body = body with { ClientRequestId = null } });
        if (await db.FindCreatedAsync<StockIssue>("STOCK_ISSUE", actorId, body.ClientRequestId, fingerprint, ct) is { } createdId)
            return (await GetAsync(createdId, ct))!;
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stock_requests WHERE id = {requestId} FOR UPDATE", ct);
        var request = await db.Set<StockRequest>().Include(r => r.Lines)
            .FirstOrDefaultAsync(r => r.Id == requestId, ct);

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

        var items = await db.Set<Item>().AsNoTracking()
            .Where(i => approved.Keys.Contains(i.Sku)).ToDictionaryAsync(i => i.Sku, ct);
        var issue = new StockIssue
        {
            RequestId = requestId,
            Request = request,
            CreatedById = actorId,
            CreatedAt = Now(),
            ClientRequestId = body.ClientRequestId,
            Lines = approved.Select(a => new StockIssueLine
            {
                Sku = a.Key,
                ItemName = items[a.Key].Name,
                Unit = items[a.Key].Unit,
                ApprovedQuantity = a.Value,
            }).ToList(),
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
        Audit("CREATE", issue, actorId, null, fingerprint: fingerprint);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(issue);
    }

    public async Task<StockIssueDto> ApproveAsync(long issueId, string? ifMatch, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var issue = await LockIssueAsync(issueId, ct);
        if (issue.CreatedById == actorId)
            throw new ApiException(403, "Không được tự duyệt phiếu mình lập.");
        issue.RequireVersion(ifMatch);
        if (issue.Status != StockIssueStatus.Pending)
            throw Conflict(ErrorCodes.InvalidState, "Phiếu xuất không ở trạng thái chờ duyệt.");

        await stock.CheckReservedAsync(ApprovedLinesOf(issue), ct);
        issue.Approve(actorId, Now());
        Audit("APPROVE", issue, actorId, StockIssueStatus.Pending);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(issue);
    }

    public Task<StockIssueDto> RejectAsync(long issueId, ReviewStockIssueRequest body, string? ifMatch, long actorId, CancellationToken ct) =>
        ReviewAsync(issueId, body, ifMatch, actorId, "REJECT", "Lý do từ chối", (issue, reason) => issue.Reject(reason), ct);

    public Task<StockIssueDto> RequestInfoAsync(long issueId, ReviewStockIssueRequest body, string? ifMatch, long actorId, CancellationToken ct) =>
        ReviewAsync(issueId, body, ifMatch, actorId, "REQUEST_INFO", "Lý do trả bổ sung", (issue, reason) => issue.RequestInfo(reason), ct);

    public async Task<StockIssueDto> ResubmitAsync(long issueId, CreateStockIssueRequest body, string? ifMatch, long actorId, CancellationToken ct)
    {
        if (!body.PreparedInFull) throw BadRequest("Cần xác nhận đã soạn đủ hàng đạt chuẩn.");
        var prepared = ToLineMap(body.Lines?.Select(l => (l.Sku, l.PreparedQuantity)));

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var issue = await LockIssueAsync(issueId, ct);
        if (issue.CreatedById != actorId)
            throw new ApiException(403, "Chỉ người lập phiếu được gửi lại.");
        issue.RequireVersion(ifMatch);
        if (issue.Status != StockIssueStatus.NeedsInfo)
            throw Conflict(ErrorCodes.InvalidState, "Phiếu xuất không ở trạng thái trả bổ sung.");

        var approved = ApprovedLinesOf(issue);
        var mismatches = Compare(approved, prepared);
        if (mismatches.Count > 0) throw BadRequest("Hàng đã soạn không khớp phiếu gốc.", mismatches);
        await stock.CheckReservedAsync(approved, ct);

        issue.Resubmit();
        Audit("RESUBMIT", issue, actorId, StockIssueStatus.NeedsInfo);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(issue);
    }

    async Task<StockIssueDto> ReviewAsync(long issueId, ReviewStockIssueRequest body, string? ifMatch, long actorId, string action, string label,
        Action<StockIssue, string> decide, CancellationToken ct)
    {
        var reason = body.Reason?.Trim() ?? "";
        if (reason.Length is 0 or > 250) throw BadRequest($"{label} không được trống và tối đa 250 ký tự.");

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var issue = await LockIssueAsync(issueId, ct);
        if (issue.CreatedById == actorId)
            throw new ApiException(403, "Không được tự xử lý phiếu mình lập.");
        issue.RequireVersion(ifMatch);
        if (issue.Status != StockIssueStatus.Pending)
            throw Conflict(ErrorCodes.InvalidState, "Phiếu xuất không ở trạng thái chờ duyệt.");

        decide(issue, reason);
        Audit(action, issue, actorId, StockIssueStatus.Pending, reason);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(issue);
    }

    public async Task<StockIssueDto> CompleteAsync(long issueId, CompleteStockIssueRequest body, string? ifMatch, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var issue = await LockIssueAsync(issueId, ct);

        if (issue.Status == StockIssueStatus.Completed) return ToDto(issue);
        issue.RequireVersion(ifMatch);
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

        var items = await stock.LockItemsAsync(approved.Keys, ct);
        foreach (var line in issue.Lines)
            line.IssuedQuantity = line.ApprovedQuantity;
        issue.Request.Complete();
        db.Add(AuditEvent.For("STOCK_REQUEST", issue.RequestId, "COMPLETE", actorId, StockRequestStatus.Approved, issue.Request.Status));
        issue.Complete(actorId, conditionNote, notes, leftAt.ToUniversalTime(), now);
        var handover = Audit("COMPLETE", issue, actorId, StockIssueStatus.Ready,
            before: approved.ToDictionary(l => l.Key, l => items[l.Key].OnHand),
            after: approved.ToDictionary(l => l.Key, l => items[l.Key].OnHand - l.Value));
        await stock.IssueReservedAsync(handover, approved, ct);

        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(issue);
    }

    AuditEvent Audit(string action, StockIssue issue, long actorId, string? oldStatus, string? reason = null,
        Dictionary<string, int>? before = null, Dictionary<string, int>? after = null, string? fingerprint = null) =>
        db.Add(AuditEvent.For("STOCK_ISSUE", issue.Id, action, actorId, oldStatus, issue.Status, reason, before, after, fingerprint)).Entity;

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

    static Dictionary<string, int> ApprovedLinesOf(StockIssue issue)
    {
        if (issue.Request.Status != StockRequestStatus.Approved)
            throw Conflict(ErrorCodes.InvalidState, "Đề xuất gốc không còn ở trạng thái đã duyệt.");
        var approved = issue.Request.Lines.ToDictionary(l => l.Sku, l => l.Quantity);
        var mismatches = Compare(approved, issue.Lines.ToDictionary(l => l.Sku, l => l.ApprovedQuantity));
        if (mismatches.Count > 0) throw Conflict(ErrorCodes.InvalidState, "Phiếu xuất không khớp đề xuất gốc.", mismatches);
        return approved;
    }

    static StockIssueDto ToDto(StockIssue i)
    {
        var r = i.Request;
        return new StockIssueDto(
            i.Id, $"PX-{i.Id:D4}", i.RequestId, $"DX-{i.RequestId:D4}", r.ReviewedAt,
            r.Department, r.Receiver, r.Purpose, i.CreatedAt, i.CreatedById, i.Status, i.Version,
            i.ApprovedById, i.ApprovedAt,
            i.Lines.OrderBy(l => l.Sku, StringComparer.Ordinal)
                .Select(l => new StockIssueLineDto(l.Sku, l.ItemName, l.Unit, l.ApprovedQuantity, l.IssuedQuantity))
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

    static DateTimeOffset Now()
    {
        var now = DateTimeOffset.UtcNow;
        return now.AddTicks(-(now.Ticks % 10));
    }

    static ApiException BadRequest(string title, object? items = null) => new(400, title, null, items);
    static ApiException NotFound(string title) => new(404, title);
    static ApiException Conflict(string code, string title, object? items = null) => new(409, title, code, items);
}
