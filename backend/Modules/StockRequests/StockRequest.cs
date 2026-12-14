namespace WarehouseManagement.Modules.StockRequests;

public class StockRequest
{
    public long Id { get; set; }
    public long RequesterId { get; set; }
    public long CreatedById { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public string Department { get; set; } = "";
    public string Receiver { get; set; } = "";
    public string? Title { get; set; }
    public string? Note { get; set; }
    public string Purpose { get; set; } = "";
    public DateOnly NeededOn { get; set; }
    public string Status { get; set; } = StockRequestStatus.Pending;
    public long? ReviewedById { get; set; }
    public DateTimeOffset? ReviewedAt { get; set; }
    public string? RejectionReason { get; set; }
    public List<StockRequestLine> Lines { get; set; } = [];

    public void Approve(long actorId, DateTimeOffset now)
    {
        Status = StockRequestStatus.Approved;
        ReviewedById = actorId;
        ReviewedAt = now;
    }

    public void Reject(long actorId, string reason, DateTimeOffset now)
    {
        Status = StockRequestStatus.Rejected;
        RejectionReason = reason;
        ReviewedById = actorId;
        ReviewedAt = now;
    }
}
