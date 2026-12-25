using System.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Storage;
using WarehouseManagement.Common;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockReceipts;
using WarehouseManagement.Modules.StockRequests;

namespace WarehouseManagement.Data;

public sealed partial class DemoSeeder(WarehouseDbContext db, StockService stock, StockRequestService requests,
    StockReceiptService receipts, PasswordHasher<User> hasher, IConfiguration configuration)
{
    // Kiểm tra trước MigrateAsync. Một kho đã có bảng nhưng chưa nhập hàng vẫn là kho đã khởi tạo.
    public async Task InitializeAsync(bool migrateExisting)
    {
        var creator = db.GetService<IRelationalDatabaseCreator>();
        if (await creator.ExistsAsync() && await creator.HasTablesAsync())
        {
            if (migrateExisting) await db.Database.MigrateAsync();
            return;
        }

        var mode = configuration["SEED_MODE"] ?? "demo";
        var seed = await ReadAsync(mode);
        var password = DemoPassword();
        await db.Database.MigrateAsync();
        await LoadAsync(mode, seed, password);
    }

    // Lệnh thủ công dành cho CSDL thử đã migrate nhưng chưa có dữ liệu.
    public Task RunAsync(string mode) => LoadAsync(mode);

    string DemoPassword() => !string.IsNullOrWhiteSpace(configuration["Demo:Password"])
        ? configuration["Demo:Password"]!
        : throw new InvalidOperationException("Thiếu Demo__Password để tạo tài khoản mẫu.");

    async Task LoadAsync(string mode, SeedData? seed = null, string? password = null)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
        // Hai tiến trình cùng khởi tạo chỉ được mở sổ một lần.
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(1464421976)");
        if (await db.Set<User>().AnyAsync() || await db.Set<Category>().AnyAsync()
            || await db.Set<Supplier>().AnyAsync() || await db.Set<AuditEvent>().AnyAsync())
        {
            Console.WriteLine("CSDL đã có dữ liệu. Bỏ qua bước nạp dữ liệu mẫu.");
            return;
        }

        seed ??= await ReadAsync(mode);
        await SeedAsync(seed, password ?? DemoPassword());
        await tx.CommitAsync();
        Console.WriteLine($"Đã nạp {mode}.json ({seed.Users.Length} tài khoản, {seed.Items.Length} mặt hàng).");
        if (mode == "issue-fixture")
            Console.WriteLine($"requestId={await db.Set<StockRequest>().Select(r => r.Id).SingleAsync()}");
    }
}
