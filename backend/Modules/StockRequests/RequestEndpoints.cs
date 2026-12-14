using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockIssues;
using static WarehouseManagement.Common.Rules;

namespace WarehouseManagement.Modules.StockRequests;

public record RequestInput(long? RequesterId, string? Department, string? Receiver, string? Purpose,
    DateOnly NeededOn, List<QuantityInput>? Lines, string? Title, string? Note);

public static class RequestEndpoints
{
    static IQueryable<StockRequest> Visible(WarehouseDbContext db, ClaimsPrincipal actor)
    {
        var id = actor.Actor();
        var query = db.Set<StockRequest>().AsNoTracking().Include(r => r.Lines).AsQueryable();
        if (actor.IsInRole("REQUESTER")) return query.Where(r => r.RequesterId == id);
        if (actor.IsInRole("CLERK")) return query.Where(r => r.CreatedById == id || r.Status == "APPROVED" || r.Status == "COMPLETED");
        return query;
    }

    public static void MapRequests(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/requests");
        group.MapGet("", (WarehouseDbContext db, ClaimsPrincipal actor, string? status, CancellationToken ct) =>
            Visible(db, actor).Where(r => status == null || r.Status == status).OrderByDescending(r => r.Id).ToListAsync(ct));
        group.MapGet("/approved", (WarehouseDbContext db, CancellationToken ct) =>
            db.Set<StockRequest>().AsNoTracking().Include(r => r.Lines)
                .Where(r => r.Status == "APPROVED" && !db.Set<StockIssue>().Any(i => i.RequestId == r.Id)).ToListAsync(ct))
            .RequireAuthorization("staff");
        group.MapGet("/{id:long}", async (long id, WarehouseDbContext db, ClaimsPrincipal actor, CancellationToken ct) =>
            await Visible(db, actor).SingleOrDefaultAsync(r => r.Id == id, ct) ?? throw Missing("đề xuất"));
        group.MapPost("", Create).RequireAuthorization("request");
        group.MapPost("/{id:long}/approve", (long id, WarehouseDbContext db, ClaimsPrincipal actor, CancellationToken ct) =>
            Decide(id, db, actor.Actor(), null, ct)).RequireAuthorization("manager");
        group.MapPost("/{id:long}/reject", (long id, Decision input, WarehouseDbContext db, ClaimsPrincipal actor, CancellationToken ct) =>
            Decide(id, db, actor.Actor(), Text(input.Reason, "lý do từ chối", 250), ct)).RequireAuthorization("manager");
    }

    static async Task<IResult> Create(RequestInput input, WarehouseDbContext db, ClaimsPrincipal actor, CancellationToken ct)
    {
        var who = actor.Actor();
        var requester = actor.IsInRole("CLERK") ? input.RequesterId : who;
        if (!await db.Set<User>().AnyAsync(u => u.Id == requester && u.IsActive && !(u is WarehouseManager) && !(u is WarehouseClerk), ct))
            throw new BusinessError("Cần chọn người yêu cầu đang hoạt động.");
        if (input.NeededOn < Today) throw new BusinessError("Ngày cần hàng phải từ hôm nay.");
        var wanted = InventoryEndpoints.Validate(input.Lines);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var items = await LockItems(db, wanted.Keys, ct);
        CheckAvailable(wanted, items);
        var request = new StockRequest
        {
            CreatedAt = DateTimeOffset.UtcNow, CreatedById = who, RequesterId = requester!.Value,
            Department = Text(input.Department, "đơn vị"), Receiver = Text(input.Receiver, "người nhận"),
            Purpose = Text(input.Purpose, "mục đích", 250), NeededOn = input.NeededOn,
            Note = Optional(input.Note), Title = Optional(input.Title, 250),
            Lines = wanted.Select(x => new StockRequestLine { Sku = x.Key, Quantity = x.Value,
                AvailableAtCreation = items[x.Key].Available() }).ToList()
        };
        db.Add(request);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Created($"/api/requests/{request.Id}", request);
    }

    static void CheckAvailable(Dictionary<string, int> wanted, Dictionary<string, Item> items)
    {
        var shortages = wanted.Where(x => items[x.Key].Available() < x.Value)
            .Select(x => new LineProblem(x.Key, x.Value, items[x.Key].Available())).ToList();
        if (shortages.Count > 0) throw new BusinessError("Không đủ tồn khả dụng cho toàn bộ phiếu.", 409, "INSUFFICIENT_STOCK", shortages);
    }

    static async Task<StockRequest> Decide(long id, WarehouseDbContext db, long actor, string? reason, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM stock_requests WHERE id = {id} FOR UPDATE", ct);
        var request = await db.Set<StockRequest>().Include(r => r.Lines).SingleOrDefaultAsync(r => r.Id == id, ct) ?? throw Missing("đề xuất");
        Review(request.Status, request.CreatedById, actor);
        if (reason != null) request.Reject(actor, reason, DateTimeOffset.UtcNow);
        else
        {
            var wanted = request.Lines.ToDictionary(line => line.Sku, line => line.Quantity);
            var items = await LockItems(db, wanted.Keys, ct);
            CheckAvailable(wanted, items);
            foreach (var line in request.Lines) items[line.Sku].Reserved += line.Quantity;
            request.Approve(actor, DateTimeOffset.UtcNow);
        }
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return request;
    }
}
