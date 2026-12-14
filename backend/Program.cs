using System.Threading.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.Reports;
using WarehouseManagement.Modules.StockIssues;
using WarehouseManagement.Modules.StockRequests;
using WarehouseManagement.Modules.StockReceipts;
using WarehouseManagement.Modules.Stocktakes;

if (args is ["--provision-local"])
{
    await LocalDatabase.Provision();
    return;
}

var builder = WebApplication.CreateBuilder(args);
var connection = builder.Configuration.GetConnectionString("Warehouse")
    ?? throw new InvalidOperationException("Missing ConnectionStrings__Warehouse");
builder.Services.AddDbContext<WarehouseDbContext>(o => o.UseNpgsql(connection).UseSnakeCaseNamingConvention());
builder.Services.AddScoped<StockIssueService>();
builder.Services.AddWarehouseAuth(builder.Configuration);
builder.Services.AddOpenApi();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = 429;
    options.AddPolicy("login", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1) }));
});
builder.Services.AddProblemDetails();
var app = builder.Build();

if (app.Configuration.GetValue<bool>("Database:Migrate"))
{
    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<WarehouseDbContext>();
    await db.Database.MigrateAsync();
    await AuthEndpoints.BootstrapAsync(db, scope.ServiceProvider, app.Configuration);
}
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    // Có thể mở ứng dụng cục bộ trên cùng cổng API mà không cần chạy Vite.
    var dist = Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, "..", "frontend", "dist"));
    if (File.Exists(Path.Combine(dist, "index.html")))
    {
        var files = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(dist);
        app.Lifetime.ApplicationStopped.Register(files.Dispose);
        app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
        app.UseStaticFiles(new StaticFileOptions { FileProvider = files });
    }
}
else app.UseHttpsRedirection();

app.UseExceptionHandler();
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    try { await next(); }
    catch (BusinessError ex) { await ex.Result().ExecuteAsync(ctx); }
    catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: "23505" })
    {
        await Results.Problem(statusCode: 409, title: "Mã, tên đăng nhập, tên danh mục hoặc chứng từ đã tồn tại.").ExecuteAsync(ctx);
    }
    catch (Exception ex) when (ex is OverflowException or DbUpdateException { InnerException: PostgresException { SqlState: "23514" or "22001" or "22003" } })
    {
        await Results.Problem(statusCode: 400, title: "Dữ liệu vượt giới hạn cho phép.").ExecuteAsync(ctx);
    }
});
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.MapPost("/api/auth/login", AuthEndpoints.Login).RequireRateLimiting("login");
var api = app.MapGroup("/api").RequireAuthorization();
api.MapAccounts();
api.MapInventory();
api.MapRequests();
api.MapIssueEndpoints();
api.MapReceipts();
api.MapStocktakes();
api.MapReports();
app.Run();
