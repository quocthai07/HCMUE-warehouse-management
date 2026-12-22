namespace WarehouseManagement.Modules.Inventory;

public record StockDto(string Sku, string Name, string Category, string Unit, int OnHand,
    int Reserved, int Available, int MinimumStock, bool IsLowStock,
    long CategoryId, string? Specification, int Damaged, bool IsActive);

public record CategoryDto(long Id, string Name, string? Description);

public record SaveCategoryRequest(string? Name, string? Description);

public record CreateItemRequest(string? Sku, string? Name, long CategoryId, string? Unit, string? Specification, int MinimumStock,
    string? Reason);

public record UpdateItemRequest(string? Name, long CategoryId, string? Unit, string? Specification, int MinimumStock, string? Reason);

public record ItemReasonRequest(string? Reason);

public record StockShortage(string Sku, int Requested, int Available);
