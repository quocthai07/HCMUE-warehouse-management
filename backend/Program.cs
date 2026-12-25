using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using WarehouseManagement;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.Notifications;
using WarehouseManagement.Modules.Reports;
using WarehouseManagement.Modules.StockIssues;
using WarehouseManagement.Modules.StockReceipts;
using WarehouseManagement.Modules.StockRequests;
using WarehouseManagement.Modules.Stocktakes;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddWarehouseServices(builder.Configuration);
builder.Services.AddScoped<DemoSeeder>();
builder.Services.AddScoped<StockService>();
builder.Services.AddScoped<PasswordHasher<User>>();
builder.Services.AddSingleton<JwtOptions>();
builder.Services.AddSingleton<TokenService>();
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();
builder.Services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
    .Configure<JwtOptions>(TokenService.ConfigureBearer);
builder.Services.AddAuthorization();
builder.Services.AddRateLimiter(LoginLimit.Configure);
builder.Services.AddOpenApi();

var app = builder.Build();

if (args.Contains("--seed"))
{
    if (args is not ["--seed", "clean" or "issue-fixture" or "demo"])
        throw new ArgumentException("Dùng --seed clean, --seed issue-fixture hoặc --seed demo.");
    await using var scope = app.Services.CreateAsyncScope();
    await scope.ServiceProvider.GetRequiredService<DemoSeeder>().RunAsync(args[1]);
    return;
}

if (args.Contains("--bootstrap-manager"))
{
    await using var scope = app.Services.CreateAsyncScope();
    try
    {
        var manager = await scope.ServiceProvider.GetRequiredService<UserService>()
            .BootstrapManagerAsync(app.Configuration.GetSection("Bootstrap"), CancellationToken.None);
        Console.WriteLine($"Đã tạo quản lý kho đầu tiên: {manager.Username}.");
    }
    catch (ApiException error)
    {
        Console.Error.WriteLine(error.Message);
        Environment.ExitCode = 1;
    }
    return;
}

var initialize = args is ["--init-dev"];
if (initialize && !app.Environment.IsDevelopment())
    throw new InvalidOperationException("--init-dev chỉ dùng trong Development.");

if (app.Environment.IsDevelopment())
{
    await using var scope = app.Services.CreateAsyncScope();
    await scope.ServiceProvider.GetRequiredService<DemoSeeder>().InitializeAsync(migrateExisting: initialize);
    if (initialize) return;
}

app.Services.GetRequiredService<JwtOptions>();
if (app.Environment.IsDevelopment())
    app.MapOpenApi().RequireAuthorization();

app.UseHttpsRedirection();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

var api = app.MapGroup("/api").RequireAuthorization().AddEndpointFilter(ApiErrors.HandleAsync);
api.MapAuthEndpoints();
api.MapUserEndpoints();
api.MapInventoryEndpoints();
api.MapRequestEndpoints();
api.MapIssueEndpoints();
api.MapReceiptEndpoints();
api.MapStocktakeEndpoints();
api.MapReportEndpoints();
api.MapAuditEndpoints();
api.MapNotificationEndpoints();

app.Run();
