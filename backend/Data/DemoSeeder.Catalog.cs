using System.Text.Json;
using System.Text.Json.Serialization;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockReceipts;

namespace WarehouseManagement.Data;

public sealed partial class DemoSeeder
{
    sealed record SeedData(string OpenedBy, int DaysAgo, SeedUser[] Users, SeedSupplier[] Suppliers,
        SeedItem[] Items, SeedEvent[] Events);

    sealed record SeedUser(string Username, string FullName, string Department, string Role,
        string? Area = null, string? Shift = null, string? ApprovalLevel = null, bool IsActive = true);

    sealed record SeedSupplier(string Name, string ContactName, string? Phone = null, string? Address = null);

    sealed record SeedItem(string Sku, string Name, string Category, string Unit, int Opening,
        int MinimumStock, string? Specification = null, bool IsActive = true);

    static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        AllowOutOfOrderMetadataProperties = true,
        AllowDuplicateProperties = false,
        RespectRequiredConstructorParameters = true,
        RespectNullableAnnotations = true,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
    };

    static async Task<SeedData> ReadAsync(string mode)
    {
        if (mode is not ("clean" or "issue-fixture" or "demo"))
            throw new ArgumentException("SEED_MODE phải là clean, issue-fixture hoặc demo.");

        var path = Path.Combine(AppContext.BaseDirectory, "Data", "Seeds", $"{mode}.json");
        await using var file = File.OpenRead(path);
        var seed = await JsonSerializer.DeserializeAsync<SeedData>(file, JsonOptions);
        if (seed is null || seed.DaysAgo < 0 || seed.Items.Length == 0 || seed.Users.Length == 0)
            throw new InvalidDataException($"Thiếu dữ liệu mở sổ hoặc daysAgo không hợp lệ trong {mode}.json.");
        return seed;
    }

    User CreateUser(SeedUser row, string password)
    {
        User user = row.Role switch
        {
            "REQUESTER" => new User(),
            "CLERK" when row.Area != null && row.Shift != null =>
                new WarehouseClerk { Area = row.Area, Shift = row.Shift },
            "MANAGER" when row.ApprovalLevel != null => new WarehouseManager { ApprovalLevel = row.ApprovalLevel },
            _ => throw new InvalidDataException($"Vai trò hoặc hồ sơ không hợp lệ cho {row.Username}."),
        };
        user.Username = row.Username;
        user.FullName = row.FullName;
        user.Department = row.Department;
        user.IsActive = row.IsActive;
        user.PasswordHash = hasher.HashPassword(user, password);
        return user;
    }

    async Task SeedAsync(SeedData seed, string password)
    {
        var now = DateTimeOffset.UtcNow;
        var opening = now.AddTicks(-(now.Ticks % 10)).AddDays(-seed.DaysAgo);
        var users = seed.Users.ToDictionary(u => u.Username, u => CreateUser(u, password));
        if (users.GetValueOrDefault(seed.OpenedBy) is not WarehouseManager { IsActive: true } manager)
            throw new InvalidDataException("Người mở sổ phải là quản lý đang hoạt động.");

        var suppliers = seed.Suppliers.ToDictionary(s => s.Name, s => new Supplier
        {
            Name = s.Name, ContactName = s.ContactName, Phone = s.Phone, Address = s.Address,
        });
        var categories = seed.Items.Select(i => i.Category).Distinct().ToDictionary(name => name, name => new Category { Name = name });
        var items = seed.Items.Select(i => new Item
        {
            Sku = i.Sku, Name = i.Name, Category = categories[i.Category], Unit = i.Unit,
            Specification = i.Specification, MinimumStock = i.MinimumStock, OnHand = i.Opening, IsActive = i.IsActive,
        }).ToArray();

        db.AddRange(users.Values);
        db.AddRange(suppliers.Values);
        db.AddRange(items);
        await db.SaveChangesAsync();
        stock.OpenLedger(manager.Id, items, opening);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        await ReplayAsync(seed.Events, opening, now, users, suppliers);
    }
}
