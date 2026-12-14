using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;

namespace WarehouseManagement.Data;

public class WarehouseDbContext(DbContextOptions<WarehouseDbContext> options) : DbContext(options)
{
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        // Mục 3.1: TPT, mỗi lớp người dùng một bảng.
        modelBuilder.Entity<User>(e =>
        {
            e.UseTptMappingStrategy().ToTable("users");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id").UseIdentityByDefaultColumn();
            e.Property(x => x.Username).HasColumnName("username").HasMaxLength(50);
            e.HasIndex(x => x.Username).IsUnique();
            e.Property(x => x.PasswordHash).HasColumnName("password_hash");
            e.Property(x => x.FullName).HasColumnName("full_name").HasMaxLength(120);
            e.Property(x => x.Department).HasColumnName("department").HasMaxLength(120);
            e.Property(x => x.Phone).HasColumnName("phone").HasMaxLength(20);
            e.Property(x => x.IsActive).HasColumnName("is_active").HasDefaultValue(true);
            e.Property(x => x.AuthVersion).HasColumnName("auth_version").HasDefaultValue(0);
        });
        modelBuilder.Entity<WarehouseClerk>(e =>
        {
            e.ToTable("warehouse_clerks");
            e.Property(x => x.Area).HasColumnName("area").HasMaxLength(120);
            e.Property(x => x.Shift).HasColumnName("shift").HasMaxLength(50);
        });
        modelBuilder.Entity<WarehouseManager>(e =>
        {
            e.ToTable("warehouse_managers", t => t.HasCheckConstraint("ck_warehouse_managers_approval_limit", "approval_limit >= 0"));
            e.Property(x => x.ApprovalLevel).HasColumnName("approval_level").HasMaxLength(50);
            e.Property(x => x.ApprovalLimit).HasColumnName("approval_limit");
        });

        modelBuilder.Entity<Category>(e =>
        {
            e.ToTable("categories");
            e.HasIndex(x => x.Name).IsUnique();
            e.Property(x => x.Id).HasColumnName("id").UseIdentityByDefaultColumn();
            e.Property(x => x.Name).HasColumnName("name").HasMaxLength(120);
            e.Property(x => x.Description).HasColumnName("description").HasMaxLength(250);
        });

        modelBuilder.ApplyConfigurationsFromAssembly(typeof(WarehouseDbContext).Assembly);
    }
}
