using WarehouseManagement.Data;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.Reports;
using WarehouseManagement.Modules.StockIssues;
using WarehouseManagement.Modules.StockReceipts;
using WarehouseManagement.Modules.StockRequests;
using WarehouseManagement.Modules.Stocktakes;

namespace WarehouseManagement;

public static class DependencyInjection
{
    extension(IServiceCollection services)
    {
        public IServiceCollection AddWarehouseServices(IConfiguration configuration)
        {
            services.AddWarehouseDbContext(configuration);

            services.AddScoped<UserService>();
            services.AddScoped<StockRequestService>();
            services.AddScoped<StockIssueService>();
            services.AddScoped<ItemService>();
            services.AddScoped<StockReceiptService>();
            services.AddScoped<SupplierService>();
            services.AddScoped<StocktakeService>();
            services.AddScoped<ReportService>();

            return services;
        }
    }
}
