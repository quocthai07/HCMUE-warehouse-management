namespace WarehouseManagement.Modules.Reports;

public record StockReportFiltersDto(
    DateOnly From,
    DateOnly To,
    string Warehouse,
    string? Sku);

public record StockReportLineDto(
    string Sku,
    string Name,
    string Unit,
    long Opening,
    long Received,
    long Issued,
    long Adjustment,
    long Closing,
    long CurrentReserved);

public record StockReportTotalsDto(
    int ItemCount,
    long Opening,
    long Received,
    long Issued,
    long Adjustment,
    long Closing);

public record StockReportDto(
    string DataVersion,
    DateTimeOffset AsOf,
    StockReportFiltersDto Filters,
    List<StockReportLineDto> Lines,
    StockReportTotalsDto Totals);

public record StockReportMovementDto(
    long Id,
    string SourceType,
    long SourceId,
    string SourceCode,
    string Sku,
    string Kind,
    int QuantityDelta,
    int ReservedDelta,
    DateTimeOffset PostedAt,
    long ActorId);

public record ExportStockReportRequest(
    string? Warehouse,
    string? Sku,
    DateOnly? From,
    DateOnly? To,
    string? DataVersion,
    string? Format,
    string? Remarks);

public record ExportedReportFile(
    string ReportNumber,
    string DataVersion,
    string FileName,
    string ContentType,
    byte[] Content);

public record ApprovalQueueItemDto(
    string Type,
    long Id,
    string Code,
    DateTimeOffset SubmittedAt,
    long CreatedById,
    string Status,
    string Summary);
