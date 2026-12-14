using System.Security.Claims;

namespace WarehouseManagement.Modules.StockIssues;

public static class IssueEndpoints
{
    /// <summary>Gọi trên nhóm <c>/api</c> đã yêu cầu xác thực JWT.</summary>
    public static IEndpointRouteBuilder MapIssueEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapPost("/requests/{requestId:long}/issues",
                (long requestId, CreateStockIssueRequest body, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Run(async () =>
                    {
                        var issue = await service.CreateAsync(requestId, body, ActorId(user), ct);
                        return Results.Created($"/api/issues/{issue.Id}", issue);
                    }))
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        api.MapGet("/issues/{issueId:long}",
                async (long issueId, StockIssueService service, CancellationToken ct) =>
                    await service.GetAsync(issueId, ct) is { } issue
                        ? Results.Ok(issue)
                        : Problem(new StockIssueException(404, "Không tìm thấy phiếu xuất.")))
            .RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));

        api.MapPost("/issues/{issueId:long}/approve",
                (long issueId, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Run(async () => Results.Ok(await service.ApproveAsync(issueId, ActorId(user), ct))))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/issues/{issueId:long}/complete",
                (long issueId, CompleteStockIssueRequest body, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Run(async () => Results.Ok(await service.CompleteAsync(issueId, body, ActorId(user), ct))))
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        api.MapGet("/issues", (string? status, StockIssueService service, CancellationToken ct) => service.ListAsync(status, ct))
            .RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));
        api.MapPost("/issues/{issueId:long}/reject",
                (long issueId, Common.Decision body, ClaimsPrincipal user, StockIssueService service, CancellationToken ct) =>
                    Run(async () => Results.Ok(await service.RejectAsync(issueId, body.Reason, ActorId(user), ct))))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));
        return api;
    }

    // Người thao tác lấy từ claim sub của JWT đã kiểm tra, không nhận từ body.
    static long ActorId(ClaimsPrincipal user) => long.Parse(user.FindFirstValue("sub")!);

    static async Task<IResult> Run(Func<Task<IResult>> action)
    {
        try
        {
            return await action();
        }
        catch (StockIssueException e)
        {
            return Problem(e);
        }
    }

    static IResult Problem(StockIssueException e)
    {
        var extensions = new Dictionary<string, object?>();
        if (e.Code is not null) extensions["code"] = e.Code;
        if (e.Items is not null) extensions["items"] = e.Items;
        return Results.Problem(statusCode: e.Status, title: e.Message, extensions: extensions);
    }
}
