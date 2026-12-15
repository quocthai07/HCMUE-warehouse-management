using System.Data;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Inventory;

namespace WarehouseManagement.Modules.StockReceipts;

/// <summary>UC08 · BM04: thủ kho lập phiếu nhập, quản lý duyệt thì mới cộng tồn hàng đạt và ghi hàng lỗi.</summary>
public sealed class StockReceiptService(WarehouseDbContext db, StockService stock)
{
    public async Task<List<StockReceiptDto>> ListAsync(CancellationToken ct)
    {
        var receipts = await db.Set<StockReceipt>().AsNoTracking().Include(r => r.Lines)
            .OrderByDescending(r => r.CreatedAt).ThenByDescending(r => r.Id).ToListAsync(ct);
        return await ToDtosAsync(receipts, ct);
    }

    public async Task<StockReceiptDto?> GetAsync(long receiptId, CancellationToken ct)
    {
        var receipt = await db.Set<StockReceipt>().AsNoTracking().Include(r => r.Lines)
            .FirstOrDefaultAsync(r => r.Id == receiptId, ct);
        return receipt is null ? null : (await ToDtosAsync([receipt], ct))[0];
    }

    public async Task<StockReceiptDto> CreateAsync(CreateStockReceiptRequest body, long actorId, CancellationToken ct)
    {
        var supplier = body.SupplierName?.Trim() ?? "";
        var deliveryNote = body.DeliveryNote?.Trim() ?? "";
        var isolationArea = string.IsNullOrWhiteSpace(body.IsolationArea) ? null : body.IsolationArea.Trim();
        var notes = string.IsNullOrWhiteSpace(body.Notes) ? null : body.Notes.Trim();
        if (supplier.Length is 0 or > 120) throw BadRequest("Nhà cung cấp không được trống và tối đa 120 ký tự.");
        if (deliveryNote.Length is 0 or > 60) throw BadRequest("Số chứng từ giao hàng không được trống và tối đa 60 ký tự.");
        if (isolationArea?.Length > 120) throw BadRequest("Khu cách ly tối đa 120 ký tự.");
        if (notes?.Length > 500) throw BadRequest("Ghi chú tối đa 500 ký tự.");

        var lines = ValidateLines(body.Lines);
        if (lines.Any(l => l.DamagedQuantity > 0) && isolationArea is null)
            throw BadRequest("Có hàng lỗi thì phải ghi khu cách ly.");

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var items = await stock.LockItemsAsync(lines.Select(l => l.Sku).Order(StringComparer.Ordinal), ct);
        var unknown = lines.Where(l => !items.ContainsKey(l.Sku)).Select(l => l.Sku).ToList();
        if (unknown.Count > 0) throw BadRequest($"Mã hàng không tồn tại: {string.Join(", ", unknown)}.");
        var inactive = lines.Where(l => !items[l.Sku].IsActive).Select(l => l.Sku).ToList();
        if (inactive.Count > 0) throw BadRequest($"Mặt hàng đã ngưng áp dụng: {string.Join(", ", inactive)}.");

        var receipt = new StockReceipt
        {
            SupplierName = supplier,
            DeliveryNote = deliveryNote,
            IsolationArea = isolationArea,
            Notes = notes,
            CreatedById = actorId,
            CreatedAt = Now(),
            Lines = lines,
        };
        db.Add(receipt);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return (await ToDtosAsync([receipt], ct))[0];
    }

    public async Task<StockReceiptDto> ApproveAsync(long receiptId, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var receipt = await LockPendingAsync(receiptId, actorId, ct);

        // Khóa SKU tăng dần như BM02/BM03 rồi mới cộng tồn.
        var lines = receipt.Lines.OrderBy(l => l.Sku, StringComparer.Ordinal).ToList();
        await stock.LockItemsAsync(lines.Select(l => l.Sku), ct);
        foreach (var line in lines)
            await db.Set<Item>().Where(i => i.Sku == line.Sku).ExecuteUpdateAsync(u => u
                .SetProperty(i => i.OnHand, i => i.OnHand + line.AcceptedQuantity)
                .SetProperty(i => i.Damaged, i => i.Damaged + line.DamagedQuantity), ct);

        receipt.Approve(actorId, Now());
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return (await ToDtosAsync([receipt], ct))[0];
    }

    public async Task<StockReceiptDto> RejectAsync(long receiptId, RejectStockReceiptRequest body, long actorId, CancellationToken ct)
    {
        var reason = body.Reason?.Trim() ?? "";
        if (reason.Length is 0 or > 250) throw BadRequest("Lý do từ chối không được trống và tối đa 250 ký tự.");

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var receipt = await LockPendingAsync(receiptId, actorId, ct);
        receipt.Reject(actorId, reason, Now());
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return (await ToDtosAsync([receipt], ct))[0];
    }

    async Task<StockReceipt> LockPendingAsync(long receiptId, long actorId, CancellationToken ct)
    {
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stock_receipts WHERE id = {receiptId} FOR UPDATE", ct);
        var receipt = await db.Set<StockReceipt>().Include(r => r.Lines).FirstOrDefaultAsync(r => r.Id == receiptId, ct)
            ?? throw new ApiException(404, "Không tìm thấy phiếu nhập.");
        // RBTV1: cấm tự duyệt phiếu mình lập, kiểm tra trước trạng thái như BM02/BM03.
        if (receipt.CreatedById == actorId) throw new ApiException(403, "Không được tự xử lý phiếu mình lập.");
        if (receipt.Status != StockReceiptStatus.Pending)
            throw new ApiException(409, "Phiếu nhập không ở trạng thái chờ duyệt.", ErrorCodes.InvalidState);
        return receipt;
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
                AcceptedQuantity = line.AcceptedQuantity,
                DamagedQuantity = line.DamagedQuantity,
                ReceivedQuantity = line.AcceptedQuantity + line.DamagedQuantity,
            };
            if (!mapped.IsBalanced())
                throw BadRequest($"Dòng {sku}: số chứng từ phải > 0, số đạt và số lỗi không âm, tổng thực nhận không vượt số chứng từ.");
            result.Add(mapped);
        }
        return result.OrderBy(l => l.Sku, StringComparer.Ordinal).ToList();
    }

    async Task<List<StockReceiptDto>> ToDtosAsync(List<StockReceipt> receipts, CancellationToken ct)
    {
        var skus = receipts.SelectMany(r => r.Lines).Select(l => l.Sku).Distinct().ToArray();
        var items = await db.Set<Item>().AsNoTracking().Where(i => skus.Contains(i.Sku)).ToDictionaryAsync(i => i.Sku, ct);
        return receipts.Select(r => new StockReceiptDto(
            r.Id, $"PN-{r.Id:D4}", r.Status, r.SupplierName, r.DeliveryNote, r.IsolationArea, r.Notes,
            r.CreatedById, r.CreatedAt, r.ReviewedById, r.ReviewedAt, r.RejectionReason,
            r.Lines.OrderBy(l => l.Sku, StringComparer.Ordinal).Select(l => new StockReceiptLineDto(
                l.Sku, items[l.Sku].Name, items[l.Sku].Unit, l.DocumentQuantity, l.ReceivedQuantity,
                l.AcceptedQuantity, l.DamagedQuantity, l.DocumentQuantity - l.ReceivedQuantity)).ToList()
        )).ToList();
    }

    // timestamptz lưu tới micro giây, làm tròn để khớp dữ liệu đọc lại.
    static DateTimeOffset Now()
    {
        var now = DateTimeOffset.UtcNow;
        return now.AddTicks(-(now.Ticks % 10));
    }

    static ApiException BadRequest(string title) => new(400, title);
}
