using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace WarehouseManagement.Modules.Auth;

public class WarehouseClerkConfiguration : IEntityTypeConfiguration<WarehouseClerk>
{
    public void Configure(EntityTypeBuilder<WarehouseClerk> builder)
    {
        builder.ToTable("warehouse_clerks");
        builder.Property(x => x.Area).HasColumnName("area").HasMaxLength(120);
        builder.Property(x => x.Shift).HasColumnName("shift").HasMaxLength(50);
    }
}
