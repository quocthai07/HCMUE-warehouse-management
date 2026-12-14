using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace WarehouseManagement.Modules.Auth;

public class WarehouseManagerConfiguration : IEntityTypeConfiguration<WarehouseManager>
{
    public void Configure(EntityTypeBuilder<WarehouseManager> builder)
    {
        builder.ToTable("warehouse_managers", t =>
            t.HasCheckConstraint("ck_warehouse_managers_approval_limit", "approval_limit >= 0"));
        builder.Property(x => x.ApprovalLevel).HasColumnName("approval_level").HasMaxLength(50);
        builder.Property(x => x.ApprovalLimit).HasColumnName("approval_limit");
    }
}
