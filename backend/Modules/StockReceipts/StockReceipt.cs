using WarehouseManagement.Common;

namespace WarehouseManagement.Modules.StockReceipts;

public static class StockReceiptStatus
{
    public const string Pending = "PENDING";
    public const string NeedsInfo = "NEEDS_INFO";
    public const string Approved = "APPROVED";
    public const string Rejected = "REJECTED";
}

public class StockReceipt : IDocument
{
    public long Id { get; set; }
    public long? SupplierId { get; set; }
    public string SupplierName { get; set; } = "";
    public string? DeliveredBy { get; set; }
    public DateOnly? DeliveredOn { get; set; }
    public string DeliveryNote { get; set; } = "";
    public string? DiscrepancyReason { get; set; }
    public string? IsolationArea { get; set; }
    public string? Notes { get; set; }
    public string Status { get; set; } = StockReceiptStatus.Pending;
    public long CreatedById { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public long? ReviewedById { get; set; }
    public DateTimeOffset? ReviewedAt { get; set; }
    public string? RejectionReason { get; set; }
    public long Version { get; set; } = 1;
    public Guid? ClientRequestId { get; set; }
    public List<StockReceiptLine> Lines { get; set; } = [];
    public List<StockReceiptReconciliation> Reconciliations { get; set; } = [];

    public void Approve(long actorId, DateTimeOffset now) => Review(StockReceiptStatus.Approved, actorId, null, now);

    public void Reject(long actorId, string reason, DateTimeOffset now) => Review(StockReceiptStatus.Rejected, actorId, reason, now);

    public void RequestInfo(long actorId, string reason, DateTimeOffset now) => Review(StockReceiptStatus.NeedsInfo, actorId, reason, now);

    void Review(string status, long actorId, string? reason, DateTimeOffset now)
    {
        Status = status;
        RejectionReason = reason ?? RejectionReason;
        ReviewedById = actorId;
        ReviewedAt = now;
        Version++;
    }
}

public class StockReceiptLine
{
    public long ReceiptId { get; set; }
    public string Sku { get; set; } = "";
    public string ItemName { get; set; } = "";
    public string Unit { get; set; } = "";
    public int DocumentQuantity { get; set; }
    public int ReceivedQuantity { get; set; }
    public int AcceptedQuantity { get; set; }
    public int DamagedQuantity { get; set; }

    public bool IsBalanced() =>
        DocumentQuantity > 0 && AcceptedQuantity >= 0 && DamagedQuantity >= 0
        && ReceivedQuantity == AcceptedQuantity + DamagedQuantity;

    public bool HasDiscrepancy() => ReceivedQuantity != DocumentQuantity || DamagedQuantity > 0;
}

public class StockReceiptReconciliation
{
    public long Id { get; set; }
    public long ReceiptId { get; set; }
    public string ContactName { get; set; } = "";
    public DateTimeOffset OccurredAt { get; set; }
    public string Outcome { get; set; } = "";
    public string ActionTaken { get; set; } = "";
    public long RecordedById { get; set; }
    public DateTimeOffset RecordedAt { get; set; }
}
