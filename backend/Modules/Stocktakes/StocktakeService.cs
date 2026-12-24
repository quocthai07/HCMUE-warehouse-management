using System.Data;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Inventory;

namespace WarehouseManagement.Modules.Stocktakes;

/// <summary>UC09 · BM05: Mở đợt kiểm kê, chốt đếm khớp (CLOSED), trình duyệt chênh lệch, đếm lại và duyệt điều chỉnh tồn.</summary>
public class StocktakeService(WarehouseDbContext db, StockService stock)
{
    public Task<object> ListAsync(string? status, Paging paging, CancellationToken ct)
    {
        var query = db.Set<Stocktake>().AsNoTracking().Include(s => s.Lines);
        var filtered = string.IsNullOrWhiteSpace(status)
            ? query
            : query.Where(s => s.Status == status.Trim().ToUpperInvariant());
        var ordered = filtered.OrderByDescending(s => s.CreatedAt).ThenByDescending(s => s.Id);
        return paging.ReadOrAllAsync(ordered, ToDto, ct);
    }

    public async Task<StocktakeDto?> GetAsync(long stocktakeId, CancellationToken ct)
    {
        var stocktake = await db.Set<Stocktake>().AsNoTracking()
            .Include(s => s.Lines)
            .FirstOrDefaultAsync(s => s.Id == stocktakeId, ct);
        return stocktake is null ? null : ToDto(stocktake);
    }

    public async Task<StocktakeDto> CreateAsync(CreateStocktakeRequest body, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var fingerprint = Documents.Fingerprint(body with { ClientRequestId = null });
        if (await db.FindCreatedAsync<Stocktake>("STOCKTAKE", actorId, body.ClientRequestId, fingerprint, ct) is { } createdId)
            return (await GetAsync(createdId, ct))!;

        var (area, participants) = ValidateOpenHeader(body.Area, body.Participants);

        string[] skus;
        if (body.Skus is null)
        {
            skus = await db.Set<Item>().AsNoTracking()
                .Where(i => i.IsActive)
                .OrderBy(i => i.Sku)
                .Select(i => i.Sku)
                .ToArrayAsync(ct);
            if (skus.Length == 0)
                throw BadRequest("Kho hiện chưa có mặt hàng đang hoạt động để mở kiểm kê.");
        }
        else
        {
            skus = ValidateRequestedSkus(body.Skus);
        }

        // Khóa các mặt hàng theo SKU tăng dần để chụp đúng BookQuantity và StockVersion tại mốc kiểm kê.
        var items = await stock.LockItemsAsync(skus, ct);
        var unknown = skus.Where(sku => !items.ContainsKey(sku)).ToList();
        if (unknown.Count > 0)
            throw BadRequest($"Mã hàng không tồn tại: {string.Join(", ", unknown)}.");
        var inactive = skus.Where(sku => !items[sku].IsActive).ToList();
        if (inactive.Count > 0)
            throw BadRequest($"Mặt hàng đã ngưng áp dụng: {string.Join(", ", inactive)}.");

        var now = Now();
        var stocktake = new Stocktake
        {
            Area = area,
            Participants = participants,
            CountedAt = now,
            RoundNumber = 1,
            Status = StocktakeStatus.Counting,
            CreatedById = actorId,
            CreatedAt = now,
            ClientRequestId = body.ClientRequestId,
            Lines = skus.Select(sku =>
            {
                var item = items[sku];
                return new StocktakeLine
                {
                    Sku = sku,
                    ItemName = item.Name,
                    Unit = item.Unit,
                    BookQuantity = item.OnHand,
                    StockVersion = item.StockVersion,
                };
            }).ToList(),
        };

        db.Add(stocktake);
        await db.SaveChangesAsync(ct);
        Audit("CREATE", stocktake, actorId, null, after: Snapshot(stocktake), fingerprint: fingerprint);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(stocktake);
    }

    public async Task<StocktakeDto> SubmitAsync(long stocktakeId, SubmitStocktakeRequest body, string? ifMatch, long actorId, CancellationToken ct)
    {
        var proposedAction = ValidateOptionalAction(body.ProposedAction);

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var stocktake = await LockAsync(stocktakeId, ct);

        // Kiểm tra quyền trước phiên bản và trạng thái.
        EnsureCreator(stocktake, actorId, "Chỉ thủ kho lập biên bản được gửi kết quả kiểm kê.");
        stocktake.RequireVersion(ifMatch);
        if (stocktake.Status != StocktakeStatus.Counting)
            throw Conflict(ErrorCodes.InvalidState, "Biên bản kiểm kê không ở trạng thái đang đếm.");

        var scopeBySku = stocktake.Lines.ToDictionary(l => l.Sku, StringComparer.Ordinal);
        var submittedBySku = ValidateSubmittedLines(body.Lines, scopeBySku);

        var skus = scopeBySku.Keys.OrderBy(s => s, StringComparer.Ordinal).ToArray();
        var items = await stock.LockItemsAsync(skus, ct);

        // T25: Đối chiếu StockVersion tại mốc chụp với hiện tại (phát hiện cả trường hợp +N rồi -N quay về số cũ).
        EnsureSnapshotFresh(stocktake.Lines, items, "Tồn kho đã phát sinh biến động sau mốc kiểm kê. Vui lòng mở vòng kiểm đếm lại.");

        var evaluated = EvaluateCountedLines(stocktake.Lines, submittedBySku, items);
        var before = Snapshot(stocktake);

        foreach (var line in stocktake.Lines)
        {
            var next = evaluated.LinesBySku[line.Sku];
            line.CountedQuantity = next.Counted;
            line.ProposedQuantity = next.Proposed;
            line.Reason = next.Reason;
            line.AllLocationsCounted = next.AllLocationsCounted;
        }

        if (evaluated.AllMatched)
            stocktake.SubmitClosed(proposedAction);
        else
            stocktake.SubmitPending(proposedAction);

        Audit("SUBMIT", stocktake, actorId, StocktakeStatus.Counting, proposedAction, before: before, after: Snapshot(stocktake));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(stocktake);
    }

    public async Task<StocktakeDto> RecountAsync(long stocktakeId, ReviewStocktakeRequest body, string? ifMatch, long actorId, CancellationToken ct)
    {
        var reason = ValidateRequiredReason(body.Reason, "Lý do kiểm đếm lại");

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var stocktake = await LockAsync(stocktakeId, ct);

        EnsureCreator(stocktake, actorId, "Chỉ thủ kho lập biên bản được mở vòng kiểm đếm lại.");
        stocktake.RequireVersion(ifMatch);
        if (stocktake.Status is not (StocktakeStatus.Counting or StocktakeStatus.NeedsInfo))
            throw Conflict(ErrorCodes.InvalidState, "Chỉ mở vòng kiểm đếm lại khi biên bản đang đếm hoặc được trả bổ sung.");

        var oldStatus = stocktake.Status;
        var before = Snapshot(stocktake);

        var skus = stocktake.Lines.Select(l => l.Sku).OrderBy(s => s, StringComparer.Ordinal).ToArray();
        var items = await stock.LockItemsAsync(skus, ct);
        EnsureCanRecount(stocktake, items);

        var now = Now();
        foreach (var line in stocktake.Lines)
        {
            var item = items[line.Sku];
            line.ItemName = item.Name;
            line.Unit = item.Unit;
            line.BookQuantity = item.OnHand;
            line.StockVersion = item.StockVersion;
            line.CountedQuantity = null;
            line.ProposedQuantity = null;
            line.Reason = null;
            line.AllLocationsCounted = null;
        }
        stocktake.Recount(now);

        Audit("RECOUNT", stocktake, actorId, oldStatus, reason, before: before, after: Snapshot(stocktake));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(stocktake);
    }

    public async Task<StocktakeDto> ApproveAsync(long stocktakeId, string? ifMatch, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var stocktake = await LockPendingForReviewAsync(stocktakeId, ifMatch, actorId, ct);

        var orderedLines = stocktake.Lines.OrderBy(l => l.Sku, StringComparer.Ordinal).ToList();
        var items = await stock.LockItemsAsync(orderedLines.Select(l => l.Sku), ct);

        // T25 & T26: Kiểm tra lại mốc phiên bản tồn và lượng giữ chỗ dưới khóa SKU trước khi ghi sổ.
        EnsureSnapshotFresh(orderedLines, items, "Tồn kho đã thay đổi sau mốc kiểm kê. Hãy trả bổ sung để thủ kho kiểm đếm lại.");
        EnsureNotBelowReserved(orderedLines, items);

        // D04. Phiếu chờ duyệt trước khi nâng cấp phải được trả về để đếm lại.
        var unconfirmed = orderedLines.FirstOrDefault(l =>
            (l.CountedQuantity != l.BookQuantity || l.ProposedQuantity != l.BookQuantity) && l.AllLocationsCounted != true);
        if (unconfirmed is not null)
            throw Conflict(ErrorCodes.InvalidState,
                $"Dòng {unconfirmed.Sku} chưa xác nhận đã đếm đủ mọi vị trí trong kho. Hãy trả bổ sung để đếm lại.");

        // T37 & RBTV7: Chỉ ghi biến động ADJUSTMENT cho các SKU có thay đổi thực tế (ProposedQuantity - OnHand != 0).
        var changedLines = orderedLines
            .Where(l => l.ProposedQuantity!.Value != items[l.Sku].OnHand)
            .ToList();

        stocktake.Approve(actorId, Now());
        var approval = Audit(
            "APPROVE",
            stocktake,
            actorId,
            StocktakeStatus.Pending,
            before: changedLines.ToDictionary(l => l.Sku, l => items[l.Sku].OnHand),
            after: changedLines.ToDictionary(l => l.Sku, l => l.ProposedQuantity!.Value));

        if (changedLines.Count > 0)
        {
            await stock.MoveAsync(
                approval,
                StockMovementKind.Adjustment,
                changedLines.Select(l => new StockChange(l.Sku, l.ProposedQuantity!.Value - items[l.Sku].OnHand, 0)),
                ct);
        }

        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(stocktake);
    }

    public Task<StocktakeDto> RejectAsync(long stocktakeId, ReviewStocktakeRequest body, string? ifMatch, long actorId, CancellationToken ct) =>
        ReviewWithReasonAsync(stocktakeId, body, ifMatch, actorId, "REJECT", "Lý do từ chối",
            (s, reason, now) => s.Reject(actorId, reason, now), ct);

    public Task<StocktakeDto> RequestInfoAsync(long stocktakeId, ReviewStocktakeRequest body, string? ifMatch, long actorId, CancellationToken ct) =>
        ReviewWithReasonAsync(stocktakeId, body, ifMatch, actorId, "REQUEST_INFO", "Lý do trả bổ sung",
            (s, reason, now) => s.RequestInfo(actorId, reason, now), ct);

    async Task<StocktakeDto> ReviewWithReasonAsync(long stocktakeId, ReviewStocktakeRequest body, string? ifMatch,
        long actorId, string action, string label, Action<Stocktake, string, DateTimeOffset> decide, CancellationToken ct)
    {
        var reason = ValidateRequiredReason(body.Reason, label);

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var stocktake = await LockPendingForReviewAsync(stocktakeId, ifMatch, actorId, ct);

        decide(stocktake, reason, Now());
        Audit(action, stocktake, actorId, StocktakeStatus.Pending, reason);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(stocktake);
    }

    async Task<Stocktake> LockAsync(long stocktakeId, CancellationToken ct)
    {
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stocktakes WHERE id = {stocktakeId} FOR UPDATE", ct);
        return await db.Set<Stocktake>().Include(s => s.Lines)
            .FirstOrDefaultAsync(s => s.Id == stocktakeId, ct)
            ?? throw NotFound("Không tìm thấy biên bản kiểm kê.");
    }

    async Task<Stocktake> LockPendingForReviewAsync(long stocktakeId, string? ifMatch, long actorId, CancellationToken ct)
    {
        var stocktake = await LockAsync(stocktakeId, ct);
        EnsureNotSelfReview(stocktake, actorId);
        stocktake.RequireVersion(ifMatch);
        if (stocktake.Status != StocktakeStatus.Pending)
            throw Conflict(ErrorCodes.InvalidState, "Biên bản kiểm kê không ở trạng thái chờ duyệt.");
        return stocktake;
    }

    AuditEvent Audit(string action, Stocktake stocktake, long actorId, string? oldStatus, string? reason = null,
        object? before = null, object? after = null, string? fingerprint = null) =>
        db.Add(AuditEvent.For("STOCKTAKE", stocktake.Id, action, actorId, oldStatus, stocktake.Status, reason, before, after, fingerprint)).Entity;

    internal static (string Area, string Participants) ValidateOpenHeader(string? rawArea, string? rawParticipants)
    {
        var area = rawArea?.Trim() ?? "";
        var participants = rawParticipants?.Trim() ?? "";
        if (area.Length is 0 or > 120)
            throw BadRequest("Khu vực kiểm kê không được trống và tối đa 120 ký tự.");
        if (participants.Length is 0 or > 250)
            throw BadRequest("Thành phần tham gia kiểm kê không được trống và tối đa 250 ký tự.");
        return (area, participants);
    }

    internal static string[] ValidateRequestedSkus(List<string?> skus)
    {
        if (skus.Count == 0)
            throw BadRequest("Phạm vi kiểm kê cần ít nhất một mặt hàng.");

        var set = new HashSet<string>(StringComparer.Ordinal);
        foreach (var raw in skus)
        {
            var sku = raw?.Trim() ?? "";
            if (sku.Length is 0 or > 32)
                throw BadRequest("Mã hàng (SKU) trong phạm vi kiểm kê không hợp lệ.");
            if (!set.Add(sku))
                throw BadRequest($"Mã hàng {sku} bị trùng trong phạm vi kiểm kê.");
        }
        return set.OrderBy(s => s, StringComparer.Ordinal).ToArray();
    }

    internal static string? ValidateOptionalAction(string? rawAction)
    {
        if (string.IsNullOrWhiteSpace(rawAction)) return null;
        var trimmed = rawAction.Trim();
        if (trimmed.Length > 250)
            throw BadRequest("Đề xuất xử lý tối đa 250 ký tự.");
        return trimmed;
    }

    internal static string ValidateRequiredReason(string? rawReason, string label)
    {
        var reason = rawReason?.Trim();
        if (string.IsNullOrEmpty(reason) || reason.Length > 250)
            throw BadRequest($"{label} không được trống và tối đa 250 ký tự.");
        return reason;
    }

    internal static void EnsureCreator(Stocktake stocktake, long actorId, string message)
    {
        if (stocktake.CreatedById != actorId)
            throw Forbidden(message);
    }

    internal static void EnsureCanRecount(Stocktake stocktake, IReadOnlyDictionary<string, Item> currentItems)
    {
        if (stocktake.Status is not (StocktakeStatus.Counting or StocktakeStatus.NeedsInfo))
            throw Conflict(ErrorCodes.InvalidState, "Chỉ mở vòng kiểm đếm lại khi biên bản đang đếm hoặc được trả bổ sung.");

        if (stocktake.Status == StocktakeStatus.Counting &&
            !stocktake.Lines.Any(l => !currentItems.TryGetValue(l.Sku, out var item) || item.StockVersion != l.StockVersion))
        {
            throw Conflict(ErrorCodes.InvalidState, "Phiên kiểm kê chưa có biến động tồn kho, không cần mở vòng đếm lại.");
        }
    }

    internal static void EnsureNotSelfReview(Stocktake stocktake, long actorId)
    {
        if (stocktake.CreatedById == actorId)
            throw Forbidden("Không được tự xử lý biên bản kiểm kê mình lập.");
    }

    internal static Dictionary<string, SubmitStocktakeLineDto> ValidateSubmittedLines(
        List<SubmitStocktakeLineDto?>? rawLines,
        IReadOnlyDictionary<string, StocktakeLine> scopeBySku)
    {
        if (rawLines is null || rawLines.Count == 0)
            throw BadRequest("Cần gửi đầy đủ kết quả kiểm đếm cho phạm vi biên bản.");

        var submitted = new Dictionary<string, SubmitStocktakeLineDto>(StringComparer.Ordinal);
        foreach (var line in rawLines)
        {
            if (line is null)
                throw BadRequest("Dòng kiểm kê không hợp lệ.");

            var sku = line.Sku?.Trim() ?? "";
            if (sku.Length == 0)
                throw BadRequest("Mã hàng (SKU) không được để trống.");
            if (!scopeBySku.ContainsKey(sku))
                throw BadRequest($"Mã hàng {sku} không thuộc phạm vi biên bản kiểm kê này.");
            if (!submitted.TryAdd(sku, line with { Sku = sku }))
                throw BadRequest($"Mã hàng {sku} bị trùng trong dữ liệu gửi lên.");
        }

        // D04 & T23: Phải có đầy đủ mọi SKU trong phạm vi và không dòng nào được để trống (null != 0).
        var missing = scopeBySku.Keys.Where(sku => !submitted.ContainsKey(sku)).OrderBy(s => s, StringComparer.Ordinal).ToList();
        if (missing.Count > 0)
            throw BadRequest($"Chưa gửi kết quả kiểm đếm cho mặt hàng: {string.Join(", ", missing)}.");

        return submitted;
    }

    internal static void EnsureSnapshotFresh(
        IEnumerable<StocktakeLine> lines,
        IReadOnlyDictionary<string, Item> currentItems,
        string message)
    {
        var stale = lines
            .Where(l => !currentItems.TryGetValue(l.Sku, out var item) || item.StockVersion != l.StockVersion)
            .OrderBy(l => l.Sku, StringComparer.Ordinal)
            .Select(l =>
            {
                currentItems.TryGetValue(l.Sku, out var item);
                return new StocktakeStaleItem(l.Sku, l.StockVersion, item?.StockVersion ?? -1, item?.OnHand ?? 0);
            })
            .ToList();

        if (stale.Count > 0)
            throw Conflict(ErrorCodes.StocktakeStale, message, stale);
    }

    internal record EvaluatedLine(int Counted, int Proposed, string? Reason, bool? AllLocationsCounted);
    internal record EvaluatedStocktake(bool AllMatched, Dictionary<string, EvaluatedLine> LinesBySku);

    internal static EvaluatedStocktake EvaluateCountedLines(
        IEnumerable<StocktakeLine> scopeLines,
        IReadOnlyDictionary<string, SubmitStocktakeLineDto> submittedBySku,
        IReadOnlyDictionary<string, Item> currentItems)
    {
        var ordered = scopeLines.OrderBy(l => l.Sku, StringComparer.Ordinal).ToList();
        var result = new Dictionary<string, EvaluatedLine>(StringComparer.Ordinal);
        var belowReserved = new List<BelowReservedItem>();
        var allMatched = true;

        foreach (var line in ordered)
        {
            var input = submittedBySku[line.Sku];
            if (input.CountedQuantity is not { } counted)
                throw BadRequest($"Dòng {line.Sku}: chưa nhập số thực đếm (nhập 0 nếu không còn hàng).");
            if (counted < 0)
                throw BadRequest($"Dòng {line.Sku}: số thực đếm phải là số nguyên không âm.");

            var reason = string.IsNullOrWhiteSpace(input.Reason) ? null : input.Reason.Trim();
            if (reason is { Length: > 250 })
                throw BadRequest($"Dòng {line.Sku}: lý do tối đa 250 ký tự.");

            int proposed;
            if (input.ProposedQuantity is { } explicitProposed)
            {
                if (explicitProposed < 0)
                    throw BadRequest($"Dòng {line.Sku}: mức tồn đề xuất phải là số nguyên không âm.");
                proposed = explicitProposed;
            }
            else if (counted == line.BookQuantity)
            {
                proposed = line.BookQuantity;
            }
            else
            {
                throw BadRequest($"Dòng {line.Sku}: có chênh lệch nên cần nhập mức tồn đề xuất.");
            }

            if (counted == line.BookQuantity && proposed != line.BookQuantity)
                throw BadRequest($"Dòng {line.Sku}: thực đếm khớp sổ, không được đề xuất thay đổi tồn.");

            var hasDifference = counted != line.BookQuantity;
            if (hasDifference)
            {
                allMatched = false;
                if (reason is null)
                    throw BadRequest($"Dòng {line.Sku}: có chênh lệch nên bắt buộc nhập lý do giải trình.");
                if (input.AllLocationsCounted != true)
                    throw BadRequest($"Dòng {line.Sku}: cần xác nhận đã đếm đủ mọi vị trí trong kho trước khi gửi điều chỉnh.");
            }

            var reserved = currentItems[line.Sku].Reserved;
            if (proposed < reserved)
                belowReserved.Add(new BelowReservedItem(line.Sku, proposed, reserved));

            result[line.Sku] = new EvaluatedLine(counted, proposed, reason, hasDifference ? input.AllLocationsCounted : null);
        }

        // Chỉ kiểm tra BELOW_RESERVED khi có đề xuất điều chỉnh (nếu mọi dòng đều khớp BookQuantity == OnHand >= Reserved thì luôn hợp lệ).
        if (!allMatched && belowReserved.Count > 0)
            throw Conflict(ErrorCodes.BelowReserved, "Mức tồn đề xuất không được thấp hơn lượng hàng đang giữ chỗ.", belowReserved);

        return new EvaluatedStocktake(allMatched, result);
    }

    internal static void EnsureNotBelowReserved(IEnumerable<StocktakeLine> lines, IReadOnlyDictionary<string, Item> currentItems)
    {
        var violations = new List<BelowReservedItem>();
        foreach (var line in lines.OrderBy(l => l.Sku, StringComparer.Ordinal))
        {
            if (line.CountedQuantity is null || line.ProposedQuantity is not { } proposed)
                throw BadRequest($"Dòng {line.Sku}: dữ liệu đề xuất điều chỉnh chưa hoàn chỉnh.");

            var reserved = currentItems[line.Sku].Reserved;
            if (proposed < reserved)
                violations.Add(new BelowReservedItem(line.Sku, proposed, reserved));
        }

        if (violations.Count > 0)
            throw Conflict(ErrorCodes.BelowReserved, "Mức tồn đề xuất không được thấp hơn lượng hàng đang giữ chỗ.", violations);
    }

    internal static object Snapshot(Stocktake s) => new
    {
        s.Area,
        s.Participants,
        s.RoundNumber,
        s.CountedAt,
        s.ProposedAction,
        s.Status,
        Lines = s.Lines.OrderBy(l => l.Sku, StringComparer.Ordinal)
            .Select(l => new
            {
                l.Sku,
                l.ItemName,
                l.Unit,
                l.BookQuantity,
                l.StockVersion,
                l.CountedQuantity,
                Difference = l.CountedQuantity is { } c ? (int?)(c - l.BookQuantity) : null,
                l.ProposedQuantity,
                l.Reason,
                l.AllLocationsCounted,
            })
            .ToList(),
    };

    internal static StocktakeDto ToDto(Stocktake s) => new(
        s.Id,
        $"KK-{s.Id:D4}",
        s.Status,
        s.Version,
        s.RoundNumber,
        s.Area,
        s.Participants,
        s.CountedAt,
        s.ProposedAction,
        s.CreatedById,
        s.CreatedAt,
        s.ReviewedById,
        s.ReviewedAt,
        s.RejectionReason,
        s.AppliedById,
        s.AppliedAt,
        s.Lines.OrderBy(l => l.Sku, StringComparer.Ordinal)
            .Select(l => new StocktakeLineDto(
                l.Sku,
                l.ItemName,
                l.Unit,
                l.BookQuantity,
                l.StockVersion,
                l.CountedQuantity,
                l.CountedQuantity is { } c ? c - l.BookQuantity : null,
                l.ProposedQuantity,
                l.Reason,
                l.AllLocationsCounted))
            .ToList());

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
