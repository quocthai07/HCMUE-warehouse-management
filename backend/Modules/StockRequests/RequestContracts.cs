using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.StockRequests;

public record CreateStockRequestLineDto(string? Sku, int Quantity);

public record CreateStockRequestRequest(
    string? Department,
    string? Receiver,
    string? Purpose,
    DateOnly NeededOn,
    List<CreateStockRequestLineDto?>? Lines,
    Guid? ClientRequestId,
    long? RequesterId = null);

public record ResubmitStockRequestRequest(
    string? Department,
    string? Receiver,
    string? Purpose,
    DateOnly NeededOn,
    List<CreateStockRequestLineDto?>? Lines,
    long? RequesterId = null);

public record RejectStockRequestRequest(string? Reason);

public record StockRequestLineDto(
    string Sku,
    string Name,
    string Unit,
    int Quantity,
    int AvailableAtCreation);

public record StockRequestDto(
    long Id,
    string Code,
    string Status,
    long Version,
    long RequesterId,
    long CreatedById,
    DateTimeOffset CreatedAt,
    string Department,
    string Receiver,
    string Purpose,
    DateOnly NeededOn,
    long? ReviewedById,
    DateTimeOffset? ReviewedAt,
    string? RejectionReason,
    long? IssueId,
    List<StockRequestLineDto> Lines,
    string? IssueStatus = null,
    DateTimeOffset? IssueCreatedAt = null,
    DateTimeOffset? IssueApprovedAt = null,
    DateTimeOffset? IssueCompletedAt = null) : IVersioned;