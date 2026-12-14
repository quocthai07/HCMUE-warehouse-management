using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockReceipts;
using WarehouseManagement.Modules.Stocktakes;

namespace WarehouseManagement.Data;

public sealed class DocumentConfiguration : IEntityTypeConfiguration<Receipt>, IEntityTypeConfiguration<ReceiptLine>,
    IEntityTypeConfiguration<Stocktake>, IEntityTypeConfiguration<StocktakeLine>,
    IEntityTypeConfiguration<StockMovement>, IEntityTypeConfiguration<Supplier>
{
    public void Configure(EntityTypeBuilder<Supplier> e)
    {
        e.ToTable("suppliers");
        e.HasIndex(x => x.Name).IsUnique();
    }

    public void Configure(EntityTypeBuilder<Receipt> e)
    {
        e.ToTable("receipts", t => t.HasCheckConstraint("ck_receipt_status", "status IN ('PENDING','APPROVED','REJECTED')"));
        e.HasIndex(x => new { x.SupplierId, x.Reference }).IsUnique().HasFilter("status <> 'REJECTED'");
        e.HasOne<Supplier>().WithMany().HasForeignKey(x => x.SupplierId).OnDelete(DeleteBehavior.Restrict);
        e.HasOne<User>().WithMany().HasForeignKey(x => x.CreatedBy).OnDelete(DeleteBehavior.Restrict);
        e.HasOne<User>().WithMany().HasForeignKey(x => x.ReviewedBy).OnDelete(DeleteBehavior.Restrict);
        e.HasMany(x => x.Lines).WithOne().HasForeignKey(x => x.ReceiptId).OnDelete(DeleteBehavior.Restrict);
    }

    public void Configure(EntityTypeBuilder<ReceiptLine> e)
    {
        e.ToTable("receipt_lines", t => t.HasCheckConstraint("ck_receipt_qty",
            "expected >= 0 AND received >= 0 AND accepted >= 0 AND damaged >= 0 AND received = accepted + damaged"));
        e.HasKey(x => new { x.ReceiptId, x.Sku });
        e.HasOne<Item>().WithMany().HasForeignKey(x => x.Sku).OnDelete(DeleteBehavior.Restrict);
    }

    public void Configure(EntityTypeBuilder<Stocktake> e)
    {
        e.ToTable("stocktakes", t => t.HasCheckConstraint("ck_stocktake_status", "status IN ('PENDING','APPROVED','REJECTED','RECORDED')"));
        e.HasOne<User>().WithMany().HasForeignKey(x => x.CreatedBy).OnDelete(DeleteBehavior.Restrict);
        e.HasOne<User>().WithMany().HasForeignKey(x => x.ReviewedBy).OnDelete(DeleteBehavior.Restrict);
        e.HasMany(x => x.Lines).WithOne().HasForeignKey(x => x.StocktakeId).OnDelete(DeleteBehavior.Restrict);
    }

    public void Configure(EntityTypeBuilder<StocktakeLine> e)
    {
        e.ToTable("stocktake_lines", t => t.HasCheckConstraint("ck_stocktake_qty", "book >= 0 AND counted >= 0"));
        e.HasKey(x => new { x.StocktakeId, x.Sku });
        e.HasOne<Item>().WithMany().HasForeignKey(x => x.Sku).OnDelete(DeleteBehavior.Restrict);
    }

    public void Configure(EntityTypeBuilder<StockMovement> e)
    {
        e.ToTable("stock_movements", t => t.HasCheckConstraint("ck_movement", "\"before\" >= 0 AND \"after\" >= 0 AND type IN ('receipt','adjustment','issue')"));
        e.HasIndex(x => new { x.DocumentId, x.Sku }).IsUnique();
        e.HasIndex(x => x.CreatedAt);
        e.HasOne<Item>().WithMany().HasForeignKey(x => x.Sku).OnDelete(DeleteBehavior.Restrict);
        e.HasOne<User>().WithMany().HasForeignKey(x => x.ActorId).OnDelete(DeleteBehavior.Restrict);
    }
}
