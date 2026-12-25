using WarehouseManagement.Modules.StockIssues;

namespace WarehouseManagement.UnitTests;

public class StockIssueUnitTests
{
    [Fact]
    public void NewStockIssue_StartsPendingWithVersion1AndUnsigned()
    {
        var issue = new StockIssue { Id = 1, RequestId = 10, CreatedById = 2 };

        Assert.Equal(StockIssueStatus.Pending, issue.Status);
        Assert.Equal(1, issue.Version);
        Assert.False(issue.SignedReceipt);
        Assert.Null(issue.ApprovedById);
        Assert.Null(issue.CompletedAt);
    }

    [Fact]
    public void Approve_ThenComplete_TransitionsToReadyThenCompleted_AndIncrementsVersion()
    {
        var issue = new StockIssue { Id = 1, RequestId = 10, CreatedById = 2 };
        var approvedAt = new DateTimeOffset(2026, 12, 20, 3, 0, 0, TimeSpan.Zero);
        var leftAt = approvedAt.AddHours(1);
        var completedAt = approvedAt.AddHours(1).AddMinutes(10);

        issue.Approve(actorId: 3, now: approvedAt);

        Assert.Equal(StockIssueStatus.Ready, issue.Status);
        Assert.Equal(3, issue.ApprovedById);
        Assert.Equal(approvedAt, issue.ApprovedAt);
        Assert.Equal(2, issue.Version);

        issue.Complete(actorId: 2, conditionNote: "Nguyên vẹn", notes: "Đã ký nhận", leftAt: leftAt, now: completedAt);

        Assert.Equal(StockIssueStatus.Completed, issue.Status);
        Assert.True(issue.SignedReceipt);
        Assert.Equal("Nguyên vẹn", issue.ConditionNote);
        Assert.Equal("Đã ký nhận", issue.Notes);
        Assert.Equal(leftAt, issue.LeftAt);
        Assert.Equal(2, issue.HandedOverById);
        Assert.Equal(completedAt, issue.CompletedAt);
        Assert.Equal(3, issue.Version);
    }

    [Fact]
    public void RequestInfo_ThenResubmit_ReturnsToPendingAndIncrementsVersion()
    {
        var issue = new StockIssue { Id = 2, RequestId = 11, CreatedById = 2 };

        issue.RequestInfo("Cần xác nhận lại số lượng thực xuất");
        Assert.Equal(StockIssueStatus.NeedsInfo, issue.Status);
        Assert.Equal("Cần xác nhận lại số lượng thực xuất", issue.RejectionReason);
        Assert.Equal(2, issue.Version);

        issue.Resubmit();
        Assert.Equal(StockIssueStatus.Pending, issue.Status);
        Assert.Equal(3, issue.Version);
    }

    [Fact]
    public void Reject_SetsRejectedStatusAndReason_AndIncrementsVersion()
    {
        var issue = new StockIssue { Id = 3, RequestId = 12, CreatedById = 2 };

        issue.Reject("Sai thông tin người nhận");

        Assert.Equal(StockIssueStatus.Rejected, issue.Status);
        Assert.Equal("Sai thông tin người nhận", issue.RejectionReason);
        Assert.Equal(2, issue.Version);
    }
}
