using System.ComponentModel.DataAnnotations;

namespace WarehouseManagement.Modules.StockReceipts;

public class Supplier
{
    public long Id { get; set; }
    [MaxLength(120)] public string Name { get; set; } = "";
    [MaxLength(120)] public string? Contact { get; set; }
    [MaxLength(20)] public string? Phone { get; set; }
    [MaxLength(250)] public string? Address { get; set; }
    public bool Active { get; set; } = true;
}

public class Receipt
{
    public long Id { get; set; }
    public long SupplierId { get; set; }
    [MaxLength(120)] public string Reference { get; set; } = "";
    [MaxLength(250)] public string Title { get; set; } = "";
    [MaxLength(500)] public string? Note { get; set; }
    [MaxLength(250)] public string? Quarantine { get; set; }
    public DateOnly Date { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public long CreatedBy { get; set; }
    public long? ReviewedBy { get; set; }
    public DateTimeOffset? ReviewedAt { get; set; }
    [MaxLength(500)] public string? DecisionReason { get; set; }
    public string Status { get; set; } = "PENDING";
    public List<ReceiptLine> Lines { get; set; } = [];
}

public class ReceiptLine
{
    public long ReceiptId { get; set; }
    public string Sku { get; set; } = "";
    public int Expected { get; set; }
    public int Received { get; set; }
    public int Accepted { get; set; }
    public int Damaged { get; set; }
}
