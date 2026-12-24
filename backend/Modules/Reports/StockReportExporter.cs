using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Xml.Linq;

namespace WarehouseManagement.Modules.Reports;

/// <summary>Xuất báo cáo BM06 ra CSV (UTF-8 BOM) và XLSX (OpenXML thuần .NET), chống CSV/Excel Formula Injection (T29, T39).</summary>
public static class StockReportExporter
{
    private static readonly char[] FormulaPrefixes = ['=', '+', '-', '@', '\t', '\r'];

    /// <summary>Thêm dấu nháy đơn cho chuỗi bắt đầu bằng ký tự công thức để bảng tính không thực thi (T29, T39).</summary>
    public static string SanitizeText(string? value)
    {
        if (string.IsNullOrEmpty(value)) return "";
        return FormulaPrefixes.Contains(value[0]) ? "'" + value : value;
    }

    public static byte[] BuildCsv(StockReportDto report, string reportNumber, string actorName, string? remarks)
    {
        var sb = new StringBuilder();
        AppendCsvRow(sb, ["BÁO CÁO NHẬP - XUẤT - TỒN KHO (BM06)"]);
        AppendCsvRow(sb, ["Số báo cáo", reportNumber]);
        AppendCsvRow(sb, ["Kho", report.Filters.Warehouse]);
        AppendCsvRow(sb, ["Từ ngày", report.Filters.From.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), "Đến ngày", report.Filters.To.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)]);
        AppendCsvRow(sb, ["Phạm vi SKU", report.Filters.Sku ?? "Tất cả"]);
        AppendCsvRow(sb, ["Người lập", actorName]);
        AppendCsvRow(sb, ["Phiên bản dữ liệu", report.DataVersion]);
        AppendCsvRow(sb, ["Chốt đến (UTC)", report.AsOf.ToString("O", CultureInfo.InvariantCulture)]);
        if (!string.IsNullOrWhiteSpace(remarks))
            AppendCsvRow(sb, ["Nhận xét", remarks]);
        sb.Append("\r\n");

        AppendCsvRow(sb, ["Mã SKU", "Tên mặt hàng", "ĐVT", "Tồn đầu kỳ", "Nhập đạt chuẩn", "Xuất hoàn tất", "Điều chỉnh", "Tồn cuối kỳ", "Đang giữ chỗ"]);
        foreach (var line in report.Lines)
        {
            AppendCsvRow(sb, [
                line.Sku,
                line.Name,
                line.Unit,
                line.Opening.ToString(CultureInfo.InvariantCulture),
                line.Received.ToString(CultureInfo.InvariantCulture),
                line.Issued.ToString(CultureInfo.InvariantCulture),
                line.Adjustment.ToString(CultureInfo.InvariantCulture),
                line.Closing.ToString(CultureInfo.InvariantCulture),
                line.CurrentReserved.ToString(CultureInfo.InvariantCulture),
            ], numericColumnsFromIndex: 3);
        }

        AppendCsvRow(sb, [
            "TỔNG CỘNG",
            $"{report.Totals.ItemCount} mặt hàng",
            "",
            report.Totals.Opening.ToString(CultureInfo.InvariantCulture),
            report.Totals.Received.ToString(CultureInfo.InvariantCulture),
            report.Totals.Issued.ToString(CultureInfo.InvariantCulture),
            report.Totals.Adjustment.ToString(CultureInfo.InvariantCulture),
            report.Totals.Closing.ToString(CultureInfo.InvariantCulture),
            "",
        ], numericColumnsFromIndex: 3);

        var utf8Bom = Encoding.UTF8.GetPreamble();
        var body = Encoding.UTF8.GetBytes(sb.ToString());
        var bytes = new byte[utf8Bom.Length + body.Length];
        Buffer.BlockCopy(utf8Bom, 0, bytes, 0, utf8Bom.Length);
        Buffer.BlockCopy(body, 0, bytes, utf8Bom.Length, body.Length);
        return bytes;
    }

    public static byte[] BuildXlsx(StockReportDto report, string reportNumber, string actorName, string? remarks)
    {
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            WriteEntry(archive, "[Content_Types].xml", ContentTypesXml());
            WriteEntry(archive, "_rels/.rels", RootRelsXml());
            WriteEntry(archive, "xl/workbook.xml", WorkbookXml());
            WriteEntry(archive, "xl/_rels/workbook.xml.rels", WorkbookRelsXml());
            WriteEntry(archive, "xl/styles.xml", StylesXml());
            WriteEntry(archive, "xl/worksheets/sheet1.xml", WorksheetXml(report, reportNumber, actorName, remarks));
        }
        return stream.ToArray();
    }

    static void AppendCsvRow(StringBuilder sb, string[] fields, int numericColumnsFromIndex = int.MaxValue)
    {
        for (var i = 0; i < fields.Length; i++)
        {
            if (i > 0) sb.Append(',');
            var raw = i >= numericColumnsFromIndex ? (fields[i] ?? "") : SanitizeText(fields[i]);
            if (raw.Contains(',') || raw.Contains('"') || raw.Contains('\n') || raw.Contains('\r'))
            {
                sb.Append('"').Append(raw.Replace("\"", "\"\"")).Append('"');
            }
            else
            {
                sb.Append(raw);
            }
        }
        sb.Append("\r\n");
    }

    static void WriteEntry(ZipArchive archive, string path, string content)
    {
        var entry = archive.CreateEntry(path, CompressionLevel.Fastest);
        using var writer = new StreamWriter(entry.Open(), new UTF8Encoding(encoderShouldEmitUTF8Identifier: false));
        writer.Write(content);
    }

    static string ContentTypesXml() =>
        """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""" +
        """<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">""" +
        """<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>""" +
        """<Default Extension="xml" ContentType="application/xml"/>""" +
        """<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>""" +
        """<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>""" +
        """<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>""" +
        """</Types>""";

    static string RootRelsXml() =>
        """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""" +
        """<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">""" +
        """<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>""" +
        """</Relationships>""";

    static string WorkbookXml() =>
        """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""" +
        """<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">""" +
        """<sheets><sheet name="BM06" sheetId="1" r:id="rId1"/></sheets>""" +
        """</workbook>""";

    static string WorkbookRelsXml() =>
        """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""" +
        """<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">""" +
        """<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>""" +
        """<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>""" +
        """</Relationships>""";

    static string StylesXml() =>
        """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""" +
        """<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">""" +
        """<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>""" +
        """<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>""" +
        """<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>""" +
        """<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>""" +
        """<cellXfs count="3">""" +
        """<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>""" +
        """<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>""" +
        """<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>""" +
        """</cellXfs></styleSheet>""";

    static string WorksheetXml(StockReportDto report, string reportNumber, string actorName, string? remarks)
    {
        XNamespace ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
        var sheetData = new XElement(ns + "sheetData");
        var rowIndex = 1;

        void AddTextRow(string[] values, int style = 0)
        {
            var row = new XElement(ns + "row", new XAttribute("r", rowIndex));
            for (var col = 0; col < values.Length; col++)
                row.Add(TextCell(ns, ColRef(col, rowIndex), values[col], style));
            sheetData.Add(row);
            rowIndex++;
        }

        AddTextRow(["BÁO CÁO NHẬP - XUẤT - TỒN KHO (BM06)"], style: 1);
        AddTextRow(["Số báo cáo", reportNumber]);
        AddTextRow(["Kho", report.Filters.Warehouse]);
        AddTextRow(["Từ ngày", report.Filters.From.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), "Đến ngày", report.Filters.To.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)]);
        AddTextRow(["Phạm vi SKU", report.Filters.Sku ?? "Tất cả"]);
        AddTextRow(["Người lập", actorName]);
        AddTextRow(["Phiên bản dữ liệu", report.DataVersion]);
        AddTextRow(["Chốt đến (UTC)", report.AsOf.ToString("O", CultureInfo.InvariantCulture)]);
        if (!string.IsNullOrWhiteSpace(remarks))
            AddTextRow(["Nhận xét", remarks], style: 2);
        rowIndex++; // dòng trống

        AddTextRow(["Mã SKU", "Tên mặt hàng", "ĐVT", "Tồn đầu kỳ", "Nhập đạt chuẩn", "Xuất hoàn tất", "Điều chỉnh", "Tồn cuối kỳ", "Đang giữ chỗ"], style: 1);

        foreach (var line in report.Lines)
        {
            var row = new XElement(ns + "row", new XAttribute("r", rowIndex));
            row.Add(TextCell(ns, ColRef(0, rowIndex), line.Sku, 0));
            row.Add(TextCell(ns, ColRef(1, rowIndex), line.Name, 2));
            row.Add(TextCell(ns, ColRef(2, rowIndex), line.Unit, 0));
            row.Add(NumberCell(ns, ColRef(3, rowIndex), line.Opening));
            row.Add(NumberCell(ns, ColRef(4, rowIndex), line.Received));
            row.Add(NumberCell(ns, ColRef(5, rowIndex), line.Issued));
            row.Add(NumberCell(ns, ColRef(6, rowIndex), line.Adjustment));
            row.Add(NumberCell(ns, ColRef(7, rowIndex), line.Closing));
            row.Add(NumberCell(ns, ColRef(8, rowIndex), line.CurrentReserved));
            sheetData.Add(row);
            rowIndex++;
        }

        var totalRow = new XElement(ns + "row", new XAttribute("r", rowIndex));
        totalRow.Add(TextCell(ns, ColRef(0, rowIndex), "TỔNG CỘNG", 1));
        totalRow.Add(TextCell(ns, ColRef(1, rowIndex), $"{report.Totals.ItemCount} mặt hàng", 1));
        totalRow.Add(TextCell(ns, ColRef(2, rowIndex), "", 1));
        totalRow.Add(NumberCell(ns, ColRef(3, rowIndex), report.Totals.Opening, 1));
        totalRow.Add(NumberCell(ns, ColRef(4, rowIndex), report.Totals.Received, 1));
        totalRow.Add(NumberCell(ns, ColRef(5, rowIndex), report.Totals.Issued, 1));
        totalRow.Add(NumberCell(ns, ColRef(6, rowIndex), report.Totals.Adjustment, 1));
        totalRow.Add(NumberCell(ns, ColRef(7, rowIndex), report.Totals.Closing, 1));
        sheetData.Add(totalRow);

        var cols = new XElement(ns + "cols",
            new XElement(ns + "col", new XAttribute("min", 1), new XAttribute("max", 1), new XAttribute("width", 16), new XAttribute("customWidth", 1)),
            new XElement(ns + "col", new XAttribute("min", 2), new XAttribute("max", 2), new XAttribute("width", 36), new XAttribute("customWidth", 1)),
            new XElement(ns + "col", new XAttribute("min", 3), new XAttribute("max", 9), new XAttribute("width", 14), new XAttribute("customWidth", 1)));

        var doc = new XDocument(
            new XDeclaration("1.0", "UTF-8", "yes"),
            new XElement(ns + "worksheet", cols, sheetData));

        using var ms = new MemoryStream();
        using (var writer = new StreamWriter(ms, new UTF8Encoding(encoderShouldEmitUTF8Identifier: false), leaveOpen: true))
            doc.Save(writer);
        return Encoding.UTF8.GetString(ms.ToArray());
    }

    static XElement TextCell(XNamespace ns, string cellRef, string? raw, int style)
    {
        var safe = SanitizeText(raw);
        var t = new XElement(ns + "t", safe);
        if (safe.Length > 0 && (char.IsWhiteSpace(safe[0]) || char.IsWhiteSpace(safe[^1]) || safe.Contains('\n')))
            t.SetAttributeValue(XNamespace.Xml + "space", "preserve");
        var cell = new XElement(ns + "c",
            new XAttribute("r", cellRef),
            new XAttribute("t", "inlineStr"),
            new XElement(ns + "is", t));
        if (style != 0) cell.SetAttributeValue("s", style);
        return cell;
    }

    static XElement NumberCell(XNamespace ns, string cellRef, long value, int style = 0)
    {
        var cell = new XElement(ns + "c",
            new XAttribute("r", cellRef),
            new XElement(ns + "v", value.ToString(CultureInfo.InvariantCulture)));
        if (style != 0) cell.SetAttributeValue("s", style);
        return cell;
    }

    static string ColRef(int zeroBasedCol, int oneBasedRow) =>
        $"{(char)('A' + zeroBasedCol)}{oneBasedRow}";
}
