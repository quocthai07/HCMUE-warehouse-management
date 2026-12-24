using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.Stocktakes;

public record CreateStocktakeRequest(
    string? Area,
    string? Participants,
    List<string?>? Skus,
    Guid? ClientRequestId);

public record SubmitStocktakeLineDto(
    string? Sku,
    int? CountedQuantity,
    int? ProposedQuantity,
    string? Reason,
    bool? AllLocationsCounted = null);

public record SubmitStocktakeRequest(
    string? ProposedAction,
    List<SubmitStocktakeLineDto?>? Lines);

public record ReviewStocktakeRequest(string? Reason);

public record StocktakeStaleItem(
    string Sku,
    long SnapshotStockVersion,
    long CurrentStockVersion,
    int CurrentOnHand);

public record BelowReservedItem(
    string Sku,
    int ProposedQuantity,
    int Reserved);

public record StocktakeLineDto(
    string Sku,
    string Name,
    string Unit,
    int BookQuantity,
    long StockVersion,
    int? CountedQuantity,
    int? Difference,
    int? ProposedQuantity,
    string? Reason,
    bool? AllLocationsCounted);

public record StocktakeDto(
    long Id,
    string Code,
    string Status,
    long Version,
    int RoundNumber,
    string Area,
    string Participants,
    DateTimeOffset CountedAt,
    string? ProposedAction,
    long CreatedById,
    DateTimeOffset CreatedAt,
    long? ReviewedById,
    DateTimeOffset? ReviewedAt,
    string? RejectionReason,
    long? AppliedById,
    DateTimeOffset? AppliedAt,
    List<StocktakeLineDto> Lines) : IVersioned;
