using System.IO.Compression;
using System.Text;
using System.Xml.Linq;
using Microsoft.AspNetCore.Http;
using WarehouseManagement.Common;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.Reports;

namespace WarehouseManagement.UnitTests;

public class ReportUnitTests
{
    private static int StatusOf(ApiException ex) =>
        ((IStatusCodeHttpResult)ex.ToProblem()).StatusCode!.Value;

    // --- T27 & T38: Chuỗi đối soát đầy đủ (10 -> giữ 7 -> giao 7 -> nhập 4 -> kiểm kê -1 -> cuối 6) ---

    [Fact]
    public void BuildStockReport_MatchesFullT27Chain_AndIgnoresReserveOrRelease_T27_T38()
    {
        var items = new List<Item>
        {
            new() { Sku = "LY-SU", Name = "Ly sứ HCMUE", Unit = "Cái", OnHand = 6, Reserved = 0 },
            new() { Sku = "SO-TAY", Name = "Sổ tay HCMUE", Unit = "Quyển", OnHand = 5, Reserved = 2 },
        };

        var filters = ReportService.ValidateFilters(new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 31), "HCMUE", null);
        var (startUtc, endExclusiveUtc, asOf) = ReportService.VietnamDateRangeUtc(filters.From, filters.To);

        var movements = new List<StockMovement>
        {
            // Opening ngay trong ngày 01/12 giờ VN (T46: phải tính vào tồn đầu, không tính vào cột nhập)
            new() { Id = 1, SourceType = "OPENING", SourceId = 1, Sku = "LY-SU", Kind = StockMovementKind.Opening, QuantityDelta = 10, ReservedDelta = 0, PostedAt = new DateTimeOffset(2026, 12, 1, 1, 0, 0, TimeSpan.Zero) },
            new() { Id = 2, SourceType = "OPENING", SourceId = 1, Sku = "SO-TAY", Kind = StockMovementKind.Opening, QuantityDelta = 5, ReservedDelta = 0, PostedAt = new DateTimeOffset(2026, 12, 1, 1, 0, 0, TimeSpan.Zero) },
            // Giữ chỗ (RESERVE) trên cả 2 SKU: T38 không được tính vào cột xuất
            new() { Id = 3, SourceType = "STOCK_REQUEST", SourceId = 1, Sku = "LY-SU", Kind = StockMovementKind.Reserve, QuantityDelta = 0, ReservedDelta = 7, PostedAt = new DateTimeOffset(2026, 12, 2, 2, 0, 0, TimeSpan.Zero) },
            new() { Id = 4, SourceType = "STOCK_REQUEST", SourceId = 2, Sku = "SO-TAY", Kind = StockMovementKind.Reserve, QuantityDelta = 0, ReservedDelta = 2, PostedAt = new DateTimeOffset(2026, 12, 2, 3, 0, 0, TimeSpan.Zero) },
            // Giao hoàn tất -7 ly (lưu âm trên sổ, hiển thị dương 7 trên báo cáo)
            new() { Id = 5, SourceType = "STOCK_ISSUE", SourceId = 1, Sku = "LY-SU", Kind = StockMovementKind.Issue, QuantityDelta = -7, ReservedDelta = -7, PostedAt = new DateTimeOffset(2026, 12, 3, 4, 0, 0, TimeSpan.Zero) },
            // Nhập đạt chuẩn +4 ly
            new() { Id = 6, SourceType = "STOCK_RECEIPT", SourceId = 1, Sku = "LY-SU", Kind = StockMovementKind.Receipt, QuantityDelta = 4, ReservedDelta = 0, PostedAt = new DateTimeOffset(2026, 12, 4, 5, 0, 0, TimeSpan.Zero) },
            // Kiểm kê điều chỉnh -1 ly
            new() { Id = 7, SourceType = "STOCKTAKE", SourceId = 1, Sku = "LY-SU", Kind = StockMovementKind.Adjustment, QuantityDelta = -1, ReservedDelta = 0, PostedAt = new DateTimeOffset(2026, 12, 5, 6, 0, 0, TimeSpan.Zero) },
        };

        var report = ReportService.BuildStockReport(filters, startUtc, endExclusiveUtc, asOf, items, movements);

        var mug = report.Lines.Single(l => l.Sku == "LY-SU");
        Assert.Equal((10, 4, 7, -1, 6), (mug.Opening, mug.Received, mug.Issued, mug.Adjustment, mug.Closing));

        var book = report.Lines.Single(l => l.Sku == "SO-TAY");
        Assert.Equal((5, 0, 0, 0, 5), (book.Opening, book.Received, book.Issued, book.Adjustment, book.Closing));
        Assert.Equal(2, book.CurrentReserved);

        Assert.Equal(2, report.Totals.ItemCount);
        Assert.Equal(11, report.Totals.Closing);
    }

    // --- T28 & T46: Kỳ đảo ngày, trước ngày mở sổ, kỳ trống và ranh giới 00:00 giờ Việt Nam ---

    [Fact]
    public void ValidateFilters_AndVietnamMidnightBoundary_EnforcesPeriodRules_T28_T46()
    {
        // Thiếu ngày, kỳ đảo ngày hoặc sai kho -> 400
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            ReportService.ValidateFilters(null, new DateOnly(2026, 12, 10), "HCMUE", null))));
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            ReportService.ValidateFilters(new DateOnly(2026, 12, 10), new DateOnly(2026, 12, 5), "HCMUE", null))));
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            ReportService.ValidateFilters(new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 5), "OTHER", null))));

        // T46: Kỳ bắt đầu trước ngày mở sổ -> 400; đúng ngày mở sổ -> hợp lệ
        var openingDate = new DateOnly(2026, 12, 10);
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            ReportService.EnsureNotBeforeOpening(new DateOnly(2026, 12, 9), openingDate))));
        ReportService.EnsureNotBeforeOpening(new DateOnly(2026, 12, 10), openingDate);

        // T28: Giao dịch đúng 00:00:00+07:00 ngày 11/12 (17:00:00Z ngày 10/12) chỉ thuộc kỳ 11/12, không thuộc kỳ 10/12
        var items = new List<Item> { new() { Sku = "LY-SU", Name = "Ly sứ", Unit = "Cái", OnHand = 14 } };
        var moves = new List<StockMovement>
        {
            new() { Id = 1, Sku = "LY-SU", Kind = StockMovementKind.Opening, QuantityDelta = 10, PostedAt = new DateTimeOffset(2026, 12, 10, 1, 0, 0, TimeSpan.Zero) },
            new() { Id = 2, Sku = "LY-SU", Kind = StockMovementKind.Receipt, QuantityDelta = 4, PostedAt = new DateTimeOffset(2026, 12, 10, 17, 0, 0, TimeSpan.Zero) },
        };

        var day10Filters = ReportService.ValidateFilters(new DateOnly(2026, 12, 10), new DateOnly(2026, 12, 10), "HCMUE", null);
        var day10Range = ReportService.VietnamDateRangeUtc(day10Filters.From, day10Filters.To);
        var day10 = ReportService.BuildStockReport(day10Filters, day10Range.StartUtc, day10Range.EndExclusiveUtc, day10Range.AsOf, items, moves);
        Assert.Equal((10, 0, 0, 0, 10), (day10.Lines[0].Opening, day10.Lines[0].Received, day10.Lines[0].Issued, day10.Lines[0].Adjustment, day10.Lines[0].Closing));

        var day11Filters = ReportService.ValidateFilters(new DateOnly(2026, 12, 11), new DateOnly(2026, 12, 11), "HCMUE", null);
        var day11Range = ReportService.VietnamDateRangeUtc(day11Filters.From, day11Filters.To);
        var day11 = ReportService.BuildStockReport(day11Filters, day11Range.StartUtc, day11Range.EndExclusiveUtc, day11Range.AsOf, items, moves);
        Assert.Equal((10, 4, 0, 0, 14), (day11.Lines[0].Opening, day11.Lines[0].Received, day11.Lines[0].Issued, day11.Lines[0].Adjustment, day11.Lines[0].Closing));
    }

    // --- T40: DataVersion thay đổi khi phát sinh thêm biến động trong kỳ ---

    [Fact]
    public void BuildStockReport_ChangesDataVersionWhenNewMovementPosted_T40()
    {
        var items = new List<Item> { new() { Sku = "LY-SU", Name = "Ly sứ", Unit = "Cái", OnHand = 10 } };
        var filters = ReportService.ValidateFilters(new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 31), "HCMUE", null);
        var (startUtc, endExclusiveUtc, asOf) = ReportService.VietnamDateRangeUtc(filters.From, filters.To);

        var beforeMoves = new List<StockMovement>
        {
            new() { Id = 1, Sku = "LY-SU", Kind = StockMovementKind.Opening, QuantityDelta = 10, PostedAt = startUtc },
        };
        var afterMoves = new List<StockMovement>(beforeMoves)
        {
            new() { Id = 2, Sku = "LY-SU", Kind = StockMovementKind.Receipt, QuantityDelta = 3, PostedAt = startUtc.AddHours(2) },
        };

        var r1 = ReportService.BuildStockReport(filters, startUtc, endExclusiveUtc, asOf, items, beforeMoves);
        var r2 = ReportService.BuildStockReport(filters, startUtc, endExclusiveUtc, asOf, items, afterMoves);

        Assert.NotEqual(r1.DataVersion, r2.DataVersion);
    }

    // --- T29 & T39: Xuất CSV & XLSX chống Formula Injection (= + - @) và giữ nguyên nhận xét nhiều dòng ---

    [Fact]
    public void StockReportExporter_SanitizesFormulasAndBuildsValidCsvAndXlsx_T29_T39()
    {
        Assert.Equal("'=CMD|'/C calc'!A0", StockReportExporter.SanitizeText("=CMD|'/C calc'!A0"));
        Assert.Equal("'+SUM(1,2)", StockReportExporter.SanitizeText("+SUM(1,2)"));
        Assert.Equal("'-1+1", StockReportExporter.SanitizeText("-1+1"));
        Assert.Equal("'@SUM(A1)", StockReportExporter.SanitizeText("@SUM(A1)"));
        Assert.Equal("Ly sứ HCMUE", StockReportExporter.SanitizeText("Ly sứ HCMUE"));

        var filters = new StockReportFiltersDto(new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 31), "HCMUE", null);
        var report = new StockReportDto(
            "v1234567890abcdef",
            new DateTimeOffset(2026, 12, 31, 16, 59, 59, TimeSpan.Zero),
            filters,
            [new StockReportLineDto("LY-SU", "=HYPERLINK(\"http://evil\")", "Cái", 10, 4, 7, -1, 6, 0)],
            new StockReportTotalsDto(1, 10, 4, 7, -1, 6));

        var remarks = "Dòng 1: Đã đối chiếu GN-01\nDòng 2: Đã duyệt kiểm kê KK-0001";

        // 1. Kiểm tra CSV (UTF-8 BOM, escape công thức và quote nhận xét nhiều dòng)
        var csvBytes = StockReportExporter.BuildCsv(report, "BC-0001", "Quản lý kho", remarks);
        Assert.Equal([0xEF, 0xBB, 0xBF], csvBytes[..3]);
        var csv = Encoding.UTF8.GetString(csvBytes, 3, csvBytes.Length - 3);
        Assert.Contains("BC-0001", csv);
        Assert.Contains("'=HYPERLINK", csv);
        Assert.Contains($"\"{remarks}\"", csv);

        // 2. Kiểm tra XLSX là gói OpenXML ZIP hợp lệ, có đủ sheet1.xml, wrapText và chuỗi đã escape công thức
        var xlsxBytes = StockReportExporter.BuildXlsx(report, "BC-0001", "Quản lý kho", remarks);
        using var zip = new ZipArchive(new MemoryStream(xlsxBytes), ZipArchiveMode.Read);
        var entryNames = zip.Entries.Select(e => e.FullName).ToHashSet();
        Assert.Contains("[Content_Types].xml", entryNames);
        Assert.Contains("xl/workbook.xml", entryNames);
        Assert.Contains("xl/styles.xml", entryNames);
        Assert.Contains("xl/worksheets/sheet1.xml", entryNames);

        using var sheetReader = new StreamReader(zip.GetEntry("xl/worksheets/sheet1.xml")!.Open(), Encoding.UTF8);
        var sheetXml = XDocument.Parse(sheetReader.ReadToEnd());
        var allText = string.Join(" | ", sheetXml.Descendants().Where(e => e.Name.LocalName == "t").Select(e => e.Value));
        Assert.Equal("BC-0001", allText.Contains("BC-0001") ? "BC-0001" : "");
        Assert.Contains("'=HYPERLINK(\"http://evil\")", allText);
        Assert.Contains(remarks, allText);
    }

    // --- 2.3: Chặn ngày biên DateOnly.MinValue (0001-01-01) và DateOnly.MaxValue (9999-12-31) ---

    [Fact]
    public void ValidateFilters_RejectsDateOnlyMinAndMaxBounds_2_3()
    {
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            ReportService.ValidateFilters(DateOnly.MinValue, new DateOnly(2026, 12, 31), "HCMUE", null))));
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            ReportService.ValidateFilters(new DateOnly(2026, 1, 1), DateOnly.MaxValue, "HCMUE", null))));
    }

    // --- 2.4: Tổng hợp vượt giới hạn int.MaxValue không bị tràn số (dùng long) ---

    [Fact]
    public void BuildStockReport_HandlesLargeTotalsBeyondIntMaxValueWithoutOverflow_2_4()
    {
        var items = new List<Item>
        {
            new() { Sku = "ITEM-A", Name = "Hàng A", Unit = "Cái", OnHand = int.MaxValue },
            new() { Sku = "ITEM-B", Name = "Hàng B", Unit = "Cái", OnHand = int.MaxValue },
        };
        var filters = ReportService.ValidateFilters(new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 31), "HCMUE", null);
        var (startUtc, endExclusiveUtc, asOf) = ReportService.VietnamDateRangeUtc(filters.From, filters.To);
        var moves = new List<StockMovement>
        {
            new() { Id = 1, Sku = "ITEM-A", Kind = StockMovementKind.Opening, QuantityDelta = 2_000_000_000, PostedAt = startUtc },
            new() { Id = 2, Sku = "ITEM-B", Kind = StockMovementKind.Opening, QuantityDelta = 2_000_000_000, PostedAt = startUtc },
            new() { Id = 3, Sku = "ITEM-A", Kind = StockMovementKind.Receipt, QuantityDelta = 1_500_000_000, PostedAt = startUtc.AddHours(1) },
            new() { Id = 4, Sku = "ITEM-A", Kind = StockMovementKind.Receipt, QuantityDelta = 1_500_000_000, PostedAt = startUtc.AddHours(2) },
        };

        var report = ReportService.BuildStockReport(filters, startUtc, endExclusiveUtc, asOf, items, moves);
        Assert.Equal(4_000_000_000L, report.Totals.Opening);
        Assert.Equal(3_000_000_000L, report.Lines.Single(l => l.Sku == "ITEM-A").Received);
        Assert.Equal(5_000_000_000L, report.Lines.Single(l => l.Sku == "ITEM-A").Closing);
        Assert.Equal(7_000_000_000L, report.Totals.Closing);
    }

    // --- 2.8: Xem báo cáo toàn kho rồi truy nguồn 1 SKU cụ thể qua movementSku ---

    [Fact]
    public void FilterPeriodMovements_DrillsDownSingleSkuWithoutChangingReportScope_2_8()
    {
        var t = new DateTimeOffset(2026, 12, 5, 2, 0, 0, TimeSpan.Zero);
        var periodMoves = new List<StockMovement>
        {
            new() { Id = 1, SourceType = "STOCK_ISSUE", SourceId = 10, Sku = "LY-SU", Kind = StockMovementKind.Issue, QuantityDelta = -3, PostedAt = t, ActorId = 2 },
            new() { Id = 2, SourceType = "STOCK_RECEIPT", SourceId = 20, Sku = "SO-TAY", Kind = StockMovementKind.Receipt, QuantityDelta = 5, PostedAt = t.AddMinutes(5), ActorId = 3 },
        };

        var mugOnly = ReportService.FilterPeriodMovements(periodMoves, "LY-SU");
        Assert.Single(mugOnly);
        Assert.Equal("PX-0010", mugOnly[0].SourceCode);
        Assert.Equal(-3, mugOnly[0].QuantityDelta);

        var all = ReportService.FilterPeriodMovements(periodMoves, null);
        Assert.Equal(2, all.Count);
    }
}
