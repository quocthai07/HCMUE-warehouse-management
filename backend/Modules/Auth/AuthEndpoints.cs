using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Data;

namespace WarehouseManagement.Modules.Auth;

public static class AuthEndpoints
{
    public static void MapAuthEndpoints(this RouteGroupBuilder api)
    {
        var auth = api.MapGroup("/auth");
        auth.MapPost("/login", LoginAsync).AllowAnonymous().RequireRateLimiting(LoginLimit.Policy);
        auth.MapGet("/me", (HttpContext http) => Results.Ok(http.Features.Get<AuthUser>()!));
        auth.MapPost("/logout", LogoutAsync);
        auth.MapPost("/change-password", async (ChangePasswordRequest body, HttpContext http, UserService users, CancellationToken ct) =>
        {
            await users.ChangePasswordAsync(http.Features.Get<AuthUser>()!.Id, body, ct);
            return Results.NoContent();
        }).RequireRateLimiting(LoginLimit.Policy);
    }

    static async Task<IResult> LoginAsync(LoginRequest body, WarehouseDbContext db,
        PasswordHasher<User> hasher, TokenService tokens, CancellationToken ct)
    {
        var user = await db.Set<User>().AsNoTracking()
            .SingleOrDefaultAsync(u => u.Username == body.Username, ct);
        if (user is null || !user.IsActive || string.IsNullOrEmpty(body.Password) ||
            hasher.VerifyHashedPassword(user, user.PasswordHash, body.Password) == PasswordVerificationResult.Failed)
            return Results.Problem(statusCode: 401, title: "Tên đăng nhập hoặc mật khẩu không đúng.");

        return Results.Ok(tokens.Issue(user));
    }

    static async Task<IResult> LogoutAsync(HttpContext http, WarehouseDbContext db, CancellationToken ct)
    {
        var account = http.Features.Get<AuthUser>()!;
        var version = int.Parse(http.User.FindFirstValue("ver")!);
        await db.Set<User>().Where(u => u.Id == account.Id && u.AuthVersion == version)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.AuthVersion, u => u.AuthVersion + 1), ct);
        return Results.NoContent();
    }
}
