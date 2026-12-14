using Npgsql;

namespace WarehouseManagement.Data;

// Chỉ dùng trong run-local.ps1, trước khi khởi động web host.
public static class LocalDatabase
{
    public static async Task Provision()
    {
        var app = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("ConnectionStrings__Warehouse"));
        if (app.Host != "127.0.0.1" || app.Port != 55432 ||
            app.Database is not ("hcmue_warehouse" or "hcmue_test") ||
            app.Username != app.Database || string.IsNullOrEmpty(app.Password))
            throw new InvalidOperationException("Unsupported local database configuration.");
        var admin = new NpgsqlConnectionStringBuilder {
            Host = app.Host, Port = app.Port, Database = "postgres", Username = "postgres",
            Password = Environment.GetEnvironmentVariable("WAREHOUSE_PG_ADMIN"), Pooling = false
        };
        await using var conn = new NpgsqlConnection(admin.ConnectionString);
        await conn.OpenAsync();
        // Tên database và role đã được giới hạn ở hai giá trị cố định bên trên.
        await using var role = new NpgsqlCommand($"SELECT 1 FROM pg_roles WHERE rolname = '{app.Username}'", conn);
        if (await role.ExecuteScalarAsync() is null)
        {
            await using var create = new NpgsqlCommand($"CREATE ROLE {app.Username} LOGIN PASSWORD '{app.Password.Replace("'", "''")}'", conn);
            await create.ExecuteNonQueryAsync();
        }
        await using var exists = new NpgsqlCommand($"SELECT 1 FROM pg_database WHERE datname = '{app.Database}'", conn);
        if (await exists.ExecuteScalarAsync() is null)
        {
            await using var create = new NpgsqlCommand($"CREATE DATABASE {app.Database} OWNER {app.Username}", conn);
            await create.ExecuteNonQueryAsync();
        }
    }
}
