using System.Data;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Inventory;

namespace WarehouseManagement.Modules.StockReceipts;

public sealed class StockReceiptService(WarehouseDbContext db, StockService stock)
{
    public Task<object> ListAsync(Paging paging, CancellationToken ct) => paging.ReadOrAllAsync(
        db.Set<StockReceipt>().AsNoTracking().Include(r => r.Lines).Include(r => r.Reconciliations)
            .OrderByDescending(r => r.CreatedAt).ThenByDescending(r => r.Id), ToDto, ct);

    public async Task<StockReceiptDto?> GetAsync(long receiptId, CancellationToken ct)
    {
        var receipt = await db.Set<StockReceipt>().AsNoTracking().Include(r => r.Lines).Include(r => r.Reconciliations)
            .FirstOrDefaultAsync(r => r.Id == receiptId, ct);
        return receipt is null ? null : ToDto(receipt);
    }

    public async Task<StockReceiptDto> CreateAsync(CreateStockReceiptRequest body, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var fingerprint = Documents.Fingerprint(body with { ClientRequestId = null });
        if (await db.FindCreatedAsync<StockReceipt>("STOCK_RECEIPT", actorId, body.ClientRequestId, fingerprint, ct) is { } createdId)
            return (await GetAsync(createdId, ct))!;
        var receipt = await ReadDraftAsync(body, ct);
        receipt.ClientRequestId = body.ClientRequestId;
        receipt.CreatedById = actorId;
        receipt.CreatedAt = Now();
        db.Add(receipt);
        await db.SaveChangesAsync(ct);
        Audit("CREATE", receipt, actorId, null, after: Snapshot(receipt), fingerprint: fingerprint);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(receipt);
    }

    public async Task<StockReceiptDto> ResubmitAsync(long receiptId, CreateStockReceiptRequest body, string? ifMatch, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var receipt = await LockAsync(receiptId, ct);
        if (receipt.CreatedById != actorId) throw new ApiException(403, "Chỉ người lập phiếu được gửi lại.");
        receipt.RequireVersion(ifMatch);
        if (receipt.Status != StockReceiptStatus.NeedsInfo)
            throw new ApiException(409, "Phiếu nhập không ở trạng thái trả bổ sung.", ErrorCodes.InvalidState);

        var draft = await ReadDraftAsync(body, ct);
        var before = Snapshot(receipt);
        (receipt.SupplierId, receipt.SupplierName, receipt.DeliveredBy, receipt.DeliveredOn, receipt.DeliveryNote,
            receipt.DiscrepancyReason, receipt.IsolationArea, receipt.Notes) =
            (draft.SupplierId, draft.SupplierName, draft.DeliveredBy, draft.DeliveredOn, draft.DeliveryNote,
                draft.DiscrepancyReason, draft.IsolationArea, draft.Notes);
        var drafted = draft.Lines.ToDictionary(l => l.Sku);
        foreach (var line in receipt.Lines.ToList())
        {
            if (drafted.Remove(line.Sku, out var next))
                (line.DocumentQuantity, line.ReceivedQuantity, line.AcceptedQuantity, line.DamagedQuantity) =
                    (next.DocumentQuantity, next.ReceivedQuantity, next.AcceptedQuantity, next.DamagedQuantity);
            else
                db.Remove(line);
        }
        receipt.Lines.AddRange(drafted.Values);
        receipt.Status = StockReceiptStatus.Pending;
        receipt.Version++;
        Audit("RESUBMIT", receipt, actorId, StockReceiptStatus.NeedsInfo, before: before, after: Snapshot(draft));

        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(receipt);
    }

    public async Task<StockReceiptDto> ApproveAsync(long receiptId, string? ifMatch, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var receipt = await LockPendingForReviewAsync(receiptId, ifMatch, actorId, ct);

        var lines = receipt.Lines.OrderBy(l => l.Sku, StringComparer.Ordinal).ToList();
        var items = await stock.LockItemsAsync(lines.Select(l => l.Sku), ct);
        receipt.Approve(actorId, Now());
        var approval = Audit("APPROVE", receipt, actorId, StockReceiptStatus.Pending,
            before: lines.ToDictionary(l => l.Sku, l => items[l.Sku].OnHand),
            after: lines.ToDictionary(l => l.Sku, l => items[l.Sku].OnHand + l.AcceptedQuantity));
        await stock.MoveAsync(approval, StockMovementKind.Receipt,
            lines.Select(l => new StockChange(l.Sku, l.AcceptedQuantity, 0, l.DamagedQuantity)), ct);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(receipt);
    }

    public Task<StockReceiptDto> RejectAsync(long receiptId, RejectStockReceiptRequest body, string? ifMatch, long actorId, CancellationToken ct) =>
        ReviewAsync(receiptId, body, ifMatch, actorId, "REJECT", "Lý do từ chối", (r, reason, now) => r.Reject(actorId, reason, now), ct);

    public Task<StockReceiptDto> RequestInfoAsync(long receiptId, RejectStockReceiptRequest body, string? ifMatch, long actorId, CancellationToken ct) =>
        ReviewAsync(receiptId, body, ifMatch, actorId, "REQUEST_INFO", "Lý do trả bổ sung", (r, reason, now) => r.RequestInfo(actorId, reason, now), ct);

    public async Task<StockReceiptDto> ReconcileAsync(long receiptId, ReconcileStockReceiptRequest body, string? ifMatch, long actorId, CancellationToken ct)
    {
        var contact = body.ContactName?.Trim() ?? "";
        var outcome = body.Outcome?.Trim() ?? "";
        var action = body.ActionTaken?.Trim() ?? "";
        var now = Now();
        if (contact.Length is 0 or > 120) throw BadRequest("Người đại diện nhà cung cấp không được trống và tối đa 120 ký tự.");
        if (body.OccurredAt is not { } occurredAt || occurredAt > now)
            throw BadRequest("Thời điểm đối soát phải có và không sau hiện tại.");
        if (outcome.Length is 0 or > 500) throw BadRequest("Kết quả đối soát không được trống và tối đa 500 ký tự.");
        if (action.Length is 0 or > 500) throw BadRequest("Cách xử lý không được trống và tối đa 500 ký tự.");

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var receipt = await LockAsync(receiptId, ct);
        receipt.RequireVersion(ifMatch);
        if (receipt.Status is not (StockReceiptStatus.Pending or StockReceiptStatus.NeedsInfo))
            throw new ApiException(409, "Phiếu nhập đã chốt, không ghi thêm đối soát.", ErrorCodes.InvalidState);

        receipt.Reconciliations.Add(new StockReceiptReconciliation
        {
            ContactName = contact,
            OccurredAt = occurredAt.ToUniversalTime(),
            Outcome = outcome,
            ActionTaken = action,
            RecordedById = actorId,
            RecordedAt = now,
        });
        receipt.Version++;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(receipt);
    }

    async Task<StockReceiptDto> ReviewAsync(long receiptId, RejectStockReceiptRequest body, string? ifMatch, long actorId, string action, string label,
        Action<StockReceipt, string, DateTimeOffset> decide, CancellationToken ct)
    {
        var reason = body.Reason?.Trim() ?? "";
        if (reason.Length is 0 or > 250) throw BadRequest($"{label} không được trống và tối đa 250 ký tự.");

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var receipt = await LockPendingForReviewAsync(receiptId, ifMatch, actorId, ct);
        decide(receipt, reason, Now());
        Audit(action, receipt, actorId, StockReceiptStatus.Pending, reason);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(receipt);
    }

    AuditEvent Audit(string action, StockReceipt receipt, long actorId, string? oldStatus, string? reason = null,
        object? before = null, object? after = null, string? fingerprint = null) =>
        db.Add(AuditEvent.For("STOCK_RECEIPT", receipt.Id, action, actorId, oldStatus, receipt.Status, reason, before, after, fingerprint)).Entity;

    internal static object Snapshot(StockReceipt r) => new
    {
        r.SupplierId, r.SupplierName, r.DeliveredBy, r.DeliveredOn, r.DeliveryNote, r.DiscrepancyReason, r.IsolationArea, r.Notes,
        Lines = r.Lines.OrderBy(l => l.Sku, StringComparer.Ordinal).Select(l => new
        {
            l.Sku, l.DocumentQuantity, l.ReceivedQuantity, l.AcceptedQuantity, l.DamagedQuantity,
        }).ToList(),
    };

    async Task<StockReceipt> LockAsync(long receiptId, CancellationToken ct)
    {
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stock_receipts WHERE id = {receiptId} FOR UPDATE", ct);
        return await db.Set<StockReceipt>().Include(r => r.Lines).Include(r => r.Reconciliations)
            .FirstOrDefaultAsync(r => r.Id == receiptId, ct)
            ?? throw new ApiException(404, "Không tìm thấy phiếu nhập.");
    }

    async Task<StockReceipt> LockPendingForReviewAsync(long receiptId, string? ifMatch, long actorId, CancellationToken ct)
    {
        var receipt = await LockAsync(receiptId, ct);
        if (receipt.CreatedById == actorId) throw new ApiException(403, "Không được tự xử lý phiếu mình lập.");
        receipt.RequireVersion(ifMatch);
        if (receipt.Status != StockReceiptStatus.Pending)
            throw new ApiException(409, "Phiếu nhập không ở trạng thái chờ duyệt.", ErrorCodes.InvalidState);
        return receipt;
    }

    internal async Task<StockReceipt> ReadDraftAsync(CreateStockReceiptRequest body, CancellationToken ct)
    {
        var deliveredBy = body.DeliveredBy?.Trim() ?? "";
        var deliveryNote = body.DeliveryNote?.Trim() ?? "";
        var discrepancy = string.IsNullOrWhiteSpace(body.DiscrepancyReason) ? null : body.DiscrepancyReason.Trim();
        var isolationArea = string.IsNullOrWhiteSpace(body.IsolationArea) ? null : body.IsolationArea.Trim();
        var notes = string.IsNullOrWhiteSpace(body.Notes) ? null : body.Notes.Trim();
        if (body.SupplierId is null) throw BadRequest("Cần chọn nhà cung cấp.");
        if (deliveredBy.Length is 0 or > 120) throw BadRequest("Người giao không được trống và tối đa 120 ký tự.");
        if (body.DeliveredOn is not { } deliveredOn || deliveredOn > VietnamToday())
            throw BadRequest("Ngày giao phải có và không sau hôm nay.");
        if (deliveryNote.Length is 0 or > 60) throw BadRequest("Số chứng từ giao hàng không được trống và tối đa 60 ký tự.");
        if (discrepancy?.Length > 250) throw BadRequest("Lý do chênh lệch tối đa 250 ký tự.");
        if (isolationArea?.Length > 120) throw BadRequest("Khu cách ly tối đa 120 ký tự.");
        if (notes?.Length > 500) throw BadRequest("Ghi chú tối đa 500 ký tự.");

        var lines = ValidateLines(body.Lines);
        if (lines.Any(l => l.DamagedQuantity > 0) && isolationArea is null)
            throw BadRequest("Có hàng lỗi thì phải ghi khu cách ly.");
        if (lines.Any(l => l.HasDiscrepancy()) && discrepancy is null)
            throw BadRequest("Có giao thiếu, giao thừa hoặc hàng lỗi thì phải ghi lý do chênh lệch.");

        var supplier = await db.Set<Supplier>().AsNoTracking().FirstOrDefaultAsync(s => s.Id == body.SupplierId, ct);
        if (supplier is not { IsActive: true }) throw BadRequest("Nhà cung cấp không tồn tại hoặc đã ngưng hợp tác.");

        var items = await stock.LockItemsAsync(lines.Select(l => l.Sku), ct);
        var unknown = lines.Where(l => !items.ContainsKey(l.Sku)).Select(l => l.Sku).ToList();
        if (unknown.Count > 0) throw BadRequest($"Mã hàng không tồn tại: {string.Join(", ", unknown)}.");
        var inactive = lines.Where(l => !items[l.Sku].IsActive).Select(l => l.Sku).ToList();
        if (inactive.Count > 0) throw BadRequest($"Mặt hàng đã ngưng áp dụng: {string.Join(", ", inactive)}.");

        foreach (var line in lines)
            (line.ItemName, line.Unit) = (items[line.Sku].Name, items[line.Sku].Unit);

        return new StockReceipt
        {
            SupplierId = supplier.Id,
            SupplierName = supplier.Name,
            DeliveredBy = deliveredBy,
            DeliveredOn = deliveredOn,
            DeliveryNote = deliveryNote,
            DiscrepancyReason = discrepancy,
            IsolationArea = isolationArea,
            Notes = notes,
            Lines = lines,
        };
    }

    static List<StockReceiptLine> ValidateLines(List<CreateStockReceiptLineDto?>? lines)
    {
        if (lines is null || lines.Count == 0) throw BadRequest("Phiếu nhập cần ít nhất một dòng hàng.");
        var result = new List<StockReceiptLine>();
        foreach (var line in lines)
        {
            var sku = line?.Sku?.Trim().ToUpperInvariant();
            if (line is null || string.IsNullOrEmpty(sku)) throw BadRequest("Mã hàng (SKU) không được để trống.");
            if (result.Any(l => l.Sku == sku)) throw BadRequest($"Mã hàng {sku} bị trùng trong phiếu nhập.");
            var mapped = new StockReceiptLine
            {
                Sku = sku,
                DocumentQuantity = line.DocumentQuantity,
                ReceivedQuantity = line.ReceivedQuantity,
                AcceptedQuantity = line.AcceptedQuantity,
                DamagedQuantity = line.DamagedQuantity,
            };
            if (!mapped.IsBalanced())
                throw BadRequest($"Dòng {sku}: số chứng từ phải > 0, số đạt và số lỗi không âm, thực nhận phải bằng đạt + lỗi.");
            result.Add(mapped);
        }
        return result.OrderBy(l => l.Sku, StringComparer.Ordinal).ToList();
    }

    static StockReceiptDto ToDto(StockReceipt r) => new(
        r.Id, $"PN-{r.Id:D4}", r.Status, r.Version, r.SupplierId, r.SupplierName, r.DeliveredBy, r.DeliveredOn, r.DeliveryNote,
        r.DiscrepancyReason, r.IsolationArea, r.Notes,
        r.CreatedById, r.CreatedAt, r.ReviewedById, r.ReviewedAt, r.RejectionReason,
        r.Lines.OrderBy(l => l.Sku, StringComparer.Ordinal).Select(l => new StockReceiptLineDto(
            l.Sku, l.ItemName, l.Unit, l.DocumentQuantity, l.ReceivedQuantity,
            l.AcceptedQuantity, l.DamagedQuantity,
            Math.Max(l.DocumentQuantity - l.ReceivedQuantity, 0),
            Math.Max(l.ReceivedQuantity - l.DocumentQuantity, 0))).ToList(),
        r.Reconciliations.OrderBy(x => x.RecordedAt).ThenBy(x => x.Id).Select(x => new StockReceiptReconciliationDto(
            x.Id, x.ContactName, x.OccurredAt, x.Outcome, x.ActionTaken, x.RecordedById, x.RecordedAt)).ToList());

    static DateOnly VietnamToday() =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTimeOffset.UtcNow, "Asia/Ho_Chi_Minh").Date);

    static DateTimeOffset Now()
    {
        var now = DateTimeOffset.UtcNow;
        return now.AddTicks(-(now.Ticks % 10));
    }

    static ApiException BadRequest(string title) => new(400, title);
}
