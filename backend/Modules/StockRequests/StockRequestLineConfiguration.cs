using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using WarehouseManagement.Modules.Inventory;

namespace WarehouseManagement.Modules.StockRequests;

public class StockRequestLineConfiguration : IEntityTypeConfiguration<StockRequestLine>
{
    public void Configure(EntityTypeBuilder<StockRequestLine> builder)
    {
        // RBTV3: 0 < quantity ≤ available_at_creation.
        builder.ToTable("stock_request_lines", t => t.HasCheckConstraint(
            "ck_stock_request_lines_quantity", "quantity > 0 AND quantity <= available_at_creation"));

        builder.HasKey(x => new { x.RequestId, x.Sku });
        builder.Property(x => x.RequestId).HasColumnName("request_id");
        builder.Property(x => x.Sku).HasColumnName("sku").HasMaxLength(32);
        builder.Property(x => x.ItemName).HasColumnName("item_name").HasMaxLength(120);
        builder.Property(x => x.Unit).HasColumnName("unit").HasMaxLength(20);
        builder.Property(x => x.Quantity).HasColumnName("quantity");
        builder.Property(x => x.AvailableAtCreation).HasColumnName("available_at_creation");

        builder.HasOne<Item>().WithMany().HasForeignKey(x => x.Sku).OnDelete(DeleteBehavior.Restrict);
    }
}
