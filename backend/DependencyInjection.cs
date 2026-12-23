using WarehouseManagement.Data;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockIssues;
using WarehouseManagement.Modules.StockReceipts;
using WarehouseManagement.Modules.StockRequests;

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

            return services;
        }
    }
}
