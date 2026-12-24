using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using WarehouseManagement.Modules.Auth;

namespace WarehouseManagement.Modules.StockRequests;

public class StockRequestConfiguration : IEntityTypeConfiguration<StockRequest>
{
    public void Configure(EntityTypeBuilder<StockRequest> builder)
    {
        builder.ToTable("stock_requests", t =>
        {
            t.HasCheckConstraint("ck_stock_requests_status", "status IN ('PENDING', 'NEEDS_INFO', 'APPROVED', 'REJECTED', 'COMPLETED')");
            t.HasCheckConstraint("ck_stock_requests_needed_on",
                "needed_on >= (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date");
            t.HasCheckConstraint("ck_stock_requests_reviewer", "reviewed_by_id <> created_by_id");
            // RBTV4: từ chối và trả bổ sung phải có lý do sau khi bỏ khoảng trắng.
            t.HasCheckConstraint("ck_stock_requests_rejection_reason",
                "status NOT IN ('REJECTED', 'NEEDS_INFO') OR coalesce(rejection_reason, '') ~ '[^[:space:]]'");
        });

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasColumnName("id").UseIdentityByDefaultColumn();
        builder.Property(x => x.RequesterId).HasColumnName("requester_id");
        builder.Property(x => x.CreatedById).HasColumnName("created_by_id");
        builder.Property(x => x.CreatedAt).HasColumnName("created_at");
        builder.Property(x => x.Department).HasColumnName("department").HasMaxLength(120);
        builder.Property(x => x.Receiver).HasColumnName("receiver").HasMaxLength(120);
        builder.Property(x => x.Purpose).HasColumnName("purpose").HasMaxLength(250);
        builder.Property(x => x.NeededOn).HasColumnName("needed_on");
        builder.Property(x => x.Status).HasColumnName("status").HasMaxLength(12)
            .HasDefaultValue(StockRequestStatus.Pending);
        builder.Property(x => x.ReviewedById).HasColumnName("reviewed_by_id");
        builder.Property(x => x.ReviewedAt).HasColumnName("reviewed_at");
        builder.Property(x => x.RejectionReason).HasColumnName("rejection_reason").HasMaxLength(250);
        builder.Property(x => x.Version).HasColumnName("version").HasDefaultValue(1L);
        builder.Property(x => x.ClientRequestId).HasColumnName("client_request_id");

        builder.HasIndex(x => new { x.CreatedById, x.ClientRequestId }).IsUnique();
        builder.HasIndex(x => new { x.Status, x.CreatedAt });
        builder.HasIndex(x => new { x.RequesterId, x.CreatedAt });
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.RequesterId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.ReviewedById).OnDelete(DeleteBehavior.Restrict);

        builder.HasMany(x => x.Lines).WithOne()
            .HasForeignKey(l => l.RequestId).OnDelete(DeleteBehavior.Restrict);
    }
}
