using System.Security.Claims;
using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.Inventory;

public static class InventoryEndpoints
{
    public static void MapInventoryEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/inventory", (string? query, long? categoryId, string? status, bool? isActive, [AsParameters] Paging paging,
                ClaimsPrincipal user, StockService stock, CancellationToken ct) =>
            stock.SearchAsync(query, categoryId, status, isActive, user.IsInRole("REQUESTER"), paging, ct));
        api.MapGet("/categories", (ItemService items, CancellationToken ct) => items.ListCategoriesAsync(ct));

        var categories = api.MapGroup("/categories").RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));
        categories.MapPost("", async (SaveCategoryRequest body, ItemService service, CancellationToken ct) =>
        {
            var category = await service.CreateCategoryAsync(body, ct);
            return Results.Created($"/api/categories/{category.Id}", category);
        });
        categories.MapPut("/{categoryId:long}", (long categoryId, SaveCategoryRequest body, ItemService service, CancellationToken ct) =>
            service.UpdateCategoryAsync(categoryId, body, ct));

        var items = api.MapGroup("/items").RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));
        items.MapPost("", async (CreateItemRequest body, ClaimsPrincipal user, ItemService service, CancellationToken ct) =>
        {
            var item = await service.CreateAsync(body, user.ActorId(), ct);
            return Results.Created($"/api/items/{item.Sku}", item);
        });
        items.MapPut("/{sku}", async (string sku, UpdateItemRequest body, ClaimsPrincipal user, ItemService service, CancellationToken ct) =>
            Results.Ok(await service.UpdateAsync(sku, body, user.ActorId(), ct)));
        items.MapPost("/{sku}/deactivate", async (string sku, ItemReasonRequest body, ClaimsPrincipal user, ItemService service, CancellationToken ct) =>
            Results.Ok(await service.DeactivateAsync(sku, body, user.ActorId(), ct)));
        items.MapPost("/{sku}/reactivate", async (string sku, ItemReasonRequest body, ClaimsPrincipal user, ItemService service, CancellationToken ct) =>
            Results.Ok(await service.ReactivateAsync(sku, body, user.ActorId(), ct)));
        items.MapDelete("/{sku}", async (string sku, ClaimsPrincipal user, ItemService service, CancellationToken ct) =>
                await service.DeleteAsync(sku, user.ActorId(), ct) is { } deactivated ? Results.Ok(deactivated) : Results.NoContent())
            .RequireAuthorization(p => p.RequireRole("MANAGER"));
    }
}
