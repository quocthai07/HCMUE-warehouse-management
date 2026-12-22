using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;

namespace WarehouseManagement.Modules.StockReceipts;

public class StockReceiptConfiguration : IEntityTypeConfiguration<StockReceipt>
{
    public void Configure(EntityTypeBuilder<StockReceipt> builder)
    {
        builder.ToTable("stock_receipts", t =>
        {
            t.HasCheckConstraint("ck_stock_receipts_status", "status IN ('PENDING', 'NEEDS_INFO', 'APPROVED', 'REJECTED')");
            t.HasCheckConstraint("ck_stock_receipts_reviewer", "reviewed_by_id <> created_by_id");
            t.HasCheckConstraint("ck_stock_receipts_rejection_reason",
                "status NOT IN ('REJECTED', 'NEEDS_INFO') OR coalesce(rejection_reason, '') ~ '[^[:space:]]'");
        });

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasColumnName("id").UseIdentityByDefaultColumn();
        builder.Property(x => x.SupplierId).HasColumnName("supplier_id");
        builder.Property(x => x.SupplierName).HasColumnName("supplier_name").HasMaxLength(120);
        builder.Property(x => x.DeliveredBy).HasColumnName("delivered_by").HasMaxLength(120);
        builder.Property(x => x.DeliveredOn).HasColumnName("delivered_on");
        builder.Property(x => x.DeliveryNote).HasColumnName("delivery_note").HasMaxLength(60);
        builder.Property(x => x.DiscrepancyReason).HasColumnName("discrepancy_reason").HasMaxLength(250);
        builder.Property(x => x.IsolationArea).HasColumnName("isolation_area").HasMaxLength(120);
        builder.Property(x => x.Notes).HasColumnName("notes").HasMaxLength(500);
        builder.Property(x => x.Status).HasColumnName("status").HasMaxLength(12)
            .HasDefaultValue(StockReceiptStatus.Pending);
        builder.Property(x => x.CreatedById).HasColumnName("created_by_id");
        builder.Property(x => x.CreatedAt).HasColumnName("created_at");
        builder.Property(x => x.ReviewedById).HasColumnName("reviewed_by_id");
        builder.Property(x => x.ReviewedAt).HasColumnName("reviewed_at");
        builder.Property(x => x.RejectionReason).HasColumnName("rejection_reason").HasMaxLength(250);
        builder.Property(x => x.Version).HasColumnName("version").HasDefaultValue(1L);
        builder.Property(x => x.ClientRequestId).HasColumnName("client_request_id");

        builder.HasIndex(x => new { x.CreatedById, x.ClientRequestId }).IsUnique();
        builder.HasIndex(x => new { x.Status, x.CreatedAt });
        builder.HasOne<Supplier>().WithMany().HasForeignKey(x => x.SupplierId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.ReviewedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasMany(x => x.Lines).WithOne().HasForeignKey(l => l.ReceiptId).OnDelete(DeleteBehavior.Restrict);
        builder.HasMany(x => x.Reconciliations).WithOne().HasForeignKey(r => r.ReceiptId).OnDelete(DeleteBehavior.Restrict);
    }
}

public class StockReceiptLineConfiguration : IEntityTypeConfiguration<StockReceiptLine>
{
    public void Configure(EntityTypeBuilder<StockReceiptLine> builder)
    {
        builder.ToTable("stock_receipt_lines", t => t.HasCheckConstraint("ck_stock_receipt_lines_quantity",
            "document_quantity > 0 AND accepted_quantity >= 0 AND damaged_quantity >= 0 " +
            "AND received_quantity = accepted_quantity + damaged_quantity"));

        builder.HasKey(x => new { x.ReceiptId, x.Sku });
        builder.Property(x => x.ReceiptId).HasColumnName("receipt_id");
        builder.Property(x => x.Sku).HasColumnName("sku").HasMaxLength(32);
        builder.Property(x => x.ItemName).HasColumnName("item_name").HasMaxLength(120);
        builder.Property(x => x.Unit).HasColumnName("unit").HasMaxLength(20);
        builder.Property(x => x.DocumentQuantity).HasColumnName("document_quantity");
        builder.Property(x => x.ReceivedQuantity).HasColumnName("received_quantity");
        builder.Property(x => x.AcceptedQuantity).HasColumnName("accepted_quantity");
        builder.Property(x => x.DamagedQuantity).HasColumnName("damaged_quantity");

        builder.HasOne<Item>().WithMany().HasForeignKey(x => x.Sku).OnDelete(DeleteBehavior.Restrict);
    }
}

public class StockReceiptReconciliationConfiguration : IEntityTypeConfiguration<StockReceiptReconciliation>
{
    public void Configure(EntityTypeBuilder<StockReceiptReconciliation> builder)
    {
        builder.ToTable("stock_receipt_reconciliations");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasColumnName("id").UseIdentityByDefaultColumn();
        builder.Property(x => x.ReceiptId).HasColumnName("receipt_id");
        builder.Property(x => x.ContactName).HasColumnName("contact_name").HasMaxLength(120);
        builder.Property(x => x.OccurredAt).HasColumnName("occurred_at");
        builder.Property(x => x.Outcome).HasColumnName("outcome").HasMaxLength(500);
        builder.Property(x => x.ActionTaken).HasColumnName("action_taken").HasMaxLength(500);
        builder.Property(x => x.RecordedById).HasColumnName("recorded_by_id");
        builder.Property(x => x.RecordedAt).HasColumnName("recorded_at");

        builder.HasIndex(x => new { x.ReceiptId, x.RecordedAt });
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.RecordedById).OnDelete(DeleteBehavior.Restrict);
    }
}
