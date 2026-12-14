using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Inventory;
using static WarehouseManagement.Common.Rules;

namespace WarehouseManagement.Modules.StockReceipts;

public record SupplierInput(string? Name, string? Contact, string? Phone, string? Address);
public record ReceiptInput(long SupplierId, string? Reference, DateOnly Date, string? Title, string? Note, string? Quarantine, List<ReceiptLine>? Lines);

public static class ReceiptEndpoints
{
    public static void MapReceipts(this RouteGroupBuilder api)
    {
        var suppliers = api.MapGroup("/suppliers").RequireAuthorization("staff");
        suppliers.MapGet("", (WarehouseDbContext db, CancellationToken ct) =>
            db.Set<Supplier>().OrderBy(x => x.Name).ToListAsync(ct));
        suppliers.MapGet("/{id:long}", async (long id, WarehouseDbContext db, CancellationToken ct) =>
            await db.Set<Supplier>().SingleOrDefaultAsync(s => s.Id == id, ct) ?? throw Missing("nhà cung cấp"));
        suppliers.MapGet("/{id:long}/receipts", (long id, WarehouseDbContext db, CancellationToken ct) =>
            db.Set<Receipt>().Include(r => r.Lines).Where(r => r.SupplierId == id).ToListAsync(ct));
        suppliers.MapPost("", (SupplierInput input, WarehouseDbContext db, CancellationToken ct) => Save(null, input, db, ct));
        suppliers.MapPut("/{id:long}", (long id, SupplierInput input, WarehouseDbContext db, CancellationToken ct) => Save(id, input, db, ct));
        suppliers.MapPatch("/{id:long}/status", async (long id, StatusInput input, WarehouseDbContext db, CancellationToken ct) =>
        {
            var supplier = await db.Set<Supplier>().SingleOrDefaultAsync(x => x.Id == id, ct) ?? throw Missing("nhà cung cấp");
            supplier.Active = input.Value();
            await db.SaveChangesAsync(ct);
            return supplier;
        });
        var receipts = api.MapGroup("/receipts").RequireAuthorization("staff");
        receipts.MapGet("", (WarehouseDbContext db, CancellationToken ct) =>
            db.Set<Receipt>().AsNoTracking().Include(r => r.Lines).OrderByDescending(r => r.Id).ToListAsync(ct));
        receipts.MapGet("/{id:long}", async (long id, WarehouseDbContext db, CancellationToken ct) =>
            await db.Set<Receipt>().Include(r => r.Lines).SingleOrDefaultAsync(r => r.Id == id, ct) ?? throw Missing("phiếu nhập"));
        receipts.MapPost("", Create).RequireAuthorization("clerk");
        receipts.MapPost("/{id:long}/approve", (long id, WarehouseDbContext db, ClaimsPrincipal actor, CancellationToken ct) =>
            Decide(id, db, actor.Actor(), null, ct)).RequireAuthorization("manager");
        receipts.MapPost("/{id:long}/reject", (long id, Decision input, WarehouseDbContext db, ClaimsPrincipal actor, CancellationToken ct) =>
            Decide(id, db, actor.Actor(), Text(input.Reason, "lý do từ chối", 500), ct)).RequireAuthorization("manager");
    }

    static async Task<Supplier> Save(long? id, SupplierInput input, WarehouseDbContext db, CancellationToken ct)
    {
        var row = id == null ? new Supplier() : await db.Set<Supplier>().SingleOrDefaultAsync(s => s.Id == id, ct) ?? throw Missing("nhà cung cấp");
        row.Name = Text(input.Name, "nhà cung cấp");
        row.Phone = Optional(input.Phone, 20);
        row.Address = Optional(input.Address, 250);
        row.Contact = Optional(input.Contact, 120);
        if (id == null) db.Add(row);
        await db.SaveChangesAsync(ct);
        return row;
    }

    static async Task<IResult> Create(ReceiptInput input, WarehouseDbContext db, ClaimsPrincipal actor, CancellationToken ct)
    {
        if (input.Date == default || input.Date > Today) throw new BusinessError("Ngày nhận hàng không hợp lệ.");
        if (!await db.Set<Supplier>().AnyAsync(s => s.Id == input.SupplierId && s.Active, ct))
            throw new BusinessError("Vui lòng chọn nhà cung cấp đang hoạt động.");
        var lines = input.Lines ?? [];
        foreach (var l in lines)
        {
            if (l is null || l.Expected < 0 || l.Received < 0 || l.Damaged < 0 || l.Accepted < 0 ||
                (long)l.Accepted + l.Damaged != l.Received || l.Expected == 0 && l.Received == 0)
                throw new BusinessError("Số thực nhận phải bằng tổng số đạt chuẩn và số lỗi. Kiểm tra các số lượng đã nhập.");
            l.ReceiptId = 0;
            l.Sku = Text(l.Sku, "SKU", 32);
        }
        var note = Optional(input.Note);
        if (lines.Any(l => l.Damaged > 0 || l.Received != l.Expected) && note == null)
            throw new BusinessError("Cần ghi nguyên nhân giao lệch hoặc hàng lỗi.");
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockItems(db, lines.Select(l => l.Sku), ct);
        var row = new Receipt {
            SupplierId = input.SupplierId, Date = input.Date, Reference = Text(input.Reference, "số chứng từ"),
            Title = Optional(input.Title, 250) ?? "Phiếu nhập kho", Note = note, Quarantine = Optional(input.Quarantine, 250),
            Lines = lines, CreatedBy = actor.Actor()
        };
        db.Add(row);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Created($"/api/receipts/{row.Id}", row);
    }

    static async Task<Receipt> Decide(long id, WarehouseDbContext db, long actor, string? reason, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM receipts WHERE id = {id} FOR UPDATE", ct);
        var row = await db.Set<Receipt>().Include(r => r.Lines).SingleOrDefaultAsync(r => r.Id == id, ct) ?? throw Missing("phiếu nhập");
        Review(row.Status, row.CreatedBy, actor);
        if (reason == null)
        {
            var items = await LockItems(db, row.Lines.Select(l => l.Sku), ct);
            foreach (var line in row.Lines)
            {
                var item = items[line.Sku];
                item.Damaged = checked(item.Damaged + line.Damaged);
                if (line.Accepted != 0) db.Add(StockMovement.Apply(item, line.Accepted, "receipt", $"PN-{row.Id:D4}", actor));
            }
        }
        row.Status = reason == null ? "APPROVED" : "REJECTED";
        row.DecisionReason = reason;
        row.ReviewedAt = DateTimeOffset.UtcNow;
        row.ReviewedBy = actor;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return row;
    }
}
