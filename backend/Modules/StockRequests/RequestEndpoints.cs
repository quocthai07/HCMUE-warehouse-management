using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.StockRequests;

public static class RequestEndpoints
{
    /// <summary>Gọi trên nhóm <c>/api</c> đã yêu cầu xác thực JWT và gắn <see cref="ApiErrors.HandleAsync"/>.</summary>
    public static IEndpointRouteBuilder MapRequestEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapGet("/requests",
                async ([AsParameters] Paging paging, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Results.Ok(await service.ListAsync(user.ActorId(), user.ActorRole(), paging, ct)))
            .RequireAuthorization(p => p.RequireRole("REQUESTER", "CLERK", "MANAGER"));

        api.MapPost("/requests",
                async (CreateStockRequestRequest body, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                {
                    var created = await service.CreateAsync(body, user.ActorId(), user.ActorRole(), ct);
                    return Results.Created($"/api/requests/{created.Id}", created);
                })
            .RequireAuthorization(p => p.RequireRole("REQUESTER", "CLERK"));

        api.MapGet("/requests/{requestId:long}",
                async (long requestId, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    await service.GetAsync(requestId, user.ActorId(), user.ActorRole(), ct) is { } request
                        ? Results.Ok(request)
                        : Results.Problem(statusCode: 404, title: "Không tìm thấy đề xuất."))
            .RequireAuthorization(p => p.RequireRole("REQUESTER", "CLERK", "MANAGER"));

        api.MapPost("/requests/{requestId:long}/approve",
                async (long requestId, [FromHeader(Name = "If-Match")] string? ifMatch, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Results.Ok(await service.ApproveAsync(requestId, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/requests/{requestId:long}/reject",
                async (long requestId, RejectStockRequestRequest body, [FromHeader(Name = "If-Match")] string? ifMatch, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Results.Ok(await service.RejectAsync(requestId, body, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/requests/{requestId:long}/request-info",
                async (long requestId, RejectStockRequestRequest body, [FromHeader(Name = "If-Match")] string? ifMatch, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Results.Ok(await service.RequestInfoAsync(requestId, body, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/requests/{requestId:long}/resubmit",
                async (long requestId, ResubmitStockRequestRequest body, [FromHeader(Name = "If-Match")] string? ifMatch, ClaimsPrincipal user, StockRequestService service, CancellationToken ct) =>
                    Results.Ok(await service.ResubmitAsync(requestId, body, ifMatch, user.ActorId(), user.ActorRole(), ct)))
            .RequireAuthorization(p => p.RequireRole("REQUESTER", "CLERK"));

        return api;
    }
}
