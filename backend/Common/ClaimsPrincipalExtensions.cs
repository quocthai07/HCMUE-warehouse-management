using System.Security.Claims;

namespace WarehouseManagement.Common;

/// <summary>Đọc người thao tác từ JWT đã xác thực (MapInboundClaims=false, RoleClaimType="role").</summary>
public static class ClaimsPrincipalExtensions
{
    public static long ActorId(this ClaimsPrincipal user) =>
        long.TryParse(user.FindFirstValue("sub"), out var id) && id > 0
            ? id
            : throw new ApiException(401, "Thông tin xác thực không hợp lệ.");

    public static string ActorRole(this ClaimsPrincipal user) =>
        user.FindFirstValue("role") is { } role && !string.IsNullOrWhiteSpace(role)
            ? role
            : throw new ApiException(401, "Thông tin vai trò không hợp lệ.");
}
