namespace WarehouseManagement.Modules.StockRequests;

public record CreateStockRequestLineDto(string? Sku, int Quantity);

public record CreateStockRequestRequest(
    string? Department,
    string? Receiver,
    string? Purpose,
    DateOnly NeededOn,
    List<CreateStockRequestLineDto?>? Lines);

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
    List<StockRequestLineDto> Lines);

/// <summary>Dòng thiếu tồn theo SKU, trả trong trường <c>items</c> của Problem Details.</summary>
public record RequestLineProblem(string Sku, int Requested, int Available);