using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using WarehouseManagement;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockIssues;
using WarehouseManagement.Modules.StockReceipts;
using WarehouseManagement.Modules.StockRequests;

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
builder.Services.AddOpenApi();

var app = builder.Build();

if (args.Contains("--seed"))
{
    if (args is not ["--seed", "clean" or "issue-fixture"])
        throw new ArgumentException("Dùng --seed clean hoặc --seed issue-fixture.");
    await using var scope = app.Services.CreateAsyncScope();
    await scope.ServiceProvider.GetRequiredService<DemoSeeder>().RunAsync(args[1]);
    return;
}

app.Services.GetRequiredService<JwtOptions>();
if (app.Environment.IsDevelopment())
    app.MapOpenApi().RequireAuthorization();

app.UseHttpsRedirection();
app.UseAuthentication();
app.UseAuthorization();

var api = app.MapGroup("/api").RequireAuthorization().AddEndpointFilter(ApiErrors.HandleAsync);
api.MapAuthEndpoints();
api.MapInventoryEndpoints();
api.MapRequestEndpoints();
api.MapIssueEndpoints();
api.MapReceiptEndpoints();

app.Run();
