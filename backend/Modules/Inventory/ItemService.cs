using System.Data;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.StockIssues;
using WarehouseManagement.Modules.StockReceipts;
using WarehouseManagement.Modules.StockRequests;

namespace WarehouseManagement.Modules.Inventory;

public sealed partial class ItemService(WarehouseDbContext db, StockService stock)
{
    public Task<List<CategoryDto>> ListCategoriesAsync(CancellationToken ct) =>
        db.Set<Category>().OrderBy(c => c.Name).Select(c => new CategoryDto(c.Id, c.Name, c.Description)).ToListAsync(ct);

    public async Task<CategoryDto> CreateCategoryAsync(SaveCategoryRequest body, CancellationToken ct)
    {
        var category = new Category();
        ApplyCategory(category, body);
        db.Add(category);
        await db.SaveChangesAsync(ct);
        return new CategoryDto(category.Id, category.Name, category.Description);
    }

    public async Task<CategoryDto> UpdateCategoryAsync(long id, SaveCategoryRequest body, CancellationToken ct)
    {
        var category = await db.Set<Category>().FindAsync([id], ct) ?? throw new ApiException(404, "Không tìm thấy nhóm mặt hàng.");
        ApplyCategory(category, body);
        await db.SaveChangesAsync(ct);
        return new CategoryDto(category.Id, category.Name, category.Description);
    }

    static void ApplyCategory(Category category, SaveCategoryRequest body)
    {
        var name = body.Name?.Trim() ?? "";
        var description = string.IsNullOrWhiteSpace(body.Description) ? null : body.Description.Trim();
        if (name.Length is 0 or > 120) throw BadRequest("Tên nhóm không được trống và tối đa 120 ký tự.");
        if (description?.Length > 250) throw BadRequest("Mô tả nhóm tối đa 250 ký tự.");
        (category.Name, category.Description) = (name, description);
    }

    public async Task<StockDto> CreateAsync(CreateItemRequest body, long actorId, CancellationToken ct)
    {
        var reason = ReadReason(body.Reason);
        var sku = body.Sku?.Trim().ToUpperInvariant() ?? "";
        if (!SkuPattern().IsMatch(sku))
            throw BadRequest("Mã SKU gồm 1–32 ký tự chữ in hoa, số hoặc dấu gạch ngang, bắt đầu bằng chữ hoặc số.");
        var item = new Item { Sku = sku };
        await ApplyAsync(item, body.Name, body.CategoryId, body.Unit, body.Specification, body.MinimumStock, ct);
        if (await db.Set<Item>().AnyAsync(i => i.Sku == sku, ct))
            throw SkuExists(sku);

        db.Add(item);
        Audit("CREATE", actorId, reason, null, item);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            throw SkuExists(sku);
        }
        return await ReadAsync(sku, ct);
    }

    public async Task<StockDto> UpdateAsync(string sku, UpdateItemRequest body, long actorId, CancellationToken ct)
    {
        var reason = ReadReason(body.Reason);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var before = await LockAsync(sku, ct);
        var item = await db.Set<Item>().SingleAsync(i => i.Sku == sku, ct);
        await ApplyAsync(item, body.Name, body.CategoryId, body.Unit, body.Specification, body.MinimumStock, ct);
        Audit("UPDATE", actorId, reason, before, item);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await ReadAsync(sku, ct);
    }

    public async Task<StockDto?> DeleteAsync(string sku, long actorId, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        var before = await LockAsync(sku, ct);
        var used = await db.Set<StockRequestLine>().AnyAsync(l => l.Sku == sku, ct)
            || await db.Set<StockIssueLine>().AnyAsync(l => l.Sku == sku, ct)
            || await db.Set<StockReceiptLine>().AnyAsync(l => l.Sku == sku, ct);

        if (!used && before is { OnHand: 0, Reserved: 0, Damaged: 0 })
        {
            await db.Set<Item>().Where(i => i.Sku == sku).ExecuteDeleteAsync(ct);
            Audit("DELETE", actorId, null, before, null);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return null;
        }
        await SetActiveAsync(before, false, actorId, null, ct);
        await tx.CommitAsync(ct);
        return await ReadAsync(sku, ct);
    }

    public Task<StockDto> DeactivateAsync(string sku, ItemReasonRequest body, long actorId, CancellationToken ct) =>
        SetActiveAsync(sku, false, body, actorId, ct);

    public Task<StockDto> ReactivateAsync(string sku, ItemReasonRequest body, long actorId, CancellationToken ct) =>
        SetActiveAsync(sku, true, body, actorId, ct);

    async Task<StockDto> SetActiveAsync(string sku, bool active, ItemReasonRequest body, long actorId, CancellationToken ct)
    {
        var reason = ReadReason(body.Reason);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await SetActiveAsync(await LockAsync(sku, ct), active, actorId, reason, ct);
        await tx.CommitAsync(ct);
        return await ReadAsync(sku, ct);
    }

    async Task SetActiveAsync(Item before, bool active, long actorId, string? reason, CancellationToken ct)
    {
        if (before.IsActive == active) return;
        var item = await db.Set<Item>().SingleAsync(i => i.Sku == before.Sku, ct);
        item.IsActive = active;
        Audit(active ? "REACTIVATE" : "DEACTIVATE", actorId, reason, before, item);
        await db.SaveChangesAsync(ct);
    }

    async Task<Item> LockAsync(string sku, CancellationToken ct) =>
        (await stock.LockItemsAsync([sku], ct)).GetValueOrDefault(sku) ?? throw NotFound();

    void Audit(string action, long actorId, string? reason, Item? before, Item? after) => db.Add(new AuditEvent
    {
        EntityType = "ITEM",
        EntityKey = (after ?? before)!.Sku,
        Action = action,
        ActorId = actorId,
        OccurredAt = DateTimeOffset.UtcNow,
        OldStatus = StatusOf(before),
        NewStatus = StatusOf(after),
        Reason = reason,
        BeforeData = Snapshot(before),
        AfterData = Snapshot(after),
    });

    static string? StatusOf(Item? item) => item is null ? null : item.IsActive ? "ACTIVE" : "INACTIVE";

    static JsonDocument? Snapshot(Item? item) => item is null ? null : JsonSerializer.SerializeToDocument(
        new { item.Name, item.CategoryId, item.Unit, item.Specification, item.MinimumStock, item.IsActive }, JsonSerializerOptions.Web);

    static string ReadReason(string? value)
    {
        var reason = value?.Trim() ?? "";
        return reason.Length is 0 or > 250 ? throw BadRequest("Lý do không được trống và tối đa 250 ký tự.") : reason;
    }

    async Task ApplyAsync(Item item, string? name, long categoryId, string? unit, string? specification, int minimumStock, CancellationToken ct)
    {
        name = name?.Trim() ?? "";
        unit = unit?.Trim() ?? "";
        specification = string.IsNullOrWhiteSpace(specification) ? null : specification.Trim();
        if (name.Length is 0 or > 120) throw BadRequest("Tên mặt hàng không được trống và tối đa 120 ký tự.");
        if (unit.Length is 0 or > 20) throw BadRequest("Đơn vị tính không được trống và tối đa 20 ký tự.");
        if (specification?.Length > 250) throw BadRequest("Quy cách tối đa 250 ký tự.");
        if (minimumStock < 0) throw BadRequest("Ngưỡng cảnh báo không được âm.");
        if (!await db.Set<Category>().AnyAsync(c => c.Id == categoryId, ct)) throw BadRequest("Nhóm mặt hàng không tồn tại.");

        item.Name = name;
        item.Unit = unit;
        item.Specification = specification;
        item.MinimumStock = minimumStock;
        item.CategoryId = categoryId;
    }

    async Task<StockDto> ReadAsync(string sku, CancellationToken ct) =>
        (await stock.ReadStockAsync(db.Set<Item>().AsNoTracking().Where(i => i.Sku == sku), ct)).Single();

    [GeneratedRegex("^[A-Z0-9][A-Z0-9-]{0,31}$")]
    private static partial Regex SkuPattern();

    static ApiException BadRequest(string title) => new(400, title);
    static ApiException NotFound() => new(404, "Không tìm thấy mặt hàng.");
    static ApiException SkuExists(string sku) => new(409, $"Mã SKU {sku} đã tồn tại.", ErrorCodes.SkuAlreadyExists);
}
