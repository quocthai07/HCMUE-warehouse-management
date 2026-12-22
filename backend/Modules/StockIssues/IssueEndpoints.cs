using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.StockIssues;

public static class IssueEndpoints
{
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
                (string? status, [AsParameters] Paging paging, StockIssueService service, CancellationToken ct) => service.ListAsync(status, paging, ct))
            .RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));

        api.MapGet("/issues/{issueId:long}",
                async (long issueId, StockIssueService service, CancellationToken ct) =>
                    await service.GetAsync(issueId, ct) is { } issue
                        ? Results.Ok(issue)
                        : Results.Problem(statusCode: 404, title: "Không tìm thấy phiếu xuất."))
            .RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));

        api.MapPost("/issues/{issueId:long}/approve",
                async (long issueId, [FromHeader(Name = "If-Match")] string? ifMatch, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Results.Ok(await service.ApproveAsync(issueId, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/issues/{issueId:long}/reject",
                async (long issueId, ReviewStockIssueRequest body, [FromHeader(Name = "If-Match")] string? ifMatch, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Results.Ok(await service.RejectAsync(issueId, body, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/issues/{issueId:long}/request-info",
                async (long issueId, ReviewStockIssueRequest body, [FromHeader(Name = "If-Match")] string? ifMatch, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Results.Ok(await service.RequestInfoAsync(issueId, body, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/issues/{issueId:long}/resubmit",
                async (long issueId, CreateStockIssueRequest body, [FromHeader(Name = "If-Match")] string? ifMatch, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Results.Ok(await service.ResubmitAsync(issueId, body, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        api.MapPost("/issues/{issueId:long}/complete",
                async (long issueId, CompleteStockIssueRequest body, [FromHeader(Name = "If-Match")] string? ifMatch, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Results.Ok(await service.CompleteAsync(issueId, body, ifMatch, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        return api;
    }
}
