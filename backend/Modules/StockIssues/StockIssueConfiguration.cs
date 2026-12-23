using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using WarehouseManagement.Modules.Auth;

namespace WarehouseManagement.Modules.StockIssues;

public class StockIssueConfiguration : IEntityTypeConfiguration<StockIssue>
{
    public void Configure(EntityTypeBuilder<StockIssue> builder)
    {
        builder.ToTable("stock_issues", t =>
        {
            t.HasCheckConstraint("ck_stock_issues_status", "status IN ('PENDING', 'NEEDS_INFO', 'REJECTED', 'READY', 'COMPLETED')");
            t.HasCheckConstraint("ck_stock_issues_rejection_reason",
                "status NOT IN ('REJECTED', 'NEEDS_INFO') OR coalesce(rejection_reason, '') ~ '[^[:space:]]'");
            t.HasCheckConstraint("ck_stock_issues_approver", "approved_by_id <> created_by_id");
            t.HasCheckConstraint("ck_stock_issues_handover", """
                status <> 'COMPLETED' OR (signed_receipt AND coalesce(condition_note, '') ~ '[^[:space:]]'
                AND handed_over_by_id IS NOT NULL AND approved_at IS NOT NULL AND left_at IS NOT NULL
                AND completed_at IS NOT NULL AND left_at BETWEEN approved_at AND completed_at)
                """);
        });

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasColumnName("id").UseIdentityByDefaultColumn();
        builder.Property(x => x.RequestId).HasColumnName("request_id");
        builder.Property(x => x.CreatedById).HasColumnName("created_by_id");
        builder.Property(x => x.CreatedAt).HasColumnName("created_at");
        builder.Property(x => x.Status).HasColumnName("status").HasMaxLength(12)
            .HasDefaultValue(StockIssueStatus.Pending);
        builder.Property(x => x.ApprovedById).HasColumnName("approved_by_id");
        builder.Property(x => x.ApprovedAt).HasColumnName("approved_at");
        builder.Property(x => x.SignedReceipt).HasColumnName("signed_receipt").HasDefaultValue(false);
        builder.Property(x => x.ConditionNote).HasColumnName("condition_note").HasMaxLength(200);
        builder.Property(x => x.Notes).HasColumnName("notes").HasMaxLength(500);
        builder.Property(x => x.LeftAt).HasColumnName("left_at");
        builder.Property(x => x.HandedOverById).HasColumnName("handed_over_by_id");
        builder.Property(x => x.CompletedAt).HasColumnName("completed_at");
        builder.Property(x => x.RejectionReason).HasColumnName("rejection_reason").HasMaxLength(250);
        builder.Property(x => x.Version).HasColumnName("version").HasDefaultValue(1L);
        builder.Property(x => x.ClientRequestId).HasColumnName("client_request_id");

        builder.HasIndex(x => x.RequestId).IsUnique();
        builder.HasIndex(x => new { x.CreatedById, x.ClientRequestId }).IsUnique();
        builder.HasIndex(x => new { x.Status, x.CreatedAt });
        builder.HasOne(x => x.Request).WithOne()
            .HasForeignKey<StockIssue>(x => x.RequestId).OnDelete(DeleteBehavior.Restrict);

        builder.HasOne<User>().WithMany().HasForeignKey(x => x.CreatedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.ApprovedById).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.HandedOverById).OnDelete(DeleteBehavior.Restrict);

        builder.HasMany(x => x.Lines).WithOne()
            .HasForeignKey(l => l.IssueId).OnDelete(DeleteBehavior.Restrict);
    }
}
