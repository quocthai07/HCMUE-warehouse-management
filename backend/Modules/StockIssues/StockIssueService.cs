using System.Data;
using WarehouseManagement.Common;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockRequests;

namespace WarehouseManagement.Modules.StockIssues;

/// <summary>Lỗi nghiệp vụ của BM03, endpoint đổi thành Problem Details.</summary>
public class StockIssueException(int status, string title, string? code = null, object? items = null) : Exception(title)
{
    public int Status { get; } = status;
    public string? Code { get; } = code;
    public object? Items { get; } = items;
}

public record LineMismatch(string Sku, int Expected, int Actual);

public class StockIssueService(WarehouseDbContext db)
{
    const string InvalidState = "INVALID_STATE";
    const string IssueAlreadyExists = "ISSUE_ALREADY_EXISTS";
    const string InsufficientStock = "INSUFFICIENT_STOCK";

    // Giờ rời kho nhập tay chỉ chính xác đến giây và đồng hồ máy thủ kho có thể lệch máy chủ.
    static readonly TimeSpan ClockSkew = TimeSpan.FromMinutes(2);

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
        if (body.Lines?.Any(l => l is null) == true) throw BadRequest("Dòng hàng không hợp lệ.");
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
            throw Conflict(IssueAlreadyExists, "Đề xuất đã có phiếu xuất.");
        if (request.Status != StockRequestStatus.Approved)
            throw Conflict(InvalidState, "Đề xuất không ở trạng thái đã duyệt.");

        var approved = request.Lines.ToDictionary(l => l.Sku, l => l.Quantity);
        var mismatches = Compare(approved, prepared);
        if (mismatches.Count > 0) throw BadRequest("Hàng đã soạn không khớp phiếu gốc.", mismatches);
        await LockAndCheckReservedAsync(approved, ct);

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
            throw Conflict(IssueAlreadyExists, "Đề xuất đã có phiếu xuất.");
        }
        await tx.CommitAsync(ct);
        return await ToDtoAsync(issue, ct);
    }

    // Một BM02 chỉ có một BM03. Khi từ chối phiếu xuất, đóng luôn đề xuất và trả lại giữ chỗ.
    public async Task<StockIssueDto> RejectAsync(long id, string? reason, long actor, CancellationToken ct)
    {
        var note = Rules.Text(reason, "lý do từ chối", 250);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var issue = await LockIssueAsync(id, ct);
        Rules.Review(issue.Status, issue.CreatedById, actor);
        var items = await LockAndCheckReservedAsync(ApprovedLinesOf(issue), ct);
        foreach (var line in issue.Lines) items[line.Sku].Reserved -= line.ApprovedQuantity;
        issue.Status = StockIssueStatus.Rejected;
        issue.RejectionReason = note;
        issue.RejectedById = actor;
        issue.RejectedAt = Now();
        // Giữ người và ngày duyệt BM02. Quyết định từ chối thuộc về BM03.
        issue.Request.Status = StockRequestStatus.Rejected;
        issue.Request.RejectionReason = note;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await ToDtoAsync(issue, ct);
    }

    /// <summary>FR06 · Quản lý đối chiếu phiếu gốc và hàng giữ riêng rồi cho phép giao.</summary>
    public async Task<StockIssueDto> ApproveAsync(long issueId, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var issue = await LockIssueAsync(issueId, ct);
        if (issue.Status != StockIssueStatus.Pending)
            throw Conflict(InvalidState, "Phiếu xuất không ở trạng thái chờ duyệt.");
        if (issue.CreatedById == actorId)
            throw new StockIssueException(403, "Không được tự duyệt phiếu mình lập.");

        await LockAndCheckReservedAsync(ApprovedLinesOf(issue), ct);
        issue.Approve(actorId, Now());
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
            throw Conflict(InvalidState, "Phiếu xuất chưa được phép bàn giao.");

        var approved = ApprovedLinesOf(issue);
        if (body.Lines?.Any(l => l is null) == true) throw BadRequest("Dòng hàng không hợp lệ.");
        if (!body.DeliveredInFull || !body.SignedReceipt)
            throw BadRequest("Cần xác nhận đã giao đủ và đã có ký nhận.");
        var conditionNote = body.ConditionNote?.Trim();
        if (string.IsNullOrEmpty(conditionNote) || conditionNote.Length > 200)
            throw BadRequest("Cần ghi tình trạng hàng, tối đa 200 ký tự.");
        var notes = string.IsNullOrWhiteSpace(body.Notes) ? null : body.Notes.Trim();
        if (notes?.Length > 500) throw BadRequest("Ghi chú tối đa 500 ký tự.");
        var now = Now();
        if (body.LeftAt is not { } leftAt || leftAt < issue.ApprovedAt - ClockSkew || leftAt > now + ClockSkew)
            throw BadRequest("Giờ rời kho phải từ lúc duyệt phiếu xuất đến hiện tại.");
        var mismatches = Compare(approved, ToLineMap(body.Lines?.Select(l => (l.Sku, l.IssuedQuantity))));
        if (mismatches.Count > 0) throw BadRequest("Số thực xuất phải bằng số đã duyệt ở từng dòng.", mismatches);

        var items = await LockAndCheckReservedAsync(approved, ct);
        foreach (var line in issue.Lines)
        {
            var item = items[line.Sku];
            item.Reserved -= line.ApprovedQuantity;
            db.Add(StockMovement.Apply(item, -line.ApprovedQuantity, "issue", $"PX-{issue.Id:D4}", actorId));
            line.IssuedQuantity = line.ApprovedQuantity;
        }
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
            throw Conflict(InvalidState, "Đề xuất gốc không còn ở trạng thái đã duyệt.");
        var approved = issue.Request.Lines.ToDictionary(l => l.Sku, l => l.Quantity);
        var mismatches = Compare(approved, issue.Lines.ToDictionary(l => l.Sku, l => l.ApprovedQuantity));
        if (mismatches.Count > 0) throw Conflict(InvalidState, "Phiếu xuất không khớp đề xuất gốc.", mismatches);
        return approved;
    }

    /// <summary>
    /// Khóa các SKU theo mã tăng dần, kiểm tra hàng thực tế và phần đã giữ đủ cho phiếu,
    /// và tổng giữ khớp tổng các BM02 đã duyệt. Không so với tồn khả dụng.
    /// </summary>
    async Task<Dictionary<string, Item>> LockAndCheckReservedAsync(Dictionary<string, int> needed, CancellationToken ct)
    {
        var skus = needed.Keys.ToArray();
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM items WHERE sku = ANY({skus}) ORDER BY sku FOR UPDATE", ct);
        var items = await db.Set<Item>().Where(i => skus.Contains(i.Sku)).ToDictionaryAsync(i => i.Sku, ct);
        var held = await (
                from l in db.Set<StockRequestLine>()
                join r in db.Set<StockRequest>() on l.RequestId equals r.Id
                where r.Status == StockRequestStatus.Approved && skus.Contains(l.Sku)
                group l by l.Sku into g
                select new { Sku = g.Key, Total = g.Sum(x => x.Quantity) })
            .ToDictionaryAsync(x => x.Sku, x => x.Total, ct);

        var shortages = needed
            .Select(n => (n, item: items.GetValueOrDefault(n.Key)))
            .Where(x => x.item is null || x.item.OnHand < x.n.Value || x.item.Reserved < x.n.Value)
            .Select(x => new LineProblem(x.n.Key, x.n.Value, x.item is null ? 0 : Math.Min(x.item.OnHand, x.item.Reserved)))
            .ToList();
        if (shortages.Count > 0) throw Conflict(InsufficientStock, "Không đủ hàng đã giữ cho phiếu xuất.", shortages);
        if (items.Values.Any(i => i.Reserved != held.GetValueOrDefault(i.Sku)))
            throw Conflict(InvalidState, "Số giữ chỗ không khớp tổng các đề xuất đã duyệt.");
        return items;
    }

    public async Task<List<StockIssueDto>> ListAsync(string? status, CancellationToken ct)
    {
        var query = db.Set<StockIssue>().AsNoTracking().Include(i => i.Request).Include(i => i.Lines).AsQueryable();
        if (!string.IsNullOrWhiteSpace(status)) query = query.Where(i => i.Status == status.ToUpper());
        var issues = await query.OrderByDescending(i => i.Id).ToListAsync(ct);
        var skus = issues.SelectMany(i => i.Lines).Select(l => l.Sku).Distinct().ToArray();
        var items = await db.Set<Item>().AsNoTracking().Where(i => skus.Contains(i.Sku)).ToDictionaryAsync(i => i.Sku, ct);
        return issues.Select(issue => ToDto(issue, items)).ToList();
    }

    async Task<StockIssueDto> ToDtoAsync(StockIssue i, CancellationToken ct)
    {
        var skus = i.Lines.Select(l => l.Sku).ToList();
        var items = await db.Set<Item>().AsNoTracking()
            .Where(x => skus.Contains(x.Sku)).ToDictionaryAsync(x => x.Sku, ct);
        return ToDto(i, items);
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
            i.SignedReceipt, i.ConditionNote, i.Notes, i.LeftAt, i.HandedOverById, i.CompletedAt, i.RejectionReason, i.RejectedById, i.RejectedAt);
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

    static StockIssueException BadRequest(string title, object? items = null) => new(400, title, null, items);
    static StockIssueException NotFound(string title) => new(404, title);
    static StockIssueException Conflict(string code, string title, object? items = null) => new(409, title, code, items);
}
