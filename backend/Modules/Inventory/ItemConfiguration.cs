using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace WarehouseManagement.Modules.Inventory;

public class ItemConfiguration : IEntityTypeConfiguration<Item>
{
    public void Configure(EntityTypeBuilder<Item> builder)
    {
        builder.ToTable("items", t =>
        {
            t.HasCheckConstraint("ck_items_on_hand", "on_hand >= 0");
            t.HasCheckConstraint("ck_items_reserved", "reserved >= 0 AND reserved <= on_hand");
            t.HasCheckConstraint("ck_items_damaged", "damaged >= 0");
            t.HasCheckConstraint("ck_items_minimum_stock", "minimum_stock >= 0");
        });

        builder.HasKey(x => x.Sku);
        builder.Property(x => x.Sku).HasColumnName("sku").HasMaxLength(32);
        builder.Property(x => x.CategoryId).HasColumnName("category_id");
        builder.Property(x => x.Name).HasColumnName("name").HasMaxLength(120);
        builder.Property(x => x.Unit).HasColumnName("unit").HasMaxLength(20);
        builder.Property(x => x.Specification).HasColumnName("specification").HasMaxLength(250);
        builder.Property(x => x.OnHand).HasColumnName("on_hand").HasDefaultValue(0);
        builder.Property(x => x.Reserved).HasColumnName("reserved").HasDefaultValue(0);
        builder.Property(x => x.Damaged).HasColumnName("damaged").HasDefaultValue(0);
        builder.Property(x => x.MinimumStock).HasColumnName("minimum_stock").HasDefaultValue(0);
        builder.Property(x => x.IsActive).HasColumnName("is_active");
        builder.Property(x => x.StockVersion).HasColumnName("stock_version").HasDefaultValue(0L);

        builder.HasOne(x => x.Category).WithMany()
            .HasForeignKey(x => x.CategoryId).OnDelete(DeleteBehavior.Restrict);
    }
}
