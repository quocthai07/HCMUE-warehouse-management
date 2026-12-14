using Microsoft.EntityFrameworkCore;

namespace WarehouseManagement.Data;

public static class DependencyInjection
{
    extension(IServiceCollection services)
    {
        public IServiceCollection AddWarehouseDbContext(IConfiguration configuration)
        {
            services.AddDbContext<WarehouseDbContext>(options =>
            {
                options.UseNpgsql(
                    configuration.GetConnectionString("DefaultConnection")
                    ?? throw new InvalidOperationException("Missing ConnectionStrings:DefaultConnection."));
            });

            return services;
        }
    }
}
