using System.Security.Claims;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using static WarehouseManagement.Common.Rules;

namespace WarehouseManagement.Modules.Auth;

public record LoginInput(string? Username, string? Password);
public record PasswordInput(string? CurrentPassword, string? NewPassword);
public record AccountInput(string? Username, string? Name, string? Department, string? Role, string? Password, string? Phone);
public record RoleInput(string? Role);
public record AccountDto(long Id, string Username, string Name, string Department, string? Phone, string Role, bool Active);

public static class AuthEndpoints
{
    public static AccountDto Dto(User u) => new(u.Id, u.Username, u.FullName, u.Department, u.Phone, u.GetRole().ToString(), u.IsActive);
    static string Password(string? value) => value?.Length is >= 10 and <= 128 && !string.IsNullOrWhiteSpace(value)
        ? value : throw new BusinessError("Mật khẩu cần 10–128 ký tự.");
    static string Role(string? value) => value?.ToUpperInvariant() switch
    {
        "REQUESTER" => "REQUESTER", "CLERK" => "CLERK", "MANAGER" => "MANAGER",
        _ => throw new BusinessError("Vai trò không hợp lệ.")
    };
    static void Assign(User user, AccountInput input)
    {
        var username = Text(input.Username, "tên đăng nhập", 40).ToLowerInvariant();
        if (!Regex.IsMatch(username, "^[a-z0-9._-]{3,40}$")) throw new BusinessError("Tên đăng nhập không hợp lệ.");
        user.Username = username;
        user.FullName = Text(input.Name, "họ tên");
        user.Department = Text(input.Department, "bộ phận");
        user.Phone = Optional(input.Phone, 20);
    }

    public static async Task BootstrapAsync(WarehouseDbContext db, IServiceProvider services, IConfiguration config)
    {
        if (await db.Set<User>().AnyAsync() || config["Bootstrap:Password"] is not string password) return;
        var admin = new WarehouseManager { Username = "quanly", FullName = "Quản lý kho", Department = "Kho HCMUE" };
        admin.PasswordHash = services.GetRequiredService<IPasswordHasher<User>>().HashPassword(admin, Password(password));
        db.Add(admin);
        await db.SaveChangesAsync();
    }

    public static async Task<IResult> Login(LoginInput input, WarehouseDbContext db, Authentication auth, IPasswordHasher<User> hasher, CancellationToken ct)
    {
        var name = input.Username?.Trim().ToLowerInvariant();
        var user = await db.Set<User>().AsNoTracking().SingleOrDefaultAsync(u => u.Username == name, ct);
        if (user is null || !user.IsActive || input.Password is not { Length: > 0 and <= 128 } ||
            hasher.VerifyHashedPassword(user, user.PasswordHash, input.Password) == PasswordVerificationResult.Failed)
            throw new BusinessError("Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản bị khóa.", 401);
        var expiresAt = DateTime.UtcNow.AddHours(2);
        return Results.Ok(new { accessToken = auth.Issue(user, expiresAt), expiresAt, user = Dto(user) });
    }

    public static void MapAccounts(this RouteGroupBuilder api)
    {
        api.MapGet("/auth/me", async (ClaimsPrincipal actor, WarehouseDbContext db, CancellationToken ct) =>
            Dto(await db.Set<User>().SingleAsync(u => u.Id == actor.Actor(), ct)));
        api.MapPost("/auth/logout", async (ClaimsPrincipal actor, WarehouseDbContext db, CancellationToken ct) =>
        {
            await db.Set<User>().Where(u => u.Id == actor.Actor()).ExecuteUpdateAsync(s => s.SetProperty(u => u.AuthVersion, u => u.AuthVersion + 1), ct);
            return Results.NoContent();
        });
        api.MapPut("/auth/change-password", async (PasswordInput input, ClaimsPrincipal actor, WarehouseDbContext db,
            IPasswordHasher<User> hasher, CancellationToken ct) =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var user = await LockUser(db, actor.Actor(), ct);
            if (input.CurrentPassword is not { Length: > 0 and <= 128 } || hasher.VerifyHashedPassword(user, user.PasswordHash, input.CurrentPassword) == PasswordVerificationResult.Failed)
                throw new BusinessError("Mật khẩu hiện tại chưa đúng.");
            user.PasswordHash = hasher.HashPassword(user, Password(input.NewPassword));
            user.AuthVersion++;
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return Results.NoContent();
        });

        var users = api.MapGroup("/users").RequireAuthorization("manager");
        users.MapGet("", async (WarehouseDbContext db, CancellationToken ct) =>
            (await db.Set<User>().AsNoTracking().OrderBy(u => u.Id).ToListAsync(ct)).Select(Dto));
        api.MapGet("/requesters", async (WarehouseDbContext db, CancellationToken ct) =>
            await db.Set<User>().Where(u => u.IsActive && !(u is WarehouseManager) && !(u is WarehouseClerk))
                .Select(u => new { u.Id, Name = u.FullName, u.Department, Role = "REQUESTER", Active = true }).ToListAsync(ct))
            .RequireAuthorization("clerk");
        users.MapGet("/{id:long}", async (long id, WarehouseDbContext db, CancellationToken ct) =>
            Dto(await db.Set<User>().AsNoTracking().SingleOrDefaultAsync(u => u.Id == id, ct) ?? throw Missing("tài khoản")));
        users.MapPost("", async (AccountInput input, WarehouseDbContext db, IPasswordHasher<User> hasher, CancellationToken ct) =>
        {
            User user = Role(input.Role) switch { "CLERK" => new WarehouseClerk(), "MANAGER" => new WarehouseManager(), _ => new User() };
            Assign(user, input);
            user.PasswordHash = hasher.HashPassword(user, Password(input.Password));
            db.Add(user);
            await db.SaveChangesAsync(ct);
            return Results.Created($"/api/users/{user.Id}", Dto(user));
        });
        users.MapPut("/{id:long}", (long id, AccountInput input, ClaimsPrincipal user, WarehouseDbContext db, CancellationToken ct) =>
            Update(id, user.Actor(), db, input, input.Role, null, ct));
        users.MapPatch("/{id:long}/role", (long id, RoleInput input, ClaimsPrincipal user, WarehouseDbContext db, CancellationToken ct) =>
            Update(id, user.Actor(), db, null, Role(input.Role), null, ct));
        users.MapPatch("/{id:long}/status", (long id, StatusInput input, ClaimsPrincipal user, WarehouseDbContext db, CancellationToken ct) =>
            Update(id, user.Actor(), db, null, null, input.Value(), ct));
    }

    static async Task<User> LockUser(WarehouseDbContext db, long id, CancellationToken ct)
    {
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM users WHERE id = {id} FOR UPDATE", ct);
        return await db.Set<User>().SingleOrDefaultAsync(x => x.Id == id, ct) ?? throw Missing("tài khoản");
    }

    static async Task<AccountDto> Update(long id, long actor, WarehouseDbContext db, AccountInput? input, string? role, bool? active, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlRawAsync("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE", ct);
        var user = await LockUser(db, id, ct);
        var nextRole = role == null ? user.GetRole().ToString() : Role(role);
        var changed = nextRole != user.GetRole().ToString();
        if (id == actor && (changed || active == false)) throw Conflict("Không thể tự khóa hoặc đổi vai trò của chính mình.");
        if (user is WarehouseManager && user.IsActive && (changed || active == false) &&
            !await db.Set<WarehouseManager>().AnyAsync(u => u.Id != id && u.IsActive, ct))
            throw Conflict("Cần duy trì ít nhất một quản lý đang hoạt động.");
        if (input != null) Assign(user, input);
        if (changed || active != null && user.IsActive != active) user.AuthVersion++;
        user.IsActive = active ?? user.IsActive;
        await db.SaveChangesAsync(ct);
        if (changed)
        {
            // TPT: thay hồ sơ con dưới khóa, giữ nguyên users.id và toàn bộ lịch sử.
            await db.Database.ExecuteSqlAsync($"DELETE FROM warehouse_managers WHERE id = {id}", ct);
            await db.Database.ExecuteSqlAsync($"DELETE FROM warehouse_clerks WHERE id = {id}", ct);
            if (nextRole == "MANAGER") await db.Database.ExecuteSqlAsync($"INSERT INTO warehouse_managers(id, approval_level, approval_limit) VALUES ({id}, '', 0)", ct);
            if (nextRole == "CLERK") await db.Database.ExecuteSqlAsync($"INSERT INTO warehouse_clerks(id, area, shift) VALUES ({id}, '', '')", ct);
        }
        await tx.CommitAsync(ct);
        return Dto(user) with { Role = nextRole };
    }
}
