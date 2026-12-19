namespace WarehouseManagement.Modules.StockReceipts;

public static class StockReceiptStatus
{
    public const string Pending = "PENDING";
    public const string NeedsInfo = "NEEDS_INFO";
    public const string Approved = "APPROVED";
    public const string Rejected = "REJECTED";
}

/// <summary>BM04 · Phiếu nhập kho. Chỉ cộng tồn hàng đạt khi quản lý duyệt.</summary>
public class StockReceipt
{
    public long Id { get; set; }
    // Phiếu cũ trước khi có bảng suppliers chỉ có tên, nên FK cho phép null. Phiếu mới bắt buộc ở API.
    public long? SupplierId { get; set; }
    /// <summary>Tên nhà cung cấp tại lúc lập phiếu.</summary>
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
    /// <summary>Lý do của lần từ chối hoặc trả bổ sung gần nhất.</summary>
    public string? RejectionReason { get; set; }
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
    }
}

public class StockReceiptLine
{
    public long ReceiptId { get; set; }
    public string Sku { get; set; } = "";
    public int DocumentQuantity { get; set; }
    public int ReceivedQuantity { get; set; }
    public int AcceptedQuantity { get; set; }
    public int DamagedQuantity { get; set; }

    // RBTV6: thực nhận = đạt + lỗi, các số không âm. Giao thừa hợp lệ, được giải trình bằng lý do chênh lệch.
    public bool IsBalanced() =>
        DocumentQuantity > 0 && AcceptedQuantity >= 0 && DamagedQuantity >= 0
        && ReceivedQuantity == AcceptedQuantity + DamagedQuantity;

    public bool HasDiscrepancy() => ReceivedQuantity != DocumentQuantity || DamagedQuantity > 0;
}

/// <summary>Biên bản đối soát với nhà cung cấp, chỉ ghi nối tiếp và không đổi tồn.</summary>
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
