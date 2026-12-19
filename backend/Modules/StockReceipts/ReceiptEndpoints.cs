using System.Security.Claims;
using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.StockReceipts;

public static class ReceiptEndpoints
{
    /// <summary>Gọi trên nhóm <c>/api</c> đã yêu cầu xác thực JWT.</summary>
    public static IEndpointRouteBuilder MapReceiptEndpoints(this IEndpointRouteBuilder api)
    {
        api.MapGet("/receipts", (StockReceiptService service, CancellationToken ct) => service.ListAsync(ct))
            .RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));

        api.MapGet("/receipts/{receiptId:long}",
                async (long receiptId, StockReceiptService service, CancellationToken ct) =>
                    await service.GetAsync(receiptId, ct) is { } receipt
                        ? Results.Ok(receipt)
                        : Results.Problem(statusCode: 404, title: "Không tìm thấy phiếu nhập."))
            .RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));

        api.MapPost("/receipts",
                async (CreateStockReceiptRequest body, ClaimsPrincipal user, StockReceiptService service, CancellationToken ct) =>
                {
                    var receipt = await service.CreateAsync(body, user.ActorId(), ct);
                    return Results.Created($"/api/receipts/{receipt.Id}", receipt);
                })
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        api.MapPost("/receipts/{receiptId:long}/approve",
                async (long receiptId, ClaimsPrincipal user, StockReceiptService service, CancellationToken ct) =>
                    Results.Ok(await service.ApproveAsync(receiptId, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/receipts/{receiptId:long}/reject",
                async (long receiptId, RejectStockReceiptRequest body, ClaimsPrincipal user, StockReceiptService service, CancellationToken ct) =>
                    Results.Ok(await service.RejectAsync(receiptId, body, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/receipts/{receiptId:long}/request-info",
                async (long receiptId, RejectStockReceiptRequest body, ClaimsPrincipal user, StockReceiptService service, CancellationToken ct) =>
                    Results.Ok(await service.RequestInfoAsync(receiptId, body, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        api.MapPost("/receipts/{receiptId:long}/resubmit",
                async (long receiptId, CreateStockReceiptRequest body, ClaimsPrincipal user, StockReceiptService service, CancellationToken ct) =>
                    Results.Ok(await service.ResubmitAsync(receiptId, body, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        api.MapPost("/receipts/{receiptId:long}/reconcile",
                async (long receiptId, ReconcileStockReceiptRequest body, ClaimsPrincipal user, StockReceiptService service, CancellationToken ct) =>
                    Results.Ok(await service.ReconcileAsync(receiptId, body, user.ActorId(), ct)))
            .RequireAuthorization(p => p.RequireRole("CLERK"));

        var suppliers = api.MapGroup("/suppliers").RequireAuthorization(p => p.RequireRole("CLERK", "MANAGER"));
        suppliers.MapGet("", (string? query, SupplierService service, CancellationToken ct) => service.ListAsync(query, ct));
        suppliers.MapPost("", async (SaveSupplierRequest body, SupplierService service, CancellationToken ct) =>
        {
            var supplier = await service.CreateAsync(body, ct);
            return Results.Created($"/api/suppliers/{supplier.Id}", supplier);
        });
        suppliers.MapPut("/{supplierId:long}", (long supplierId, SaveSupplierRequest body, SupplierService service, CancellationToken ct) =>
            service.UpdateAsync(supplierId, body, ct));

        return api;
    }
}
