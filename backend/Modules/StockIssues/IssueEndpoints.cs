using System.Security.Claims;
using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.StockIssues;

public static class IssueEndpoints
{
    /// <summary>Gọi trên nhóm <c>/api</c> đã yêu cầu xác thực JWT.</summary>
    public static IEndpointRouteBuilder MapIssueEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapPost("/requests/{requestId:long}/issues",
                async (long requestId, CreateStockIssueRequest body, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                {
                    var issue = await service.CreateAsync(requestId, body, user.ActorId(), ct);
                    return Results.Created($"/api/issues/{issue.Id}", issue);
                })
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        api.MapGet("/issues",
                (string? status, StockIssueService service, CancellationToken ct) => service.ListAsync(status, ct))
            .RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));

        api.MapGet("/issues/{issueId:long}",
                async (long issueId, StockIssueService service, CancellationToken ct) =>
                    await service.GetAsync(issueId, ct) is { } issue
                        ? Results.Ok(issue)
                        : Results.Problem(statusCode: 404, title: "Không tìm thấy phiếu xuất."))
            .RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));

        api.MapPost("/issues/{issueId:long}/approve",
                async (long issueId, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Results.Ok(await service.ApproveAsync(issueId, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/issues/{issueId:long}/reject",
                async (long issueId, ReviewStockIssueRequest body, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Results.Ok(await service.RejectAsync(issueId, body, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/issues/{issueId:long}/request-info",
                async (long issueId, ReviewStockIssueRequest body, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Results.Ok(await service.RequestInfoAsync(issueId, body, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/issues/{issueId:long}/resubmit",
                async (long issueId, CreateStockIssueRequest body, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Results.Ok(await service.ResubmitAsync(issueId, body, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        api.MapPost("/issues/{issueId:long}/complete",
                async (long issueId, CompleteStockIssueRequest body, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Results.Ok(await service.CompleteAsync(issueId, body, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        return api;
    }
}
