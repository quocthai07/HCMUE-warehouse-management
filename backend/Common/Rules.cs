using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Inventory;

namespace WarehouseManagement.Common;

public sealed class BusinessError(string message, int status = 400, string? code = null, object? items = null) : Exception(message)
{
    public IResult Result() => Results.Problem(statusCode: status, title: Message,
        extensions: new Dictionary<string, object?> { ["code"] = code, ["items"] = items });
}

public static class Rules
{
    public static long Actor(this ClaimsPrincipal user) => long.Parse(user.FindFirstValue("sub")!);
    public static DateOnly Today => Day(DateTimeOffset.UtcNow);
    public static DateOnly Day(DateTimeOffset value) => DateOnly.FromDateTime(value.UtcDateTime.AddHours(7));
    public static string Text(string? input, string field, int max = 120)
    {
        var value = Optional(input, max);
        return value ?? throw new BusinessError($"Cần nhập {field}.");
    }
    public static string? Optional(string? input, int max = 500)
    {
        var value = input?.Trim();
        if (value?.Length > max || value?.Contains('\0') == true)
            throw new BusinessError($"Nội dung không hợp lệ hoặc dài quá {max} ký tự.");
        return string.IsNullOrEmpty(value) ? null : value;
    }

    public static BusinessError Missing(string name) => new($"Không tìm thấy {name}.", 404);
    public static BusinessError Conflict(string message) => new(message, 409, "INVALID_STATE");

    public static void Review(string status, long author, long actor)
    {
        if (status != "PENDING") throw Conflict("Phiếu đã được xử lý.");
        if (author == actor) throw new BusinessError("Không được tự duyệt phiếu mình lập.", 403);
    }

    public static async Task<Dictionary<string, Item>> LockItems(WarehouseDbContext db,
        IEnumerable<string?> source, CancellationToken ct, bool requireActive = true)
    {
        var skus = source.Select(s => Text(s, "SKU", 32)).ToArray();
        if (skus.Length is 0 or > 500 || skus.Distinct().Count() != skus.Length)
            throw new BusinessError("Phiếu cần từ 1 đến 500 mã SKU khác nhau.");
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM items WHERE sku = ANY({skus}) ORDER BY sku FOR UPDATE", ct);
        var items = await db.Set<Item>().Where(i => skus.Contains(i.Sku)).ToDictionaryAsync(i => i.Sku, ct);
        foreach (var sku in skus)
            if (!items.TryGetValue(sku, out var item) || requireActive && !item.Active)
                throw new BusinessError($"Mặt hàng {sku} không tồn tại hoặc đã ngừng dùng.");
        return items;
    }
}
