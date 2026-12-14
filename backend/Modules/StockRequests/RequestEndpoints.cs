using System.Security.Claims;

namespace WarehouseManagement.Modules.StockRequests;

public static class RequestEndpoints
{
    /// <summary>Gọi trên nhóm <c>/api</c> đã yêu cầu xác thực JWT.</summary>
    public static IEndpointRouteBuilder MapRequestEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapGet("/requests",
                (ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Run(async () => Results.Ok(await service.ListAsync(ActorId(user), ActorRole(user), ct))))
            .RequireAuthorization(p => p.RequireRole("REQUESTER", "CLERK", "MANAGER"));

        api.MapPost("/requests",
                (CreateStockRequestRequest body, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Run(async () =>
                    {
                        var created = await service.CreateAsync(body, ActorId(user), ct);
                        return Results.Created($"/api/requests/{created.Id}", created);
                    }))
            .RequireAuthorization(p => p.RequireRole("REQUESTER"));

        api.MapGet("/requests/{requestId:long}",
                (long requestId, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Run(async () =>
                        await service.GetAsync(requestId, ActorId(user), ActorRole(user), ct) is { } request
                            ? Results.Ok(request)
                            : Problem(new StockRequestException(404, "Không tìm thấy đề xuất."))))
            .RequireAuthorization(p => p.RequireRole("REQUESTER", "CLERK", "MANAGER"));

        api.MapPost("/requests/{requestId:long}/approve",
                (long requestId, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Run(async () => Results.Ok(await service.ApproveAsync(requestId, ActorId(user), ct))))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/requests/{requestId:long}/reject",
                (long requestId, RejectStockRequestRequest body, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Run(async () => Results.Ok(await service.RejectAsync(requestId, body, ActorId(user), ct))))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        return api;
    }

    // Lấy ID và role trực tiếp từ JWT đã xác thực (cấu hình MapInboundClaims=false, RoleClaimType="role").
    static long ActorId(ClaimsPrincipal user)
    {
        var raw = user.FindFirstValue("sub");
        if (!long.TryParse(raw, out var id) || id <= 0)
            throw new StockRequestException(401, "Thông tin xác thực không hợp lệ.");
        return id;
    }

    static string ActorRole(ClaimsPrincipal user)
    {
        var role = user.FindFirstValue("role") ?? user.FindFirstValue(ClaimTypes.Role);
        if (string.IsNullOrWhiteSpace(role))
            throw new StockRequestException(401, "Thông tin vai trò không hợp lệ.");
        return role;
    }

    static async Task<IResult> Run(Func<Task<IResult>> action)
    {
        try
        {
            return await action();
        }
        catch (StockRequestException e)
        {
            return Problem(e);
        }
    }

    static IResult Problem(StockRequestException e)
    {
        var extensions = new Dictionary<string, object?>();
        if (e.Code is not null) extensions["code"] = e.Code;
        if (e.Items is not null) extensions["items"] = e.Items;
        return Results.Problem(statusCode: e.Status, title: e.Message, extensions: extensions);
    }
}