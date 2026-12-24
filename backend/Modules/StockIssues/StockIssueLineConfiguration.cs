using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using WarehouseManagement.Modules.Inventory;

namespace WarehouseManagement.Modules.StockIssues;

public class StockIssueLineConfiguration : IEntityTypeConfiguration<StockIssueLine>
{
    public void Configure(EntityTypeBuilder<StockIssueLine> builder)
    {
        builder.ToTable("stock_issue_lines", t =>
        {
            t.HasCheckConstraint("ck_stock_issue_lines_approved", "approved_quantity > 0");
            t.HasCheckConstraint("ck_stock_issue_lines_issued", "issued_quantity >= 0 AND issued_quantity <= approved_quantity");
        });

        builder.HasKey(x => new { x.IssueId, x.Sku });
        builder.Property(x => x.IssueId).HasColumnName("issue_id");
        builder.Property(x => x.Sku).HasColumnName("sku").HasMaxLength(32);
        builder.Property(x => x.ItemName).HasColumnName("item_name").HasMaxLength(120);
        builder.Property(x => x.Unit).HasColumnName("unit").HasMaxLength(20);
        builder.Property(x => x.ApprovedQuantity).HasColumnName("approved_quantity");
        builder.Property(x => x.IssuedQuantity).HasColumnName("issued_quantity").HasDefaultValue(0);

        builder.HasOne<Item>().WithMany().HasForeignKey(x => x.Sku).OnDelete(DeleteBehavior.Restrict);
    }
}
