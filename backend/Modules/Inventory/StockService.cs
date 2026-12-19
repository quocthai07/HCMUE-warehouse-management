using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.StockRequests;

namespace WarehouseManagement.Modules.Inventory;

public sealed class StockService(WarehouseDbContext db)
{
    public Task<List<StockDto>> ReadStockAsync(CancellationToken ct) => ReadStockAsync(db.Set<Item>(), ct);

    public Task<List<StockDto>> ReadStockAsync(IQueryable<Item> items, CancellationToken ct) =>
        items.OrderBy(i => i.Sku)
            .Select(i => new StockDto(i.Sku, i.Name, i.Category.Name, i.Unit, i.OnHand, i.Reserved,
                i.OnHand - i.Reserved, i.MinimumStock, i.OnHand <= i.MinimumStock,
                i.CategoryId, i.Specification, i.Damaged, i.IsActive))
            .ToListAsync(ct);

    public async Task<List<StockDto>> SearchAsync(string? query, long? categoryId, string? status, bool? isActive,
        bool requester, CancellationToken ct)
    {
        if (status is not (null or "low" or "normal"))
            throw new ApiException(400, "Tình trạng tồn chỉ nhận low hoặc normal.");
        if (requester && status is not null)
            throw new ApiException(403, "Chỉ thủ kho và quản lý xem cảnh báo tồn thấp.");

        var items = db.Set<Item>().AsQueryable();
        if (!string.IsNullOrWhiteSpace(query))
        {
            var q = query.Trim().ToLower();
            items = items.Where(i => i.Sku.ToLower().Contains(q) || i.Name.ToLower().Contains(q));
        }
        if (categoryId is not null) items = items.Where(i => i.CategoryId == categoryId);
        if (status == "low") items = items.Where(i => i.OnHand <= i.MinimumStock);
        if (status == "normal") items = items.Where(i => i.OnHand > i.MinimumStock);
        if (requester) items = items.Where(i => i.IsActive);
        if (isActive is not null) items = items.Where(i => i.IsActive == isActive);

        var stock = await ReadStockAsync(items, ct);
        return requester ? stock.Select(s => s with { IsLowStock = false }).ToList() : stock;
    }

    public Task<Dictionary<string, Item>> LockItemsAsync(IEnumerable<string> skus, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
            throw new InvalidOperationException("Cần mở giao dịch trước khi khóa mặt hàng.");
        var keys = skus.Distinct().ToArray();
        return db.Set<Item>().FromSql($"SELECT * FROM items WHERE sku = ANY({keys}) ORDER BY sku FOR UPDATE")
            .AsNoTracking().ToDictionaryAsync(i => i.Sku, ct);
    }

    public async Task ReserveAsync(IReadOnlyDictionary<string, int> quantities, CancellationToken ct)
    {
        await CheckStockAsync(quantities, useReservation: false, ct);
        foreach (var (sku, quantity) in quantities)
            await db.Set<Item>().Where(i => i.Sku == sku)
                .ExecuteUpdateAsync(update => update.SetProperty(i => i.Reserved, i => i.Reserved + quantity), ct);
    }

    public Task CheckReservedAsync(IReadOnlyDictionary<string, int> quantities, CancellationToken ct) =>
        CheckStockAsync(quantities, useReservation: true, ct);

    public async Task IssueReservedAsync(IReadOnlyDictionary<string, int> quantities, CancellationToken ct)
    {
        await CheckReservedAsync(quantities, ct);
        foreach (var (sku, quantity) in quantities)
            await db.Set<Item>().Where(i => i.Sku == sku).ExecuteUpdateAsync(update => update
                .SetProperty(i => i.OnHand, i => i.OnHand - quantity)
                .SetProperty(i => i.Reserved, i => i.Reserved - quantity), ct);
    }

    async Task CheckStockAsync(IReadOnlyDictionary<string, int> quantities, bool useReservation, CancellationToken ct)
    {
        if (quantities.Count == 0 || quantities.Any(q => string.IsNullOrWhiteSpace(q.Key) || q.Value <= 0))
            throw new ApiException(400, "Phiếu cần có SKU hợp lệ và số lượng dương ở từng dòng.");

        var items = await LockItemsAsync(quantities.Keys, ct);
        var missing = quantities.Keys.Except(items.Keys).ToArray();
        if (missing.Length > 0)
            throw new ApiException(400, "Không tìm thấy mặt hàng.", items: missing.Select(sku => new { sku }));

        var shortages = new List<StockShortage>();
        foreach (var (sku, requested) in quantities)
        {
            var item = items[sku];
            var available = useReservation ? Math.Min(item.OnHand, item.Reserved) : item.Available();
            if (requested > available)
                shortages.Add(new StockShortage(sku, requested, available));
        }
        if (shortages.Count > 0)
            throw new ApiException(409, useReservation ? "Không đủ hàng đã giữ cho phiếu xuất." : "Không đủ tồn khả dụng",
                ErrorCodes.InsufficientStock, shortages);

        var skus = items.Keys.ToArray();
        var held = await (from r in db.Set<StockRequest>()
                          from line in r.Lines
                          where r.Status == StockRequestStatus.Approved && skus.Contains(line.Sku)
                          group line by line.Sku into lines
                          select new { Sku = lines.Key, Total = lines.Sum(l => (long)l.Quantity) })
            .ToDictionaryAsync(x => x.Sku, x => x.Total, ct);
        if (items.Values.Any(i => i.Reserved != held.GetValueOrDefault(i.Sku)))
            throw new ApiException(409, "Số giữ chỗ không khớp tổng các đề xuất đã duyệt.", ErrorCodes.InvalidState);
    }
}
