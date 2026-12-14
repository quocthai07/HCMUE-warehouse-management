using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace WarehouseManagement.Data;

public sealed class WarehouseDesignFactory : IDesignTimeDbContextFactory<WarehouseDbContext>
{
    public WarehouseDbContext CreateDbContext(string[] args) => new(
        new DbContextOptionsBuilder<WarehouseDbContext>()
            .UseNpgsql(Environment.GetEnvironmentVariable("ConnectionStrings__Warehouse") ?? "Host=localhost;Database=hcmue_warehouse")
            .UseSnakeCaseNamingConvention().Options);
}
