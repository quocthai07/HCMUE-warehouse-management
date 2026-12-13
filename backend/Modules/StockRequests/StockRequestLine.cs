namespace WarehouseManagement.Modules.StockRequests;

public class StockRequestLine
{
    public long RequestId { get; set; }
    public string Sku { get; set; } = "";
    public int Quantity { get; set; }
    public int AvailableAtCreation { get; set; }
}
