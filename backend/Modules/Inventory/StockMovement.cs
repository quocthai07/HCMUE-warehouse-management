using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using WarehouseManagement.Common;
using WarehouseManagement.Modules.Auth;

namespace WarehouseManagement.Modules.Inventory;

public static class StockMovementKind
{
    public const string Opening = "OPENING";
    public const string Reserve = "RESERVE";
    public const string Release = "RELEASE";
    public const string Issue = "ISSUE";
    public const string Receipt = "RECEIPT";
    public const string Adjustment = "ADJUSTMENT";
}

public class StockMovement
{
    public long Id { get; set; }
    public long AuditEventId { get; set; }
    public AuditEvent AuditEvent { get; set; } = null!;
    public string SourceType { get; set; } = "";
    public long SourceId { get; set; }
    public string Sku { get; set; } = "";
    public string Kind { get; set; } = "";
    public int QuantityDelta { get; set; }
    public int ReservedDelta { get; set; }
    public DateTimeOffset PostedAt { get; set; }
    public long ActorId { get; set; }
}

public class StockMovementConfiguration : IEntityTypeConfiguration<StockMovement>
{
    public void Configure(EntityTypeBuilder<StockMovement> builder)
    {
        builder.ToTable("stock_movements", t => t.HasCheckConstraint("ck_stock_movements_kind",
            "CASE kind WHEN 'OPENING' THEN quantity_delta >= reserved_delta AND reserved_delta >= 0 " +
            "WHEN 'RESERVE' THEN quantity_delta = 0 AND reserved_delta > 0 " +
            "WHEN 'RELEASE' THEN quantity_delta = 0 AND reserved_delta < 0 " +
            "WHEN 'ISSUE' THEN quantity_delta < 0 AND reserved_delta = quantity_delta " +
            "WHEN 'RECEIPT' THEN quantity_delta > 0 AND reserved_delta = 0 " +
            "WHEN 'ADJUSTMENT' THEN quantity_delta <> 0 AND reserved_delta = 0 ELSE false END"));

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasColumnName("id").UseIdentityByDefaultColumn();
        builder.Property(x => x.AuditEventId).HasColumnName("audit_event_id");
        builder.Property(x => x.SourceType).HasColumnName("source_type").HasMaxLength(40);
        builder.Property(x => x.SourceId).HasColumnName("source_id");
        builder.Property(x => x.Sku).HasColumnName("sku").HasMaxLength(32);
        builder.Property(x => x.Kind).HasColumnName("kind").HasMaxLength(12);
        builder.Property(x => x.QuantityDelta).HasColumnName("quantity_delta");
        builder.Property(x => x.ReservedDelta).HasColumnName("reserved_delta");
        builder.Property(x => x.PostedAt).HasColumnName("posted_at");
        builder.Property(x => x.ActorId).HasColumnName("actor_id");

        builder.HasIndex(x => new { x.SourceType, x.SourceId, x.Sku, x.Kind }).IsUnique();
        builder.HasIndex(x => new { x.Sku, x.PostedAt });
        builder.HasOne(x => x.AuditEvent).WithMany().HasForeignKey(x => x.AuditEventId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<Item>().WithMany().HasForeignKey(x => x.Sku).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.ActorId).OnDelete(DeleteBehavior.Restrict);
    }
}
