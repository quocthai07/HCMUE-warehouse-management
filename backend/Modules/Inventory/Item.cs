namespace WarehouseManagement.Modules.Inventory;

public class Item
{
    public string Sku { get; set; } = "";
    public long CategoryId { get; set; }
    public Category Category { get; set; } = null!;
    public string Name { get; set; } = "";
    public string Unit { get; set; } = "";
    public string? Specification { get; set; }
    public int OnHand { get; set; }
    public int Reserved { get; set; }
    public int Damaged { get; set; }
    public int MinimumStock { get; set; }
    // Ngưng áp dụng: không lập phiếu mới, giữ nguyên lịch sử.
    public bool IsActive { get; set; } = true;

    public int Available() => OnHand - Reserved;

    public bool IsLowStock() => OnHand <= MinimumStock;
}
