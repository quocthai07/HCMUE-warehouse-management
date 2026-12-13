namespace WarehouseManagement.Modules.StockIssues;

public class StockIssueLine
{
    public long IssueId { get; set; }
    public string Sku { get; set; } = "";
    public int ApprovedQuantity { get; set; }
    public int IssuedQuantity { get; set; }
}
