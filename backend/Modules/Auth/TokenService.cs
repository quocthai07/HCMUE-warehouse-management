using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using WarehouseManagement.Data;

namespace WarehouseManagement.Modules.Auth;

public sealed class TokenService(JwtOptions jwt)
{
    public LoginResponse Issue(User user)
    {
        var now = DateTime.UtcNow;
        var account = AuthUser.From(user);
        var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = jwt.Issuer,
            Audience = jwt.Audience,
            IssuedAt = now,
            NotBefore = now,
            Expires = now.Add(JwtOptions.Lifetime),
            SigningCredentials = new SigningCredentials(jwt.SigningKey, SecurityAlgorithms.HmacSha256),
            Claims = new Dictionary<string, object>
            {
                ["sub"] = user.Id.ToString(CultureInfo.InvariantCulture),
                ["role"] = account.Role,
                ["ver"] = user.AuthVersion,
                ["jti"] = Guid.NewGuid().ToString("N"),
            },
        });
        return new LoginResponse(token, "Bearer", (int)JwtOptions.Lifetime.TotalSeconds, account);
    }

    public static void ConfigureBearer(JwtBearerOptions bearer, JwtOptions jwt)
    {
        bearer.MapInboundClaims = false;
        bearer.IncludeErrorDetails = false;
        bearer.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = jwt.SigningKey,
            ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
            ValidateIssuer = true,
            ValidIssuer = jwt.Issuer,
            ValidateAudience = true,
            ValidAudience = jwt.Audience,
            IgnoreTrailingSlashWhenValidatingAudience = false,
            ValidateLifetime = true,
            ClockSkew = TimeSpan.Zero,
            RoleClaimType = "role",
        };
        bearer.Events.OnTokenValidated = ValidateAccountAsync;
    }

    static async Task ValidateAccountAsync(TokenValidatedContext context)
    {
        var principal = context.Principal!;
        if (long.TryParse(principal.FindFirstValue("sub"), out var id) &&
            int.TryParse(principal.FindFirstValue("ver"), out var version))
        {
            var db = context.HttpContext.RequestServices.GetRequiredService<WarehouseDbContext>();
            var account = await db.Set<User>().AsNoTracking()
                .Where(u => u.Id == id && u.IsActive && u.AuthVersion == version)
                .Select(u => new AuthUser(u.Id, u.Username, u is WarehouseManager ? "MANAGER" :
                    u is WarehouseClerk ? "CLERK" : "REQUESTER", u.FullName))
                .SingleOrDefaultAsync(context.HttpContext.RequestAborted);
            if (account is not null && principal.FindFirstValue("role") == account.Role)
            {
                context.HttpContext.Features.Set(account);
                return;
            }
        }
        context.Fail("Phiên đăng nhập không còn hiệu lực.");
    }
}
