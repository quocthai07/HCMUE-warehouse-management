using System.Data;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockIssues;
using WarehouseManagement.Modules.StockReceipts;
using WarehouseManagement.Modules.StockRequests;
using WarehouseManagement.Modules.Stocktakes;

namespace WarehouseManagement.Modules.Reports;

/// <summary>UC11 · BM06: Báo cáo nhập–xuất–tồn từ sổ biến động, truy nguồn chứng từ, xuất CSV/XLSX và hàng chờ xét duyệt.</summary>
public class ReportService(WarehouseDbContext db)
{
    public const string DefaultWarehouse = "HCMUE";
    static readonly string[] SubmitActions = ["CREATE", "SUBMIT", "RESUBMIT"];

    public async Task<StockReportDto> GetStockReportAsync(
        DateOnly? from, DateOnly? to, string? warehouse, string? sku, CancellationToken ct)
    {
        var filters = ValidateFilters(from, to, warehouse, sku);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var (report, _) = await ReadReportSnapshotAsync(filters, ct);
        return report;
    }

    public async Task<List<StockReportMovementDto>> GetMovementsAsync(
        DateOnly? from, DateOnly? to, string? warehouse, string? sku, string? movementSku, string? dataVersion, CancellationToken ct)
    {
        var filters = ValidateFilters(from, to, warehouse, sku);
        var drillSku = string.IsNullOrWhiteSpace(movementSku) ? filters.Sku : movementSku.Trim().ToUpperInvariant();

        // 2.1: Dùng chung một ảnh chụp RepeatableRead để kiểm tra dataVersion và đọc danh sách biến động nhất quán.
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var (report, periodMovements) = await ReadReportSnapshotAsync(filters, ct);

        if (!string.IsNullOrWhiteSpace(dataVersion) &&
            !string.Equals(report.DataVersion, dataVersion.Trim(), StringComparison.Ordinal))
        {
            throw Conflict(ErrorCodes.ReportChanged, "Dữ liệu báo cáo đã thay đổi. Vui lòng tải lại trước khi đối chiếu.");
        }

        // 2.8: Kiểm tra phiên bản theo phạm vi báo cáo gốc (`filters.Sku`), sau đó lọc chi tiết theo `movementSku`.
        return FilterPeriodMovements(periodMovements, drillSku);
    }

    public async Task<ExportedReportFile> ExportStockReportAsync(
        ExportStockReportRequest body, long actorId, CancellationToken ct)
    {
        var format = ValidateExportFormat(body.Format);
        var requestedVersion = body.DataVersion?.Trim();
        if (string.IsNullOrEmpty(requestedVersion))
            throw BadRequest("Cần gửi dataVersion của bản báo cáo đang xem trước khi phát hành.");

        var remarks = string.IsNullOrWhiteSpace(body.Remarks) ? null : body.Remarks.Trim();
        if (remarks is { Length: > 500 })
            throw BadRequest("Nhận xét báo cáo tối đa 500 ký tự.");

        var filters = ValidateFilters(body.From, body.To, body.Warehouse, body.Sku);

        // 2.2: Gói toàn bộ đọc ảnh chụp + ghi AuditEvent + tạo file trong 1 giao dịch RepeatableRead;
        // nếu tạo CSV/XLSX thất bại thì rollback bản ghi audit phát hành.
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var (report, _) = await ReadReportSnapshotAsync(filters, ct);
        if (!string.Equals(report.DataVersion, requestedVersion, StringComparison.Ordinal))
            throw Conflict(ErrorCodes.ReportChanged, "Dữ liệu báo cáo đã thay đổi sau khi xem. Vui lòng tải lại và đối soát trước khi xuất.");

        var actorName = await db.Set<User>().AsNoTracking()
            .Where(u => u.Id == actorId)
            .Select(u => u.FullName)
            .FirstOrDefaultAsync(ct) ?? $"User #{actorId}";

        var audit = AuditEvent.For(
            "STOCK_REPORT",
            report.DataVersion,
            "EXPORT",
            actorId,
            null,
            format.ToUpperInvariant(),
            remarks is { Length: > 250 } ? remarks[..250] : remarks,
            after: new
            {
                report.DataVersion,
                report.Filters,
                format,
                report.Totals.ItemCount,
                remarks,
            });
        db.Add(audit);
        await db.SaveChangesAsync(ct);

        var reportNumber = $"BC-{audit.Id:D4}";
        var bytes = format == "xlsx"
            ? StockReportExporter.BuildXlsx(report, reportNumber, actorName, remarks)
            : StockReportExporter.BuildCsv(report, reportNumber, actorName, remarks);

        await tx.CommitAsync(ct);

        var contentType = format == "xlsx"
            ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            : "text/csv; charset=utf-8";

        return new ExportedReportFile(
            reportNumber,
            report.DataVersion,
            $"BM06-{reportNumber}.{format}",
            contentType,
            bytes);
    }

    sealed class ApprovalQueueRow
    {
        public string Type { get; init; } = "";
        public long Id { get; init; }
        public DateTimeOffset SubmittedAt { get; init; }
        public long CreatedById { get; init; }
        public string Status { get; init; } = "";
        public string Summary { get; init; } = "";
    }

    /// <summary>Hàng chờ xét duyệt tập trung của Quản lý kho (BM02–BM05), phân trang trực tiếp trên CSDL theo thời điểm trình duyệt.</summary>
    public async Task<object> ListApprovalsAsync(
        string? type, string? status, DateOnly? from, DateOnly? to, Paging paging, CancellationToken ct)
    {
        var normalizedType = string.IsNullOrWhiteSpace(type) ? null : type.Trim().ToUpperInvariant();
        if (normalizedType is not (null or "STOCK_REQUEST" or "STOCK_ISSUE" or "STOCK_RECEIPT" or "STOCKTAKE"))
            throw BadRequest("Loại chứng từ chỉ nhận STOCK_REQUEST, STOCK_ISSUE, STOCK_RECEIPT hoặc STOCKTAKE.");

        var normalizedStatus = string.IsNullOrWhiteSpace(status) ? "PENDING" : status.Trim().ToUpperInvariant();

        // 2.5: Kiểm tra tham số phân trang trước khi truy vấn CSDL.
        var paged = paging.Page is not null || paging.PageSize is not null;
        var page = paging.Page ?? 1;
        var pageSize = paging.PageSize ?? 20;
        if (paged)
        {
            if (page < 1) throw BadRequest("Trang phải bắt đầu từ 1.");
            if (pageSize is < 1 or > 100) throw BadRequest("Kích thước trang từ 1 đến 100.");
        }

        // 2.3: Kiểm tra miền ngày DateOnly trước khi chuyển múi giờ / AddDays(1).
        DateTimeOffset? startUtc = null;
        DateTimeOffset? endExclusiveUtc = null;
        if (from is { } f)
        {
            ValidateDateBounds(f);
            startUtc = VietnamDayStartUtc(f);
        }
        if (to is { } t)
        {
            ValidateDateBounds(t);
            endExclusiveUtc = VietnamDayStartUtc(t.AddDays(1));
        }
        if (from is { } f2 && to is { } t2 && f2 > t2)
            throw BadRequest("Ngày bắt đầu không được lớn hơn ngày kết thúc.");

        // 2.6: SubmittedAt lấy từ sự kiện trình duyệt mới nhất (SUBMIT / RESUBMIT / CREATE) trong audit_events, fallback về CreatedAt.
        var auditEvents = db.Set<AuditEvent>().AsNoTracking();
        IQueryable<ApprovalQueueRow>? combined = null;

        void Union(IQueryable<ApprovalQueueRow> part) =>
            combined = combined is null ? part : combined.Concat(part);

        if (normalizedType is null or "STOCK_REQUEST")
        {
            Union(db.Set<StockRequest>().AsNoTracking()
                .Where(r => r.Status == normalizedStatus)
                .Select(r => new ApprovalQueueRow
                {
                    Type = "STOCK_REQUEST",
                    Id = r.Id,
                    SubmittedAt = auditEvents
                        .Where(e => e.EntityType == "STOCK_REQUEST" && e.EntityKey == r.Id.ToString() && SubmitActions.Contains(e.Action))
                        .Max(e => (DateTimeOffset?)e.OccurredAt) ?? r.CreatedAt,
                    CreatedById = r.CreatedById,
                    Status = r.Status,
                    Summary = r.Purpose,
                }));
        }

        if (normalizedType is null or "STOCK_ISSUE")
        {
            Union(db.Set<StockIssue>().AsNoTracking()
                .Where(i => i.Status == normalizedStatus)
                .Select(i => new ApprovalQueueRow
                {
                    Type = "STOCK_ISSUE",
                    Id = i.Id,
                    SubmittedAt = auditEvents
                        .Where(e => e.EntityType == "STOCK_ISSUE" && e.EntityKey == i.Id.ToString() && SubmitActions.Contains(e.Action))
                        .Max(e => (DateTimeOffset?)e.OccurredAt) ?? i.CreatedAt,
                    CreatedById = i.CreatedById,
                    Status = i.Status,
                    Summary = i.Request.Purpose,
                }));
        }

        if (normalizedType is null or "STOCK_RECEIPT")
        {
            Union(db.Set<StockReceipt>().AsNoTracking()
                .Where(r => r.Status == normalizedStatus)
                .Select(r => new ApprovalQueueRow
                {
                    Type = "STOCK_RECEIPT",
                    Id = r.Id,
                    SubmittedAt = auditEvents
                        .Where(e => e.EntityType == "STOCK_RECEIPT" && e.EntityKey == r.Id.ToString() && SubmitActions.Contains(e.Action))
                        .Max(e => (DateTimeOffset?)e.OccurredAt) ?? r.CreatedAt,
                    CreatedById = r.CreatedById,
                    Status = r.Status,
                    Summary = r.SupplierName,
                }));
        }

        if (normalizedType is null or "STOCKTAKE")
        {
            Union(db.Set<Stocktake>().AsNoTracking()
                .Where(s => s.Status == normalizedStatus)
                .Select(s => new ApprovalQueueRow
                {
                    Type = "STOCKTAKE",
                    Id = s.Id,
                    SubmittedAt = auditEvents
                        .Where(e => e.EntityType == "STOCKTAKE" && e.EntityKey == s.Id.ToString() && SubmitActions.Contains(e.Action))
                        .Max(e => (DateTimeOffset?)e.OccurredAt) ?? s.CreatedAt,
                    CreatedById = s.CreatedById,
                    Status = s.Status,
                    Summary = s.Area,
                }));
        }

        var query = combined!;
        if (startUtc is { } sUtc) query = query.Where(x => x.SubmittedAt >= sUtc);
        if (endExclusiveUtc is { } eUtc) query = query.Where(x => x.SubmittedAt < eUtc);

        var ordered = query
            .OrderByDescending(i => i.SubmittedAt)
            .ThenByDescending(i => i.Id)
            .ThenBy(i => i.Type);

        static ApprovalQueueItemDto MapRow(ApprovalQueueRow row) => new(
            row.Type,
            row.Id,
            FormatSourceCode(row.Type, row.Id),
            row.SubmittedAt,
            row.CreatedById,
            row.Status,
            row.Summary);

        if (!paged)
            return (await ordered.ToListAsync(ct)).Select(MapRow).ToList();

        var total = await ordered.CountAsync(ct);
        var skipLong = (long)(page - 1) * pageSize;
        if (skipLong > int.MaxValue || skipLong >= total)
            return new PageDto<ApprovalQueueItemDto>([], page, pageSize, total);

        var slice = await ordered.Skip((int)skipLong).Take(pageSize).ToListAsync(ct);
        return new PageDto<ApprovalQueueItemDto>(slice.Select(MapRow).ToList(), page, pageSize, total);
    }

    async Task<(StockReportDto Report, List<StockMovement> PeriodMovements)> ReadReportSnapshotAsync(
        StockReportFiltersDto filters, CancellationToken ct)
    {
        var (startUtc, endExclusiveUtc, asOf) = VietnamDateRangeUtc(filters.From, filters.To);

        var openingDateVn = await ReadOpeningDateVietnamAsync(ct);
        EnsureNotBeforeOpening(filters.From, openingDateVn);

        var itemQuery = db.Set<Item>().AsNoTracking();
        if (filters.Sku is not null)
            itemQuery = itemQuery.Where(i => i.Sku == filters.Sku);
        var items = await itemQuery.OrderBy(i => i.Sku).ToListAsync(ct);

        var moveQuery = db.Set<StockMovement>().AsNoTracking()
            .Where(m => m.PostedAt < endExclusiveUtc && m.Kind != StockMovementKind.Reserve && m.Kind != StockMovementKind.Release);
        if (filters.Sku is not null)
            moveQuery = moveQuery.Where(m => m.Sku == filters.Sku);
        var movements = await moveQuery.OrderBy(m => m.PostedAt).ThenBy(m => m.Id).ToListAsync(ct);

        var report = BuildStockReport(filters, startUtc, endExclusiveUtc, asOf, items, movements);
        var periodMovements = movements.Where(m => m.PostedAt >= startUtc && m.PostedAt < endExclusiveUtc).ToList();
        return (report, periodMovements);
    }

    async Task<DateOnly> ReadOpeningDateVietnamAsync(CancellationToken ct)
    {
        // M6 và bootstrap đều ghi đúng một sự kiện mở sổ. Kho rỗng chưa có dòng biến động theo SKU.
        var openings = await db.Set<AuditEvent>()
            .Where(e => e.EntityType == "OPENING" && e.EntityKey == "1" && e.Action == StockMovementKind.Opening)
            .OrderBy(e => e.OccurredAt)
            .Select(e => e.OccurredAt)
            .Take(2)
            .ToListAsync(ct);

        if (openings.Count != 1)
            throw Conflict(ErrorCodes.InvalidState, "Cần có đúng một mốc mở sổ để lập báo cáo tồn kho.");

        return DateVietnam(openings[0]);
    }

    internal static List<StockReportMovementDto> FilterPeriodMovements(
        IEnumerable<StockMovement> periodMovements, string? drillSku)
    {
        var query = string.IsNullOrWhiteSpace(drillSku)
            ? periodMovements
            : periodMovements.Where(m => string.Equals(m.Sku, drillSku, StringComparison.Ordinal));

        return query
            .OrderBy(m => m.PostedAt)
            .ThenBy(m => m.Id)
            .Select(m => new StockReportMovementDto(
                m.Id,
                m.SourceType,
                m.SourceId,
                FormatSourceCode(m.SourceType, m.SourceId),
                m.Sku,
                m.Kind,
                m.QuantityDelta,
                m.ReservedDelta,
                m.PostedAt,
                m.ActorId))
            .ToList();
    }

    internal static void ValidateDateBounds(DateOnly date)
    {
        if (date == DateOnly.MinValue || date == DateOnly.MaxValue)
            throw BadRequest("Ngày báo cáo nằm ngoài phạm vi hỗ trợ.");
    }

    internal static StockReportFiltersDto ValidateFilters(DateOnly? from, DateOnly? to, string? warehouse, string? sku)
    {
        if (from is not { } f || to is not { } t)
            throw BadRequest("Cần chọn đủ ngày bắt đầu (from) và ngày kết thúc (to).");
        ValidateDateBounds(f);
        ValidateDateBounds(t);
        if (f > t)
            throw BadRequest("Ngày bắt đầu không được lớn hơn ngày kết thúc.");

        var wh = string.IsNullOrWhiteSpace(warehouse) ? DefaultWarehouse : warehouse.Trim().ToUpperInvariant();
        if (wh != DefaultWarehouse)
            throw BadRequest("Hiện hệ thống chỉ hỗ trợ kho HCMUE.");

        var normalizedSku = string.IsNullOrWhiteSpace(sku) ? null : sku.Trim().ToUpperInvariant();
        return new StockReportFiltersDto(f, t, wh, normalizedSku);
    }

    internal static void EnsureNotBeforeOpening(DateOnly from, DateOnly openingDateVn)
    {
        if (from < openingDateVn)
            throw BadRequest($"Kỳ báo cáo không được trước ngày mở sổ ({openingDateVn:yyyy-MM-dd}).");
    }

    internal static string ValidateExportFormat(string? rawFormat)
    {
        var format = rawFormat?.Trim().ToLowerInvariant();
        if (format is not ("csv" or "xlsx"))
            throw BadRequest("Định dạng xuất báo cáo chỉ hỗ trợ csv hoặc xlsx.");
        return format;
    }

    internal static (DateTimeOffset StartUtc, DateTimeOffset EndExclusiveUtc, DateTimeOffset AsOf) VietnamDateRangeUtc(DateOnly from, DateOnly to)
    {
        var startUtc = VietnamDayStartUtc(from);
        var endExclusiveUtc = VietnamDayStartUtc(to.AddDays(1));
        return (startUtc, endExclusiveUtc, endExclusiveUtc.AddSeconds(-1));
    }

    internal static DateTimeOffset VietnamDayStartUtc(DateOnly date) =>
        new DateTimeOffset(date.ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(7)).ToUniversalTime();

    internal static DateOnly DateVietnam(DateTimeOffset utc)
    {
        var tz = TimeZoneInfo.TryFindSystemTimeZoneById("Asia/Ho_Chi_Minh", out var iana)
            ? iana
            : TimeZoneInfo.FindSystemTimeZoneById("SE Asia Standard Time");
        return DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(utc, tz).DateTime);
    }

    internal static string FormatSourceCode(string sourceType, long sourceId) => sourceType switch
    {
        "STOCK_REQUEST" => $"DX-{sourceId:D4}",
        "STOCK_ISSUE" => $"PX-{sourceId:D4}",
        "STOCK_RECEIPT" => $"PN-{sourceId:D4}",
        "STOCKTAKE" => $"KK-{sourceId:D4}",
        "OPENING" => "OPENING",
        _ => $"{sourceType}-{sourceId}",
    };

    /// <summary>
    /// Tổng hợp báo cáo BM06 bằng kiểu long (tránh tràn int) theo quy tắc mục 4:
    /// - OPENING luôn cộng vào tồn đầu kỳ (kể cả khi kỳ bắt đầu đúng ngày mở sổ - T46).
    /// - RESERVE / RELEASE có tác động bằng 0 (T38).
    /// - ISSUE lưu âm trên sổ nhưng trình bày dương ở cột xuất; Tồn cuối = Đầu + Nhập - Xuất + Điều chỉnh (T27).
    /// </summary>
    internal static StockReportDto BuildStockReport(
        StockReportFiltersDto filters,
        DateTimeOffset startUtc,
        DateTimeOffset endExclusiveUtc,
        DateTimeOffset asOf,
        IEnumerable<Item> items,
        IEnumerable<StockMovement> movements)
    {
        var bySku = movements
            .Where(m => m.PostedAt < endExclusiveUtc && m.Kind != StockMovementKind.Reserve && m.Kind != StockMovementKind.Release)
            .GroupBy(m => m.Sku, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => g.ToList(), StringComparer.Ordinal);

        var lines = new List<StockReportLineDto>();
        foreach (var item in items.OrderBy(i => i.Sku, StringComparer.Ordinal))
        {
            long opening = 0;
            long received = 0;
            long issued = 0;
            long adjustment = 0;

            if (bySku.TryGetValue(item.Sku, out var skuMoves))
            {
                foreach (var m in skuMoves)
                {
                    if (m.Kind == StockMovementKind.Opening || m.PostedAt < startUtc)
                    {
                        opening += m.QuantityDelta;
                    }
                    else if (m.Kind == StockMovementKind.Receipt)
                    {
                        received += m.QuantityDelta;
                    }
                    else if (m.Kind == StockMovementKind.Issue)
                    {
                        issued += -(long)m.QuantityDelta;
                    }
                    else if (m.Kind == StockMovementKind.Adjustment)
                    {
                        adjustment += m.QuantityDelta;
                    }
                }
            }

            var closing = opening + received - issued + adjustment;
            lines.Add(new StockReportLineDto(
                item.Sku,
                item.Name,
                item.Unit,
                opening,
                received,
                issued,
                adjustment,
                closing,
                item.Reserved));
        }

        var totals = new StockReportTotalsDto(
            lines.Count,
            lines.Sum(l => l.Opening),
            lines.Sum(l => l.Received),
            lines.Sum(l => l.Issued),
            lines.Sum(l => l.Adjustment),
            lines.Sum(l => l.Closing));

        var maxMoveId = bySku.Values.SelectMany(x => x).Select(m => m.Id).DefaultIfEmpty(0).Max();
        var moveCount = bySku.Values.Sum(x => x.Count);
        var versionPayload = JsonSerializer.SerializeToUtf8Bytes(new { filters, maxMoveId, moveCount, lines });
        var dataVersion = "v" + Convert.ToHexString(SHA256.HashData(versionPayload))[..16].ToLowerInvariant();

        return new StockReportDto(dataVersion, asOf, filters, lines, totals);
    }

    static ApiException BadRequest(string title) => new(400, title);
    static ApiException Conflict(string code, string title) => new(409, title, code);
}
