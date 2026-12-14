namespace WarehouseManagement.Modules.StockIssues;

public record PreparedLineDto(string Sku, int PreparedQuantity);

public record CreateStockIssueRequest(bool PreparedInFull, List<PreparedLineDto>? Lines);

public record IssuedLineDto(string Sku, int IssuedQuantity);

public record CompleteStockIssueRequest(
    bool DeliveredInFull,
    bool SignedReceipt,
    string? ConditionNote,
    string? Notes,
    DateTimeOffset? LeftAt,
    List<IssuedLineDto>? Lines);

public record StockIssueLineDto(string Sku, string Name, string Unit, int ApprovedQuantity, int IssuedQuantity);

public record StockIssueDto(
    long Id,
    string Code,
    long RequestId,
    string RequestCode,
    DateTimeOffset? RequestReviewedAt,
    string Department,
    string Receiver,
    string Purpose,
    DateTimeOffset CreatedAt,
    long CreatedById,
    string Status,
    long? ApprovedById,
    DateTimeOffset? ApprovedAt,
    List<StockIssueLineDto> Lines,
    bool SignedReceipt,
    string? ConditionNote,
    string? Notes,
    DateTimeOffset? LeftAt,
    long? HandedOverById,
    DateTimeOffset? CompletedAt,
    string? RejectionReason, long? RejectedById, DateTimeOffset? RejectedAt);

/// <summary>Dòng lỗi theo SKU, trả trong trường <c>items</c> của Problem Details.</summary>
public record LineProblem(string Sku, int Requested, int Available);
