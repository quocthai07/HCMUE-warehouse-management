using System.Security.Claims;
using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.StockRequests;

public static class RequestEndpoints
{
    /// <summary>Gọi trên nhóm <c>/api</c> đã yêu cầu xác thực JWT và gắn <see cref="ApiErrors.HandleAsync"/>.</summary>
    public static IEndpointRouteBuilder MapRequestEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapGet("/requests",
                async (ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Results.Ok(await service.ListAsync(ActorId(user), ActorRole(user), ct)))
            .RequireAuthorization(p => p.RequireRole("REQUESTER", "CLERK", "MANAGER"));

        api.MapPost("/requests",
                async (CreateStockRequestRequest body, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                {
                    var created = await service.CreateAsync(body, ActorId(user), ct);
                    return Results.Created($"/api/requests/{created.Id}", created);
                })
            .RequireAuthorization(p => p.RequireRole("REQUESTER"));

        api.MapGet("/requests/{requestId:long}",
                async (long requestId, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    await service.GetAsync(requestId, ActorId(user), ActorRole(user), ct) is { } request
                        ? Results.Ok(request)
                        : Results.Problem(statusCode: 404, title: "Không tìm thấy đề xuất."))
            .RequireAuthorization(p => p.RequireRole("REQUESTER", "CLERK", "MANAGER"));

        api.MapPost("/requests/{requestId:long}/approve",
                async (long requestId, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Results.Ok(await service.ApproveAsync(requestId, ActorId(user), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/requests/{requestId:long}/reject",
                async (long requestId, RejectStockRequestRequest body, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Results.Ok(await service.RejectAsync(requestId, body, ActorId(user), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        return api;
    }

    // Lấy ID và role trực tiếp từ JWT đã xác thực (cấu hình MapInboundClaims=false, RoleClaimType="role").
    static long ActorId(ClaimsPrincipal user)
    {
        var raw = user.FindFirstValue("sub");
        if (!long.TryParse(raw, out var id) || id <= 0)
            throw new ApiException(401, "Thông tin xác thực không hợp lệ.");
        return id;
    }

    static string ActorRole(ClaimsPrincipal user)
    {
        var role = user.FindFirstValue("role");
        if (string.IsNullOrWhiteSpace(role))
            throw new ApiException(401, "Thông tin vai trò không hợp lệ.");
        return role;
    }
}
