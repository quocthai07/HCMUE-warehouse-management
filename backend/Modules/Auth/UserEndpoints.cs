using System.Security.Claims;
using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.Auth;

public static class UserEndpoints
{
    public static void MapUserEndpoints(this RouteGroupBuilder api)
    {
        var users = api.MapGroup("/users").RequireAuthorization(p => p.RequireRole("MANAGER"));
        users.MapGet("", (string? query, string? role, bool? isActive, [AsParameters] Paging paging, UserService service, CancellationToken ct) =>
            service.ListAsync(query, role, isActive, paging, ct));
        users.MapGet("/{id:long}", (long id, UserService service, CancellationToken ct) => service.GetAsync(id, ct));
        users.MapPost("", async (SaveUserRequest body, ClaimsPrincipal user, UserService service, CancellationToken ct) =>
        {
            var created = await service.CreateAsync(body, user.ActorId(), ct);
            return Results.Created($"/api/users/{created.Id}", created);
        });
        users.MapPut("/{id:long}", (long id, SaveUserRequest body, ClaimsPrincipal user, UserService service, CancellationToken ct) =>
            service.UpdateAsync(id, body, user.ActorId(), ct));
        users.MapPatch("/{id:long}/status", (long id, UserStatusRequest body, ClaimsPrincipal user, UserService service, CancellationToken ct) =>
            service.SetActiveAsync(id, body, user.ActorId(), ct));

        api.MapGet("/requesters", (string? query, UserService service, CancellationToken ct) => service.ListRequestersAsync(query, ct))
            .RequireAuthorization(p => p.RequireRole("CLERK"));
    }
}
