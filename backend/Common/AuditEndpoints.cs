using System.Text.Json.Nodes;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.Auth;

namespace WarehouseManagement.Common;

public record AuditEventDto(long Id, string EntityType, string EntityKey, string Action, long ActorId, string ActorName,
    DateTimeOffset OccurredAt, string? OldStatus, string? NewStatus, string? Reason, JsonNode? Before, JsonNode? After);

public static class AuditEndpoints
{
    /// <summary>Nhật ký quản trị, mới nhất trước. from, to là ngày theo giờ Việt Nam, tính cả hai đầu.</summary>
    public static void MapAuditEndpoints(this RouteGroupBuilder api) =>
        api.MapGet("/audit-events", (string? entityType, string? entityKey, string? action, DateOnly? from, DateOnly? to,
            [AsParameters] Paging paging, WarehouseDbContext db, CancellationToken ct) =>
        {
            if (from > to) throw new ApiException(400, "Ngày bắt đầu không được sau ngày kết thúc.");
            var events = db.Set<AuditEvent>().AsNoTracking();
            if (!string.IsNullOrWhiteSpace(entityType)) events = events.Where(e => e.EntityType == entityType);
            if (!string.IsNullOrWhiteSpace(entityKey)) events = events.Where(e => e.EntityKey == entityKey);
            if (!string.IsNullOrWhiteSpace(action)) events = events.Where(e => e.Action == action);
            if (from is { } first)
            {
                var start = StartOfDay(first);
                events = events.Where(e => e.OccurredAt >= start);
            }
            if (to is { } last && last < DateOnly.MaxValue)
            {
                var end = StartOfDay(last.AddDays(1));
                events = events.Where(e => e.OccurredAt < end);
            }

            return paging.ReadAsync(
                from e in events
                join actor in db.Set<User>() on e.ActorId equals actor.Id
                orderby e.OccurredAt descending, e.Id descending
                select new { Event = e, actor.FullName },
                x => new AuditEventDto(x.Event.Id, x.Event.EntityType, x.Event.EntityKey, x.Event.Action, x.Event.ActorId, x.FullName,
                    x.Event.OccurredAt, x.Event.OldStatus, x.Event.NewStatus, x.Event.Reason, Read(x.Event.BeforeData), Read(x.Event.AfterData)), ct);
        }).RequireAuthorization(p => p.RequireRole("MANAGER"));

    static DateTimeOffset StartOfDay(DateOnly day) =>
        new DateTimeOffset(day.ToDateTime(TimeOnly.MinValue), TimeSpan.FromHours(7)).ToUniversalTime();

    static JsonNode? Read(JsonDocument? data)
    {
        var node = data?.Deserialize<JsonNode>();
        (node as JsonObject)?.Remove("fingerprint"); // chỉ để chống tạo trùng
        return node is JsonObject { Count: 0 } ? null : node;
    }
}
