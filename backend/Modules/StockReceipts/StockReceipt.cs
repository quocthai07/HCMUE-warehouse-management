namespace WarehouseManagement.Modules.StockReceipts;

public static class StockReceiptStatus
{
    public const string Pending = "PENDING";
    public const string Approved = "APPROVED";
    public const string Rejected = "REJECTED";
}

/// <summary>BM04 · Phiếu nhập kho. Chỉ cộng tồn hàng đạt khi quản lý duyệt.</summary>
public class StockReceipt
{
    public long Id { get; set; }
    // shortcut: lưu tên nhà cung cấp dạng chữ, chưa có bảng suppliers; tách bảng khi cần quản lý nhà cung cấp.
    public string SupplierName { get; set; } = "";
    public string DeliveryNote { get; set; } = "";
    public string? IsolationArea { get; set; }
    public string? Notes { get; set; }
    public string Status { get; set; } = StockReceiptStatus.Pending;
    public long CreatedById { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public long? ReviewedById { get; set; }
    public DateTimeOffset? ReviewedAt { get; set; }
    public string? RejectionReason { get; set; }
    public List<StockReceiptLine> Lines { get; set; } = [];

    public void Approve(long actorId, DateTimeOffset now)
    {
        Status = StockReceiptStatus.Approved;
        ReviewedById = actorId;
        ReviewedAt = now;
    }

    public void Reject(long actorId, string reason, DateTimeOffset now)
    {
        Status = StockReceiptStatus.Rejected;
        RejectionReason = reason;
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

    // RBTV6: thực nhận = đạt chuẩn + lỗi, không vượt số trên chứng từ.
    public bool IsBalanced() =>
        DocumentQuantity > 0 && AcceptedQuantity >= 0 && DamagedQuantity >= 0
        && ReceivedQuantity == AcceptedQuantity + DamagedQuantity && ReceivedQuantity <= DocumentQuantity;
}
