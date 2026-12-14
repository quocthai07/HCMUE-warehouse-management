using WarehouseManagement.Data;
using WarehouseManagement.Modules.StockIssues;

namespace WarehouseManagement;

public static class DependencyInjection
{
    extension(IServiceCollection services)
    {
        public IServiceCollection AddWarehouseServices(IConfiguration configuration)
        {
            services.AddWarehouseDbContext(configuration);

            services.AddScoped<StockIssueService>();

            return services;
        }
    }
}
