using System.Globalization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

namespace WarehouseManagement.Modules.Auth;

/// <summary>Chặn dò mật khẩu: mỗi địa chỉ được 30 lần gửi trong một phút.</summary>
// shortcut: đếm trong bộ nhớ của một tiến trình; chạy nhiều backend thì chuyển bộ đếm ra proxy.
public static class LoginLimit
{
    public const string Policy = "login";

    public static void Configure(RateLimiterOptions options)
    {
        options.AddPolicy(Policy, http => RateLimitPartition.GetFixedWindowLimiter(
            http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1) }));
        options.OnRejected = async (context, _) =>
        {
            var wait = context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var left) ? Math.Max(1, (int)Math.Ceiling(left.TotalSeconds)) : 60;
            context.HttpContext.Response.Headers.RetryAfter = wait.ToString(CultureInfo.InvariantCulture);
            await Results.Problem(statusCode: 429, title: $"Đăng nhập quá nhiều lần. Vui lòng thử lại sau {wait} giây.")
                .ExecuteAsync(context.HttpContext);
        };
    }
}
