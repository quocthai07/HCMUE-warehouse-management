namespace WarehouseManagement.Modules.StockReceipts;

public record CreateStockReceiptLineDto(string? Sku, int DocumentQuantity, int AcceptedQuantity, int DamagedQuantity);

public record CreateStockReceiptRequest(
    string? SupplierName,
    string? DeliveryNote,
    string? IsolationArea,
    string? Notes,
    List<CreateStockReceiptLineDto?>? Lines);

public record RejectStockReceiptRequest(string? Reason);

public record StockReceiptLineDto(
    string Sku,
    string Name,
    string Unit,
    int DocumentQuantity,
    int ReceivedQuantity,
    int AcceptedQuantity,
    int DamagedQuantity,
    int ShortQuantity);

public record StockReceiptDto(
    long Id,
    string Code,
    string Status,
    string SupplierName,
    string DeliveryNote,
    string? IsolationArea,
    string? Notes,
    long CreatedById,
    DateTimeOffset CreatedAt,
    long? ReviewedById,
    DateTimeOffset? ReviewedAt,
    string? RejectionReason,
    List<StockReceiptLineDto> Lines);
