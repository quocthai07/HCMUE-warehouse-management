using WarehouseManagement.Modules.StockRequests;

namespace WarehouseManagement.Modules.StockIssues;

public class StockIssue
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
    /// <summary>Lý do của lần từ chối hoặc trả bổ sung gần nhất.</summary>
    public string? RejectionReason { get; set; }
    public List<StockIssueLine> Lines { get; set; } = [];

    public void Approve(long actorId, DateTimeOffset now)
    {
        Status = StockIssueStatus.Ready;
        ApprovedById = actorId;
        ApprovedAt = now;
    }

    // shortcut: chưa lưu người từ chối/trả bổ sung, sẽ ghi vào audit_events khi có migration M2.
    public void Reject(string reason)
    {
        Status = StockIssueStatus.Rejected;
        RejectionReason = reason;
    }

    public void RequestInfo(string reason)
    {
        Status = StockIssueStatus.NeedsInfo;
        RejectionReason = reason;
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
    }
}
