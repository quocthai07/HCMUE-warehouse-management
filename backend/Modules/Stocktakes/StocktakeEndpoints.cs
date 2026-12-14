using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Inventory;
using static WarehouseManagement.Common.Rules;

namespace WarehouseManagement.Modules.Stocktakes;

public record CountInput(string? Area, string? Title, string? Reason, string? Note, List<StocktakeLine>? Lines);

public static class StocktakeEndpoints
{
    public static void MapStocktakes(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/stocktakes").RequireAuthorization("staff");
        group.MapGet("", (WarehouseDbContext db, CancellationToken ct) =>
            db.Set<Stocktake>().AsNoTracking().Include(r => r.Lines).OrderByDescending(r => r.Id).ToListAsync(ct));
        group.MapGet("/{id:long}", async (long id, WarehouseDbContext db, CancellationToken ct) =>
            await db.Set<Stocktake>().Include(r => r.Lines).SingleOrDefaultAsync(r => r.Id == id, ct) ?? throw Missing("phiếu kiểm kê"));
        group.MapPost("", Create).RequireAuthorization("clerk");
        group.MapPost("/{id:long}/approve", (long id, WarehouseDbContext db, ClaimsPrincipal actor, CancellationToken ct) =>
            Decide(id, db, actor.Actor(), null, ct)).RequireAuthorization("manager");
        group.MapPost("/{id:long}/reject", (long id, Decision input, WarehouseDbContext db, ClaimsPrincipal actor, CancellationToken ct) =>
            Decide(id, db, actor.Actor(), Text(input.Reason, "lý do từ chối", 500), ct)).RequireAuthorization("manager");
    }

    static async Task<IResult> Create(CountInput input, WarehouseDbContext db, ClaimsPrincipal actor, CancellationToken ct)
    {
        var lines = input.Lines ?? [];
        if (lines.Any(l => l == null || l.Counted < 0)) throw new BusinessError("Dòng kiểm kê không hợp lệ.");
        foreach (var l in lines)
        {
            l.StocktakeId = 0;
            l.Sku = Text(l.Sku, "SKU", 32);
        }
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var items = await LockItems(db, lines.Select(l => l.Sku), ct, false);
        foreach (var l in lines)
        {
            var item = items[l.Sku];
            if (l.Book != item.OnHand || l.StockVersion != item.StockVersion)
                throw Conflict($"Tồn {l.Sku} đã thay đổi. Hãy tải lại và kiểm kê lại.");
            if (l.Counted < item.Reserved) throw Conflict($"Tồn đề xuất của {l.Sku} thấp hơn số đang giữ chỗ.");
        }
        var mismatch = lines.Any(l => l.Book != l.Counted);
        var row = new Stocktake
        {
            Title = Optional(input.Title, 250) ?? "Kiểm kê kho", Area = Text(input.Area, "khu vực kiểm kê"),
            Note = Optional(input.Note), Reason = mismatch ? Text(input.Reason, "lý do chênh lệch", 500) : null,
            Status = mismatch ? "PENDING" : "RECORDED", Lines = lines, CreatedBy = actor.Actor()
        };
        db.Add(row);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Created($"/api/stocktakes/{row.Id}", row);
    }

    static async Task<Stocktake> Decide(long id, WarehouseDbContext db, long actor, string? reason, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stocktakes WHERE id = {id} FOR UPDATE", ct);
        var row = await db.Set<Stocktake>().Include(r => r.Lines).SingleOrDefaultAsync(r => r.Id == id, ct) ?? throw Missing("phiếu kiểm kê");
        Review(row.Status, row.CreatedBy, actor);
        if (reason == null)
        {
            var items = await LockItems(db, row.Lines.Select(l => l.Sku), ct, false);
            foreach (var line in row.Lines)
            {
                var item = items[line.Sku];
                if (item.OnHand != line.Book || item.StockVersion != line.StockVersion)
                    throw Conflict($"Tồn {line.Sku} đã thay đổi từ lúc kiểm kê. Cần kiểm đếm lại.");
                if (line.Counted != line.Book)
                    db.Add(StockMovement.Apply(item, line.Counted - line.Book, "adjustment", $"KK-{row.Id:D4}", actor));
            }
        }
        row.Status = reason == null ? "APPROVED" : "REJECTED";
        row.ReviewedAt = DateTimeOffset.UtcNow;
        row.ReviewedBy = actor;
        row.DecisionReason = reason;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return row;
    }
}
