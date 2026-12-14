namespace WarehouseManagement.Modules.Inventory;

public record StockDto(string Sku, string Name, string Category, string Unit, int OnHand,
    int Reserved, int Available, int MinimumStock, bool IsLowStock);

public record StockShortage(string Sku, int Requested, int Available);
