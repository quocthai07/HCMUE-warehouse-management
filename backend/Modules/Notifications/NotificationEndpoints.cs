using System.Security.Claims;
using WarehouseManagement.Common;
using WarehouseManagement.Data;
using WarehouseManagement.Modules.StockRequests;

namespace WarehouseManagement.Modules.Notifications;

/// <summary>EntityType và EntityId dẫn về chứng từ, nơi quyền được kiểm tra lại khi mở.</summary>
public record NotificationDto(long Id, string EntityType, long EntityId, string Action, string? Status, string? Reason, DateTimeOffset OccurredAt);

public static class NotificationEndpoints
{
    /// <summary>Việc người khác vừa làm trên các phiếu mà vai trò hiện tại được đọc, mới nhất trước.</summary>
    public static void MapNotificationEndpoints(this RouteGroupBuilder api) =>
        api.MapGet("/notifications", (DateTimeOffset? since, [AsParameters] Paging paging, ClaimsPrincipal user,
            WarehouseDbContext db, CancellationToken ct) =>
        {
            var (actorId, role) = (user.ActorId(), user.ActorRole());
            var requests = StockRequestService.ApplyVisibilityScope(db.Set<StockRequest>(), actorId, role).Select(r => r.Id.ToString());
            string[] shared = role == "REQUESTER" ? [] : ["STOCK_ISSUE", "STOCK_RECEIPT", "STOCKTAKE"];
            var events = db.Set<AuditEvent>().Where(e => e.ActorId != actorId &&
                (shared.Contains(e.EntityType) || (e.EntityType == "STOCK_REQUEST" && requests.Contains(e.EntityKey))));
            if (since is { } time)
            {
                var after = time.ToUniversalTime();
                events = events.Where(e => e.OccurredAt > after);
            }

            return paging.ReadAsync(events.OrderByDescending(e => e.OccurredAt).ThenByDescending(e => e.Id)
                    .Select(e => new { e.Id, e.EntityType, e.EntityKey, e.Action, e.NewStatus, e.Reason, e.OccurredAt }),
                e => new NotificationDto(e.Id, e.EntityType, long.Parse(e.EntityKey), e.Action, e.NewStatus, e.Reason, e.OccurredAt), ct);
        });
}
