using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.Stocktakes;

public static class StocktakeEndpoints
{
    /// <summary>Gọi trên nhóm <c>/api</c> đã yêu cầu xác thực JWT và gắn <see cref="ApiErrors.HandleAsync"/>.</summary>
    public static IEndpointRouteBuilder MapStocktakeEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapGet("/stocktakes",
                (string? status, [AsParameters] Paging paging, StocktakeService service, CancellationToken ct) =>
                    service.ListAsync(status, paging, ct))
            .RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));

        api.MapGet("/stocktakes/{stocktakeId:long}",
                async (long stocktakeId, StocktakeService service, CancellationToken ct) =>
                    await service.GetAsync(stocktakeId, ct) is { } stocktake
                        ? Results.Ok(stocktake)
                        : Results.Problem(statusCode: 404, title: "Không tìm thấy biên bản kiểm kê."))
            .RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));

        api.MapPost("/stocktakes",
                async (CreateStocktakeRequest body, ClaimsPrincipal user, StocktakeService service, CancellationToken ct) =>
                {
                    var created = await service.CreateAsync(body, user.ActorId(), ct);
                    return Results.Created($"/api/stocktakes/{created.Id}", created);
                })
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        api.MapPost("/stocktakes/{stocktakeId:long}/submit",
                async (long stocktakeId, SubmitStocktakeRequest body, [FromHeader(Name = "If-Match")] string? ifMatch,
                    ClaimsPrincipal user, StocktakeService service, CancellationToken ct) =>
                    Results.Ok(await service.SubmitAsync(stocktakeId, body, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        api.MapPost("/stocktakes/{stocktakeId:long}/recount",
                async (long stocktakeId, ReviewStocktakeRequest body, [FromHeader(Name = "If-Match")] string? ifMatch,
                    ClaimsPrincipal user, StocktakeService service, CancellationToken ct) =>
                    Results.Ok(await service.RecountAsync(stocktakeId, body, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        api.MapPost("/stocktakes/{stocktakeId:long}/approve",
                async (long stocktakeId, [FromHeader(Name = "If-Match")] string? ifMatch,
                    ClaimsPrincipal user, StocktakeService service, CancellationToken ct) =>
                    Results.Ok(await service.ApproveAsync(stocktakeId, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/stocktakes/{stocktakeId:long}/reject",
                async (long stocktakeId, ReviewStocktakeRequest body, [FromHeader(Name = "If-Match")] string? ifMatch,
                    ClaimsPrincipal user, StocktakeService service, CancellationToken ct) =>
                    Results.Ok(await service.RejectAsync(stocktakeId, body, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/stocktakes/{stocktakeId:long}/request-info",
                async (long stocktakeId, ReviewStocktakeRequest body, [FromHeader(Name = "If-Match")] string? ifMatch,
                    ClaimsPrincipal user, StocktakeService service, CancellationToken ct) =>
                    Results.Ok(await service.RequestInfoAsync(stocktakeId, body, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        return api;
    }
}
