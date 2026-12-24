using System.Text.Json.Serialization;
using WarehouseManagement.Common;
using WarehouseManagement.Modules.StockIssues;

namespace WarehouseManagement.Modules.StockReceipts;

public record CreateStockReceiptLineDto(
    string? Sku, int DocumentQuantity, int ReceivedQuantity, int AcceptedQuantity, int DamagedQuantity);

public record CreateStockReceiptRequest(
    long? SupplierId,
    string? DeliveredBy,
    DateOnly? DeliveredOn,
    string? DeliveryNote,
    string? DiscrepancyReason,
    string? IsolationArea,
    string? Notes,
    List<CreateStockReceiptLineDto?>? Lines,
    Guid? ClientRequestId);

public record RejectStockReceiptRequest(string? Reason);

public record ReconcileStockReceiptRequest(
    string? ContactName,
    [property: JsonConverter(typeof(OffsetTimeConverter))] DateTimeOffset? OccurredAt,
    string? Outcome,
    string? ActionTaken);

public record SaveSupplierRequest(string? Name, string? ContactName, string? Phone, string? Address, bool? IsActive);

public record SupplierDto(long Id, string Code, string Name, string ContactName, string? Phone, string? Address, bool IsActive);

public record StockReceiptLineDto(
    string Sku,
    string Name,
    string Unit,
    int DocumentQuantity,
    int ReceivedQuantity,
    int AcceptedQuantity,
    int DamagedQuantity,
    int ShortQuantity,
    int ExcessQuantity);

public record StockReceiptReconciliationDto(
    long Id, string ContactName, DateTimeOffset OccurredAt, string Outcome, string ActionTaken,
    long RecordedById, DateTimeOffset RecordedAt);

public record StockReceiptDto(
    long Id,
    string Code,
    string Status,
    long Version,
    long? SupplierId,
    string SupplierName,
    string? DeliveredBy,
    DateOnly? DeliveredOn,
    string DeliveryNote,
    string? DiscrepancyReason,
    string? IsolationArea,
    string? Notes,
    long CreatedById,
    DateTimeOffset CreatedAt,
    long? ReviewedById,
    DateTimeOffset? ReviewedAt,
    string? RejectionReason,
    List<StockReceiptLineDto> Lines,
    List<StockReceiptReconciliationDto> Reconciliations) : IVersioned;
