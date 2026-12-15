namespace WarehouseManagement.Modules.Inventory;

public static class InventoryEndpoints
{
    public static void MapInventoryEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/inventory", (StockService stock, CancellationToken ct) => stock.ReadStockAsync(ct));
        api.MapGet("/categories", (ItemService items, CancellationToken ct) => items.ListCategoriesAsync(ct));

        // UC02 · BM01: chỉ quản lý kho sửa danh mục.
        var items = api.MapGroup("/items").RequireAuthorization(p => p.RequireRole("MANAGER"));
        items.MapPost("", async (CreateItemRequest body, ItemService service, CancellationToken ct) =>
        {
            var item = await service.CreateAsync(body, ct);
            return Results.Created($"/api/items/{item.Sku}", item);
        });
        items.MapPut("/{sku}", async (string sku, UpdateItemRequest body, ItemService service, CancellationToken ct) =>
            Results.Ok(await service.UpdateAsync(sku, body, ct)));
        items.MapDelete("/{sku}", async (string sku, ItemService service, CancellationToken ct) =>
            await service.DeleteAsync(sku, ct) is { } deactivated ? Results.Ok(deactivated) : Results.NoContent());
        items.MapPost("/{sku}/reactivate", async (string sku, ItemService service, CancellationToken ct) =>
            Results.Ok(await service.ReactivateAsync(sku, ct)));
    }
}
