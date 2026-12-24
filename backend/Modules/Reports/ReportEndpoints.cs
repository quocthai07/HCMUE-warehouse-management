using System.Security.Claims;
using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.Reports;

public static class ReportEndpoints
{
    /// <summary>Gọi trên nhóm <c>/api</c> đã yêu cầu xác thực JWT và gắn <see cref="ApiErrors.HandleAsync"/>.</summary>
    public static IEndpointRouteBuilder MapReportEndpoints(this IEndpointRouteBuilder api)
    {
        var reports = api.MapGroup("/reports").RequireAuthorization(p => p.RequireRole("MANAGER"));

        reports.MapGet("/stock",
            (DateOnly? from, DateOnly? to, string? warehouse, string? sku, ReportService service, CancellationToken ct) =>
                service.GetStockReportAsync(from, to, warehouse, sku, ct));

        reports.MapGet("/stock/movements",
            (DateOnly? from, DateOnly? to, string? warehouse, string? sku, string? movementSku, string? dataVersion,
                ReportService service, CancellationToken ct) =>
                service.GetMovementsAsync(from, to, warehouse, sku, movementSku, dataVersion, ct));

        reports.MapPost("/stock/export",
            async (ExportStockReportRequest body, ClaimsPrincipal user, HttpContext http, ReportService service, CancellationToken ct) =>
            {
                var file = await service.ExportStockReportAsync(body, user.ActorId(), ct);
                http.Response.Headers["X-Report-Number"] = file.ReportNumber;
                http.Response.Headers["X-Report-Data-Version"] = file.DataVersion;
                return Results.File(file.Content, file.ContentType, file.FileName);
            });

        api.MapGet("/approvals",
                (string? type, string? status, DateOnly? from, DateOnly? to, [AsParameters] Paging paging,
                    ReportService service, CancellationToken ct) =>
                    service.ListApprovalsAsync(type, status, from, to, paging, ct))
            .RequireAuthorization(p => p.RequireRole("MANAGER"));

        return api;
    }
}
