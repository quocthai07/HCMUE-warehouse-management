using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.StockRequests;

public class StockRequest : IDocument
{
    public long Id { get; set; }
    public long RequesterId { get; set; }
    public long CreatedById { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public string Department { get; set; } = "";
    public string Receiver { get; set; } = "";
    public string Purpose { get; set; } = "";
    public DateOnly NeededOn { get; set; }
    public string Status { get; set; } = StockRequestStatus.Pending;
    public long? ReviewedById { get; set; }
    public DateTimeOffset? ReviewedAt { get; set; }
    public string? RejectionReason { get; set; }
    public long Version { get; set; } = 1;
    public Guid? ClientRequestId { get; set; }
    public List<StockRequestLine> Lines { get; set; } = [];

    public void Approve(long actorId, DateTimeOffset now)
    {
        Status = StockRequestStatus.Approved;
        ReviewedById = actorId;
        ReviewedAt = now;
        Version++;
    }

    public void Reject(long actorId, string reason, DateTimeOffset now)
    {
        Status = StockRequestStatus.Rejected;
        RejectionReason = reason;
        ReviewedById = actorId;
        ReviewedAt = now;
        Version++;
    }

    public void RequestInfo(long actorId, string reason, DateTimeOffset now)
    {
        Status = StockRequestStatus.NeedsInfo;
        RejectionReason = reason;
        ReviewedById = actorId;
        ReviewedAt = now;
        Version++;
    }

    public void Resubmit(string department, string receiver, string purpose, DateOnly neededOn)
    {
        Department = department;
        Receiver = receiver;
        Purpose = purpose;
        NeededOn = neededOn;
        Status = StockRequestStatus.Pending;
        ReviewedById = null;
        ReviewedAt = null;
        RejectionReason = null;
        Version++;
    }

    public void Complete()
    {
        Status = StockRequestStatus.Completed;
        Version++;
    }
}
