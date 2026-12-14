using System.Security.Claims;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using static WarehouseManagement.Common.Rules;

namespace WarehouseManagement.Modules.Inventory;

public record ItemInput(string? Sku, string? Name, string? Unit, string? Category, int MinimumStock, string? Specification);
public record CategoryInput(string? Name, string? Description);
public record ItemDto(string Sku, string Name, string Unit, long CategoryId, string Category, string? Specification,
    int OnHand, int Reserved, int Available, int Damaged, int MinimumStock, bool Active, bool LowStock, long StockVersion);

public static class InventoryEndpoints
{
    static IQueryable<ItemDto> Items(WarehouseDbContext db, ClaimsPrincipal user,
        string? sku = null, string? q = null, long? categoryId = null, bool low = false)
    {
        var requester = user.IsInRole("REQUESTER");
        var query = db.Set<Item>().AsNoTracking().Where(i => !requester || i.Active);
        if (sku != null) query = query.Where(i => i.Sku == sku);
        if (categoryId != null) query = query.Where(i => i.CategoryId == categoryId);
        if (low) query = query.Where(i => i.Active && i.OnHand <= i.MinimumStock);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim().ToLowerInvariant();
            query = query.Where(i => i.Name.ToLower().Contains(term) || i.Sku.ToLower().Contains(term));
        }
        return query.OrderBy(i => i.Sku)
            .Select(i => new ItemDto(i.Sku, i.Name, i.Unit, i.CategoryId, i.Category.Name, i.Specification,
                i.OnHand, i.Reserved, i.OnHand - i.Reserved, i.Damaged, i.MinimumStock, i.Active,
                i.OnHand <= i.MinimumStock, i.StockVersion));
    }

    public static void MapInventory(this RouteGroupBuilder api)
    {
        api.MapGet("/items", (WarehouseDbContext db, ClaimsPrincipal user, string? q, long? categoryId, CancellationToken ct) =>
            Items(db, user, q: q, categoryId: categoryId).ToListAsync(ct));
        api.MapGet("/items/{sku}", async (string sku, WarehouseDbContext db, ClaimsPrincipal user, CancellationToken ct) =>
            await Items(db, user, sku).SingleOrDefaultAsync(ct) ?? throw Missing("mặt hàng"));
        api.MapGet("/categories", (WarehouseDbContext db, CancellationToken ct) =>
            db.Set<Category>().AsNoTracking().OrderBy(c => c.Name).ToListAsync(ct));
        api.MapPost("/inventory/check", async (LinesInput input, WarehouseDbContext db, CancellationToken ct) =>
        {
            var wanted = Validate(input.Lines);
            var available = await db.Set<Item>().Where(i => i.Active && wanted.Keys.ToArray().Contains(i.Sku))
                .ToDictionaryAsync(i => i.Sku, i => i.OnHand - i.Reserved, ct);
            var items = wanted.Select(pair => new { sku = pair.Key, requested = pair.Value,
                available = available.GetValueOrDefault(pair.Key), exists = available.ContainsKey(pair.Key) }).ToList();
            return new { sufficient = items.All(i => i.exists && i.available >= i.requested), items };
        });
        var staff = api.MapGroup("").RequireAuthorization("staff");
        staff.MapGet("/inventory/low-stock", (WarehouseDbContext db, ClaimsPrincipal user, CancellationToken ct) =>
            Items(db, user, low: true).ToListAsync(ct));
        staff.MapPost("/categories", (CategoryInput input, WarehouseDbContext db, CancellationToken ct) => CategorySave(null, input, db, ct));
        staff.MapPut("/categories/{id:long}", (long id, CategoryInput input, WarehouseDbContext db, CancellationToken ct) => CategorySave(id, input, db, ct));
        staff.MapPost("/items", (ItemInput input, WarehouseDbContext db, CancellationToken ct) => Save(null, input, db, ct));
        staff.MapPut("/items/{sku}", (string sku, ItemInput input, WarehouseDbContext db, CancellationToken ct) => Save(sku, input, db, ct));
        staff.MapPatch("/items/{sku}/status", async (string sku, StatusInput input, WarehouseDbContext db, CancellationToken ct) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var item = (await LockItems(db, [sku], ct, false))[sku];
            if (!input.Value() && item.Reserved > 0) throw Conflict("Mặt hàng đang được giữ chỗ.");
            item.Active = input.Value();
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return Results.NoContent();
        });
    }

    public static Dictionary<string, int> Validate(List<QuantityInput>? lines)
    {
        if (lines is not { Count: > 0 and <= 500 }) throw new BusinessError("Phiếu cần từ 1 đến 500 dòng.");
        var wanted = new Dictionary<string, int>();
        foreach (var line in lines)
            if (line == null || line.Quantity <= 0 || !wanted.TryAdd(Text(line.Sku, "SKU", 32), line.Quantity))
                throw new BusinessError("Kiểm tra SKU trùng hoặc số lượng không dương.");
        return wanted;
    }

    static async Task<Category> CategorySave(long? id, CategoryInput input, WarehouseDbContext db, CancellationToken ct)
    {
        var category = id == null ? new Category() :
            await db.Set<Category>().SingleOrDefaultAsync(c => c.Id == id, ct) ?? throw Missing("nhóm hàng");
        category.Name = Text(input.Name, "nhóm hàng");
        category.Description = Optional(input.Description, 250);
        if (id == null) db.Add(category);
        await db.SaveChangesAsync(ct);
        return category;
    }

    static async Task<IResult> Save(string? sku, ItemInput input, WarehouseDbContext db, CancellationToken ct)
    {
        var code = Text(input.Sku ?? sku, "SKU", 32).ToUpperInvariant();
        if (!Regex.IsMatch(code, "^[A-Z0-9][A-Z0-9._-]{1,31}$") || sku != null && sku != code)
            throw new BusinessError("SKU cần 2–32 ký tự chữ, số, dấu chấm, gạch nối hoặc gạch dưới và không thể đổi sau khi tạo.");
        if (input.MinimumStock < 0) throw new BusinessError("Ngưỡng tồn phải không âm.");
        var group = Text(input.Category, "nhóm hàng");
        var item = sku == null ? new Item { Sku = code } :
            await db.Set<Item>().SingleOrDefaultAsync(i => i.Sku == sku, ct) ?? throw Missing("mặt hàng");
        item.Name = Text(input.Name, "tên hàng");
        item.Unit = Text(input.Unit, "đơn vị", 20);
        item.MinimumStock = input.MinimumStock;
        item.Specification = Optional(input.Specification, 250);
        item.Category = await db.Set<Category>().SingleOrDefaultAsync(c => c.Name == group, ct) ?? new Category { Name = group };
        if (sku == null) db.Add(item);
        await db.SaveChangesAsync(ct);
        return sku == null ? Results.Created($"/api/items/{code}", item) : Results.Ok(item);
    }
}
