using System.Data;
using System.Text;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockIssues;
using WarehouseManagement.Modules.StockReceipts;
using WarehouseManagement.Modules.StockRequests;
using WarehouseManagement.Modules.Stocktakes;
using static WarehouseManagement.Common.Rules;

namespace WarehouseManagement.Modules.Reports;

public record SummaryRow(string Sku, string Name, string Unit, long Opening, long Received, long Issued, long Adjusted, long Closing);

public static class ReportEndpoints
{
    public static void MapReports(this RouteGroupBuilder api)
    {
        var staff = api.MapGroup("").RequireAuthorization("staff");
        staff.MapGet("/movements", async (WarehouseDbContext db, string? sku, DateOnly? from, DateOnly? to, CancellationToken ct) =>
        {
            var rows = await Range(db, from, to, sku).OrderByDescending(m => m.Id).ToListAsync(ct);
            return rows.Select(m => new { m.Id, m.Sku, m.Type, m.CreatedAt, date = Day(m.CreatedAt), m.ActorId,
                m.DocumentId, m.Before, m.After, qty = m.Type == "issue" ? m.Before - m.After : m.After - m.Before });
        });
        staff.MapGet("/dashboard/summary", async (WarehouseDbContext db, CancellationToken ct) => new
        {
            items = await db.Set<Item>().CountAsync(i => i.Active, ct),
            lowStock = await db.Set<Item>().CountAsync(i => i.Active && i.OnHand <= i.MinimumStock, ct),
            receipts = await db.Set<Receipt>().CountAsync(ct),
            issues = await db.Set<StockIssue>().CountAsync(ct)
        });
        staff.MapGet("/dashboard/activity", async (WarehouseDbContext db, int? days, CancellationToken ct) =>
        {
            var start = Today.AddDays(1 - Math.Clamp(days ?? 7, 1, 366));
            var moves = await Range(db, start, Today, null).ToListAsync(ct);
            return moves.GroupBy(m => Day(m.CreatedAt)).OrderBy(g => g.Key).Select(g => new {
                date = g.Key, received = g.Where(m => m.Type == "receipt").Sum(m => (long)m.After - m.Before),
                issued = g.Where(m => m.Type == "issue").Sum(m => (long)m.Before - m.After) });
        });
        staff.MapGet("/dashboard/top-items", (WarehouseDbContext db, int? days, CancellationToken ct) =>
            Range(db, Today.AddDays(1 - Math.Clamp(days ?? 7, 1, 366)), Today, null).Where(m => m.Type == "issue")
                .GroupBy(m => m.Sku).Select(g => new { sku = g.Key, quantity = g.Sum(m => (long)m.Before - m.After) })
                .OrderByDescending(r => r.quantity).Take(10).ToListAsync(ct));
        var reports = api.MapGroup("/reports").RequireAuthorization("manager");
        reports.MapGet("/stock-summary", Summary);
        foreach (var type in new[] { "receipt", "issue", "adjustment" })
        {
            reports.MapGet("/" + type + "s", (WarehouseDbContext db, DateOnly? from, DateOnly? to, string? sku, CancellationToken ct) =>
                Range(db, from, to, sku).Where(m => m.Type == type).OrderByDescending(m => m.Id).ToListAsync(ct));
        }
        reports.MapGet("/export", async (WarehouseDbContext db, DateOnly? from, DateOnly? to, string? sku, CancellationToken ct) =>
        {
            var rows = await Summary(db, from, to, sku, ct);
            var csv = new StringBuilder("\uFEFFSKU,Tên hàng,ĐVT,Tồn đầu,Nhập,Xuất,Điều chỉnh,Tồn cuối\r\n");
            foreach (var r in rows)
                csv.AppendLine($"{Cell(r.Sku)},{Cell(r.Name)},{Cell(r.Unit)},{r.Opening},{r.Received},{r.Issued},{r.Adjusted},{r.Closing}");
            return Results.File(Encoding.UTF8.GetBytes(csv.ToString()), "text/csv; charset=utf-8", "nhap-xuat-ton.csv");
        });
    }

    static string Cell(string s)
    {
        if (s.Length > 0 && "=+-@".Contains(s[0])) s = "'" + s;
        return "\"" + s.Replace("\"", "\"\"") + "\"";
    }

    static IQueryable<StockMovement> Range(WarehouseDbContext db, DateOnly? from, DateOnly? to, string? sku)
    {
        if (from > to) throw new BusinessError("Từ ngày không được sau đến ngày.");
        var query = db.Set<StockMovement>().AsNoTracking();
        if (!string.IsNullOrEmpty(sku)) query = query.Where(m => m.Sku == sku);
        if (from is { } start && start > DateOnly.MinValue)
        {
            var min = start.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc).AddHours(-7);
            query = query.Where(m => m.CreatedAt >= min);
        }
        if (to is { } end && end < DateOnly.MaxValue)
        {
            var max = end.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc).AddHours(17);
            query = query.Where(m => m.CreatedAt < max);
        }
        return query;
    }

    static async Task<List<SummaryRow>> Summary(WarehouseDbContext db, DateOnly? from, DateOnly? to, string? sku, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var totals = await Range(db, from, to, sku).GroupBy(m => m.Sku).Select(g => new {
            sku = g.Key, received = g.Sum(m => m.Type == "receipt" ? (long)m.After - m.Before : 0),
            issued = g.Sum(m => m.Type == "issue" ? (long)m.Before - m.After : 0),
            adjusted = g.Sum(m => m.Type == "adjustment" ? (long)m.After - m.Before : 0)
        }).ToDictionaryAsync(x => x.sku, ct);
        var changes = await Range(db, from, null, sku).GroupBy(m => m.Sku)
            .Select(g => new { sku = g.Key, delta = g.Sum(m => (long)m.After - m.Before) }).ToDictionaryAsync(r => r.sku, r => r.delta, ct);
        var items = await db.Set<Item>().AsNoTracking().Where(i => string.IsNullOrEmpty(sku) || i.Sku == sku).OrderBy(i => i.Sku).ToListAsync(ct);
        await tx.CommitAsync(ct);
        return items.Select(i =>
        {
            var t = totals.GetValueOrDefault(i.Sku);
            long opening = i.OnHand - changes.GetValueOrDefault(i.Sku);
            var received = t?.received ?? 0;
            var issued = t?.issued ?? 0;
            var adjusted = t?.adjusted ?? 0;
            return new SummaryRow(i.Sku, i.Name, i.Unit, opening, received, issued, adjusted, opening + received - issued + adjusted);
        }).ToList();
    }
}
