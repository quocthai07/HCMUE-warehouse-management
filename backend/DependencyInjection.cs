using WarehouseManagement.Data;
using WarehouseManagement.Modules.StockIssues;
using WarehouseManagement.Modules.StockRequests;

namespace WarehouseManagement;

public static class DependencyInjection
{
    extension(IServiceCollection services)
    {
        public IServiceCollection AddWarehouseServices(IConfiguration configuration)
        {
            services.AddWarehouseDbContext(configuration);

            services.AddScoped<StockRequestService>();
            services.AddScoped<StockIssueService>();

            return services;
        }
    }
}
