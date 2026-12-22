using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using WarehouseManagement.Modules.Auth;

namespace WarehouseManagement.Common;

public class AuditEvent
{
    public long Id { get; set; }
    public string EntityType { get; set; } = "";
    public string EntityKey { get; set; } = "";
    public string Action { get; set; } = "";
    public long ActorId { get; set; }
    public DateTimeOffset OccurredAt { get; set; }
    public string? OldStatus { get; set; }
    public string? NewStatus { get; set; }
    public string? Reason { get; set; }
    public JsonDocument? BeforeData { get; set; }
    public JsonDocument? AfterData { get; set; }

    public static AuditEvent For(string entityType, object entityKey, string action, long actorId, string? oldStatus,
        string? newStatus, string? reason = null, object? before = null, object? after = null, string? fingerprint = null)
    {
        var data = after is null ? null : JsonSerializer.SerializeToNode(after, JsonSerializerOptions.Web);
        if (fingerprint is not null) (data ??= new JsonObject())["fingerprint"] = fingerprint;
        var now = DateTimeOffset.UtcNow;
        return new AuditEvent
        {
            EntityType = entityType,
            EntityKey = entityKey.ToString()!,
            Action = action,
            ActorId = actorId,
            OccurredAt = now.AddTicks(-(now.Ticks % 10)), // timestamptz lưu tới micro giây
            OldStatus = oldStatus,
            NewStatus = newStatus,
            Reason = reason,
            BeforeData = before is null ? null : JsonSerializer.SerializeToDocument(before, JsonSerializerOptions.Web),
            AfterData = data?.Deserialize<JsonDocument>(),
        };
    }
}

public class AuditEventConfiguration : IEntityTypeConfiguration<AuditEvent>
{
    public void Configure(EntityTypeBuilder<AuditEvent> builder)
    {
        builder.ToTable("audit_events");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasColumnName("id").UseIdentityByDefaultColumn();
        builder.Property(x => x.EntityType).HasColumnName("entity_type").HasMaxLength(40);
        builder.Property(x => x.EntityKey).HasColumnName("entity_key").HasMaxLength(64);
        builder.Property(x => x.Action).HasColumnName("action").HasMaxLength(40);
        builder.Property(x => x.ActorId).HasColumnName("actor_id");
        builder.Property(x => x.OccurredAt).HasColumnName("occurred_at");
        builder.Property(x => x.OldStatus).HasColumnName("old_status").HasMaxLength(20);
        builder.Property(x => x.NewStatus).HasColumnName("new_status").HasMaxLength(20);
        builder.Property(x => x.Reason).HasColumnName("reason").HasMaxLength(250);
        builder.Property(x => x.BeforeData).HasColumnName("before_data");
        builder.Property(x => x.AfterData).HasColumnName("after_data");

        builder.HasIndex(x => new { x.EntityType, x.EntityKey, x.OccurredAt });
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.ActorId).OnDelete(DeleteBehavior.Restrict);
    }
}
