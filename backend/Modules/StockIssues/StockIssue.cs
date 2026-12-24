using WarehouseManagement.Common;
using WarehouseManagement.Modules.StockRequests;

namespace WarehouseManagement.Modules.StockIssues;

public class StockIssue : IDocument
{
    public long Id { get; set; }
    public long RequestId { get; set; }
    public StockRequest Request { get; set; } = null!;
    public long CreatedById { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public string Status { get; set; } = StockIssueStatus.Pending;
    public long? ApprovedById { get; set; }
    public DateTimeOffset? ApprovedAt { get; set; }
    public bool SignedReceipt { get; set; }
    public string? ConditionNote { get; set; }
    public string? Notes { get; set; }
    public DateTimeOffset? LeftAt { get; set; }
    public long? HandedOverById { get; set; }
    public DateTimeOffset? CompletedAt { get; set; }
    public string? RejectionReason { get; set; }
    public long Version { get; set; } = 1;
    public Guid? ClientRequestId { get; set; }
    public List<StockIssueLine> Lines { get; set; } = [];

    public void Approve(long actorId, DateTimeOffset now)
    {
        Status = StockIssueStatus.Ready;
        ApprovedById = actorId;
        ApprovedAt = now;
        Version++;
    }

    public void Reject(string reason)
    {
        Status = StockIssueStatus.Rejected;
        RejectionReason = reason;
        Version++;
    }

    public void RequestInfo(string reason)
    {
        Status = StockIssueStatus.NeedsInfo;
        RejectionReason = reason;
        Version++;
    }

    public void Resubmit()
    {
        Status = StockIssueStatus.Pending;
        Version++;
    }

    public void Complete(long actorId, string conditionNote, string? notes, DateTimeOffset leftAt, DateTimeOffset now)
    {
        Status = StockIssueStatus.Completed;
        SignedReceipt = true;
        ConditionNote = conditionNote;
        Notes = notes;
        LeftAt = leftAt;
        HandedOverById = actorId;
        CompletedAt = now;
        Version++;
    }
}
