using System.Data;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockRequests;

// Invoked by verify-demo.py on its own freshly seeded database.
var options = new DbContextOptionsBuilder<WarehouseDbContext>()
    .UseNpgsql(Environment.GetEnvironmentVariable("ConnectionStrings__DefaultConnection")).Options;
await using var first = new WarehouseDbContext(options);
var requester = await first.Set<User>().SingleAsync(u => u.Username == "demo_yeucau");
var manager = await first.Set<User>().SingleAsync(u => u.Username == "demo_quanly");
var now = DateTimeOffset.UtcNow;
var a = Request([new() { Sku = "LY-SU", ItemName = "Ly sứ HCMUE", Unit = "Cái", Quantity = 7, AvailableAtCreation = 10 }]);
var b = Request([new() { Sku = "SO-TAY", ItemName = "Sổ tay HCMUE", Unit = "Quyển", Quantity = 2, AvailableAtCreation = 5 },
                 new() { Sku = "LY-SU", ItemName = "Ly sứ HCMUE", Unit = "Cái", Quantity = 7, AvailableAtCreation = 10 }]);
first.AddRange(a, b);
await first.SaveChangesAsync();

await using var tx = await first.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
await first.Database.ExecuteSqlAsync($"SELECT id FROM stock_requests WHERE id = {a.Id} FOR UPDATE");
await new StockService(first).ReserveAsync(Approval(a), a.Lines.ToDictionary(l => l.Sku, l => l.Quantity), default);
a.Approve(manager.Id, now);
await first.SaveChangesAsync();

// Start the second approver while A still holds the mug. Once A commits, B must read 3.
var secondLocked = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
var approval = TryApproveBAsync();
await secondLocked.Task.WaitAsync(TimeSpan.FromSeconds(10));
await tx.CommitAsync();
await approval;

await using var check = new WarehouseDbContext(options);
var pending = await check.Set<StockRequest>().Include(r => r.Lines).SingleAsync(r => r.Id == b.Id);
var stock = await new StockService(check).ReadStockAsync(default);
if (pending.Status != StockRequestStatus.Pending || pending.Lines.Single(l => l.Sku == "LY-SU").AvailableAtCreation != 10 ||
    stock.Single(i => i.Sku == "LY-SU") is not { OnHand: 10, Reserved: 7, Available: 3, IsLowStock: false } ||
    stock.Single(i => i.Sku == "SO-TAY") is not { OnHand: 5, Reserved: 0, Available: 5 })
    throw new InvalidOperationException("BM02 thiếu 4 ly phải chờ và giữ 0 sổ.");

async Task TryApproveBAsync()
{
    await using var db = new WarehouseDbContext(options);
    await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
    await db.Database.ExecuteSqlAsync($"SELECT id FROM stock_requests WHERE id = {b.Id} FOR UPDATE");
    var request = await db.Set<StockRequest>().Include(r => r.Lines).SingleAsync(r => r.Id == b.Id);
    secondLocked.SetResult();
    try
    {
        await new StockService(db).ReserveAsync(Approval(request), request.Lines.ToDictionary(l => l.Sku, l => l.Quantity), default);
        throw new InvalidOperationException("Đã giữ vượt tồn.");
    }
    catch (ApiException error) when (error.Code == ErrorCodes.InsufficientStock &&
        error.Items is List<StockShortage> shortages && shortages.SequenceEqual([new StockShortage("LY-SU", 7, 3)]))
    {
        // Even before rollback, all quantities must be untouched for B.
        if (await db.Set<Item>().Where(i => i.Sku == "SO-TAY").Select(i => i.Reserved).SingleAsync() != 0)
            throw new InvalidOperationException("Đã giữ sổ một phần.");
    }
}

AuditEvent Approval(StockRequest request) => AuditEvent.For("STOCK_REQUEST", request.Id, "APPROVE", manager.Id,
    StockRequestStatus.Pending, StockRequestStatus.Approved);

StockRequest Request(List<StockRequestLine> lines) => new()
{
    RequesterId = requester.Id,
    CreatedById = requester.Id,
    Department = requester.Department,
    Receiver = "Nguyễn Minh Anh",
    Purpose = "Quà hội thảo",
    CreatedAt = now,
    NeededOn = DateOnly.FromDateTime(now.AddDays(2).UtcDateTime),
    Lines = lines,
};
