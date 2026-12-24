using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;

namespace WarehouseManagement.Modules.Stocktakes;

public class StocktakeConfiguration : IEntityTypeConfiguration<Stocktake>
{
    public void Configure(EntityTypeBuilder<Stocktake> builder)
    {
        builder.ToTable("stocktakes", t =>
        {
            t.HasCheckConstraint("ck_stocktakes_status",
                "status IN ('COUNTING', 'PENDING', 'NEEDS_INFO', 'APPROVED', 'REJECTED', 'CLOSED')");
            t.HasCheckConstraint("ck_stocktakes_reviewer", "reviewed_by_id <> created_by_id");
            t.HasCheckConstraint("ck_stocktakes_rejection_reason",
                "status NOT IN ('REJECTED', 'NEEDS_INFO') OR coalesce(rejection_reason, '') ~ '[^[:space:]]'");
            t.HasCheckConstraint("ck_stocktakes_round_number", "round_number > 0");
        });

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasColumnName("id").UseIdentityByDefaultColumn();
        builder.Property(x => x.Area).HasColumnName("area").HasMaxLength(120);
        builder.Property(x => x.CountedAt).HasColumnName("counted_at");
        builder.Property(x => x.Participants).HasColumnName("participants").HasMaxLength(250);
        builder.Property(x => x.RoundNumber).HasColumnName("round_number").HasDefaultValue(1);
        builder.Property(x => x.ProposedAction).HasColumnName("proposed_action").HasMaxLength(250);
        builder.Property(x => x.Status).HasColumnName("status").HasMaxLength(12).HasDefaultValue(StocktakeStatus.Counting);
        builder.Property(x => x.CreatedById).HasColumnName("created_by_id");
        builder.Property(x => x.CreatedAt).HasColumnName("created_at");
        builder.Property(x => x.ReviewedById).HasColumnName("reviewed_by_id");
        builder.Property(x => x.ReviewedAt).HasColumnName("reviewed_at");
        builder.Property(x => x.RejectionReason).HasColumnName("rejection_reason").HasMaxLength(250);
        builder.Property(x => x.AppliedById).HasColumnName("applied_by_id");
        builder.Property(x => x.AppliedAt).HasColumnName("applied_at");
        builder.Property(x => x.Version).HasColumnName("version").HasDefaultValue(1L);
        builder.Property(x => x.ClientRequestId).HasColumnName("client_request_id");

        builder.HasIndex(x => new { x.CreatedById, x.ClientRequestId }).IsUnique();
        builder.HasIndex(x => new { x.Status, x.CreatedAt });
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.ReviewedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.AppliedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasMany(x => x.Lines).WithOne().HasForeignKey(l => l.StocktakeId).OnDelete(DeleteBehavior.Restrict);
    }
}

public class StocktakeLineConfiguration : IEntityTypeConfiguration<StocktakeLine>
{
    public void Configure(EntityTypeBuilder<StocktakeLine> builder)
    {
        builder.ToTable("stocktake_lines", t => t.HasCheckConstraint("ck_stocktake_lines_quantity",
            "book_quantity >= 0 AND coalesce(counted_quantity, 0) >= 0 AND coalesce(proposed_quantity, 0) >= 0"));

        builder.HasKey(x => new { x.StocktakeId, x.Sku });
        builder.Property(x => x.StocktakeId).HasColumnName("stocktake_id");
        builder.Property(x => x.Sku).HasColumnName("sku").HasMaxLength(32);
        builder.Property(x => x.ItemName).HasColumnName("item_name").HasMaxLength(120);
        builder.Property(x => x.Unit).HasColumnName("unit").HasMaxLength(20);
        builder.Property(x => x.BookQuantity).HasColumnName("book_quantity");
        builder.Property(x => x.StockVersion).HasColumnName("stock_version");
        builder.Property(x => x.CountedQuantity).HasColumnName("counted_quantity");
        builder.Property(x => x.Difference).HasColumnName("difference")
            .HasComputedColumnSql("counted_quantity - book_quantity", stored: true);
        builder.Property(x => x.ProposedQuantity).HasColumnName("proposed_quantity");
        builder.Property(x => x.AllLocationsCounted).HasColumnName("all_locations_counted");
        builder.Property(x => x.Reason).HasColumnName("reason").HasMaxLength(250);

        builder.HasOne<Item>().WithMany().HasForeignKey(x => x.Sku).OnDelete(DeleteBehavior.Restrict);
    }
}
