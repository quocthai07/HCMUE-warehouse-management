namespace WarehouseManagement.Modules.Inventory;

public static class InventoryEndpoints
{
    public static void MapInventoryEndpoints(this RouteGroupBuilder api) =>
        api.MapGet("/inventory", (StockService stock, CancellationToken ct) => stock.ReadStockAsync(ct));
}
