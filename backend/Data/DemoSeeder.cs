using System.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockRequests;

namespace WarehouseManagement.Data;

public sealed class DemoSeeder(WarehouseDbContext db, StockService stock, PasswordHasher<User> hasher, IConfiguration configuration)
{
    public async Task RunAsync(string mode)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
        // Two seed commands against the same new database must make a single opening balance.
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(1464421976)");
        if (await db.Set<User>().AnyAsync() || await db.Set<Category>().AnyAsync())
        {
            Console.WriteLine("CSDL đã có dữ liệu. Muốn nạp lại từ đầu, hãy dùng CSDL thử mới.");
            return;
        }
        var password = configuration["Demo:Password"];
        if (string.IsNullOrWhiteSpace(password))
            throw new InvalidOperationException("Thiếu Demo__Password để tạo tài khoản mẫu.");

        var requester = new User { Username = "demo_yeucau", FullName = "Người yêu cầu", Department = "CLB HCMUE" };
        var clerk = new WarehouseClerk { Username = "demo_thukho", FullName = "Thủ kho", Department = "Kho", Area = "Kho quà", Shift = "Ngày" };
        var manager = new WarehouseManager { Username = "demo_quanly", FullName = "Quản lý", Department = "Kho", ApprovalLevel = "Quản lý" };
        foreach (var user in new User[] { requester, clerk, manager })
        {
            user.PasswordHash = hasher.HashPassword(user, password);
            db.Add(user);
        }

        var mug = new Item { Sku = "LY-SU", Name = "Ly sứ HCMUE", Category = new Category { Name = "Đồ uống" },
            Unit = "Cái", OnHand = 10, MinimumStock = 3 };
        var notebook = new Item { Sku = "SO-TAY", Name = "Sổ tay HCMUE", Category = new Category { Name = "Văn phòng phẩm" },
            Unit = "Quyển", OnHand = 5, MinimumStock = 1 };
        db.AddRange(mug, notebook);
        await db.SaveChangesAsync();
        stock.OpenLedger(manager.Id, [mug, notebook]);
        await db.SaveChangesAsync();

        StockRequest? fixture = null;
        if (mode == "issue-fixture")
        {
            var now = DateTimeOffset.UtcNow;
            fixture = new StockRequest
            {
                RequesterId = requester.Id,
                CreatedById = requester.Id,
                Department = requester.Department,
                Purpose = "Quà hội thảo",
                Receiver = "Nguyễn Minh Anh",
                CreatedAt = now,
                NeededOn = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeBySystemTimeZoneId(now, "Asia/Ho_Chi_Minh").Date).AddDays(1),
                Lines = [new() { Sku = "LY-SU", ItemName = mug.Name, Unit = mug.Unit, Quantity = 7, AvailableAtCreation = mug.Available() }],
            };
            db.Add(fixture);
            await db.SaveChangesAsync(); // sổ biến động cần mã phiếu
            var approval = AuditEvent.For("STOCK_REQUEST", fixture.Id, "APPROVE", manager.Id, StockRequestStatus.Pending, StockRequestStatus.Approved);
            db.Add(approval);
            await stock.ReserveAsync(approval, fixture.Lines.ToDictionary(l => l.Sku, l => l.Quantity), CancellationToken.None);
            fixture.Approve(manager.Id, now);
            await db.SaveChangesAsync();
        }
        await tx.CommitAsync();
        Console.WriteLine(fixture is null ? "Đã nạp tồn đầu kỳ." :
            $"Đã nạp BM02 DX-{fixture.Id:D4} (requestId={fixture.Id}), giữ 7 ly.");
    }
}
