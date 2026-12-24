using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.Stocktakes;

public static class StocktakeStatus
{
    public const string Counting = "COUNTING";
    public const string Pending = "PENDING";
    public const string NeedsInfo = "NEEDS_INFO";
    public const string Approved = "APPROVED";
    public const string Rejected = "REJECTED";
    public const string Closed = "CLOSED";
}

/// <summary>BM05. CountedAt là mốc chụp tồn của vòng đếm hiện tại.</summary>
public class Stocktake : IDocument
{
    public long Id { get; set; }
    public string Area { get; set; } = "";
    public DateTimeOffset CountedAt { get; set; }
    public string Participants { get; set; } = "";
    public int RoundNumber { get; set; } = 1;
    public string? ProposedAction { get; set; }
    public string Status { get; set; } = StocktakeStatus.Counting;
    public long CreatedById { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public long? ReviewedById { get; set; }
    public DateTimeOffset? ReviewedAt { get; set; }
    public string? RejectionReason { get; set; }
    public long? AppliedById { get; set; }
    public DateTimeOffset? AppliedAt { get; set; }
    public long Version { get; set; } = 1;
    public Guid? ClientRequestId { get; set; }
    public List<StocktakeLine> Lines { get; set; } = [];

    public void SubmitClosed(string? proposedAction)
    {
        ProposedAction = proposedAction;
        Status = StocktakeStatus.Closed;
        Version++;
    }

    public void SubmitPending(string? proposedAction)
    {
        ProposedAction = proposedAction;
        Status = StocktakeStatus.Pending;
        Version++;
    }

    public void Recount(DateTimeOffset countedAt)
    {
        RoundNumber++;
        CountedAt = countedAt;
        ProposedAction = null;
        Status = StocktakeStatus.Counting;
        ReviewedById = null;
        ReviewedAt = null;
        RejectionReason = null;
        Version++;
    }

    public void Approve(long actorId, DateTimeOffset now)
    {
        Status = StocktakeStatus.Approved;
        ReviewedById = actorId;
        ReviewedAt = now;
        AppliedById = actorId;
        AppliedAt = now;
        RejectionReason = null;
        Version++;
    }

    public void Reject(long actorId, string reason, DateTimeOffset now)
    {
        Status = StocktakeStatus.Rejected;
        ReviewedById = actorId;
        ReviewedAt = now;
        RejectionReason = reason;
        Version++;
    }

    public void RequestInfo(long actorId, string reason, DateTimeOffset now)
    {
        Status = StocktakeStatus.NeedsInfo;
        ReviewedById = actorId;
        ReviewedAt = now;
        RejectionReason = reason;
        Version++;
    }
}

public class StocktakeLine
{
    public long StocktakeId { get; set; }
    public string Sku { get; set; } = "";
    public string ItemName { get; set; } = "";
    public string Unit { get; set; } = "";
    public int BookQuantity { get; set; }

    /// <summary>Item.StockVersion tại mốc. Khác giá trị hiện tại nghĩa là tồn đã đổi, phải đếm lại.</summary>
    public long StockVersion { get; set; }

    /// <summary>null là chưa đếm, 0 là đã đếm và không còn hàng.</summary>
    public int? CountedQuantity { get; set; }

    /// <summary>Đếm trừ sổ, do CSDL tính.</summary>
    public int? Difference { get; private set; }
    public int? ProposedQuantity { get; set; }
    public string? Reason { get; set; }

    /// <summary>Xác nhận của thủ kho ở vòng hiện tại. Null khi chưa xác nhận, dòng khớp sổ hoặc dữ liệu cũ.</summary>
    public bool? AllLocationsCounted { get; set; }
}
