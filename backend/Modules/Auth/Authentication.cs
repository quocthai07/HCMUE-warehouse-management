using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using WarehouseManagement.Data;

namespace WarehouseManagement.Modules.Auth;

public sealed class Authentication
{
    const string Issuer = "HCMUE.Warehouse";
    const string Audience = "HCMUE.Warehouse.Web";
    readonly SymmetricSecurityKey key;
    public Authentication(IConfiguration config)
    {
        var secret = Convert.FromBase64String(config["Jwt:Key"] ?? throw new InvalidOperationException("Missing Jwt__Key"));
        if (secret.Length < 32) throw new InvalidOperationException("Jwt__Key must contain at least 32 random bytes, encoded as Base64.");
        key = new SymmetricSecurityKey(secret);
    }

    public string Issue(User user, DateTime expires)
    {
        var claims = new Claim[] {
            new("sub", user.Id.ToString()), new("role", user.GetRole().ToString()),
            new("ver", user.AuthVersion.ToString()), new("jti", Guid.NewGuid().ToString())
        };
        return new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(
            Issuer, Audience, claims, expires: expires,
            signingCredentials: new SigningCredentials(key, SecurityAlgorithms.HmacSha256)));
    }

    public void Configure(JwtBearerOptions options)
    {
        options.MapInboundClaims = false;
        options.TokenValidationParameters = new()
        {
            ValidateIssuer = true, ValidIssuer = Issuer, ValidateAudience = true, ValidAudience = Audience,
            ValidateLifetime = true, ClockSkew = TimeSpan.FromSeconds(15), ValidateIssuerSigningKey = true,
            IssuerSigningKey = key, ValidAlgorithms = [SecurityAlgorithms.HmacSha256], RoleClaimType = "role", NameClaimType = "sub"
        };
        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = async context =>
            {
                var claims = context.Principal!;
                var db = context.HttpContext.RequestServices.GetRequiredService<WarehouseDbContext>();
                if (!long.TryParse(claims.FindFirstValue("sub"), out var id)) { context.Fail("Invalid subject"); return; }
                var user = await db.Set<User>().AsNoTracking().SingleOrDefaultAsync(u => u.Id == id, context.HttpContext.RequestAborted);
                if (user is null || !user.IsActive || user.AuthVersion.ToString() != claims.FindFirstValue("ver")
                    || !claims.IsInRole(user.GetRole().ToString())) context.Fail("Session revoked");
            }
        };
    }
}

public static class AuthenticationSetup
{
    public static void AddWarehouseAuth(this IServiceCollection services, IConfiguration config)
    {
        var auth = new Authentication(config);
        services.AddSingleton(auth);
        services.AddScoped<IPasswordHasher<User>, PasswordHasher<User>>();
        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(auth.Configure);
        services.AddAuthorizationBuilder()
            .AddPolicy("staff", p => p.RequireRole("MANAGER", "CLERK"))
            .AddPolicy("manager", p => p.RequireRole("MANAGER"))
            .AddPolicy("clerk", p => p.RequireRole("CLERK"))
            .AddPolicy("request", p => p.RequireRole("CLERK", "REQUESTER"));
    }
}
