using System.ComponentModel.DataAnnotations;

namespace WarehouseManagement.Modules.Stocktakes;

public class Stocktake
{
    public long Id { get; set; }
    [MaxLength(120)] public string Area { get; set; } = "";
    [MaxLength(250)] public string Title { get; set; } = "";
    [MaxLength(500)] public string? Reason { get; set; }
    [MaxLength(500)] public string? Note { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public long CreatedBy { get; set; }
    public long? ReviewedBy { get; set; }
    public DateTimeOffset? ReviewedAt { get; set; }
    [MaxLength(500)] public string? DecisionReason { get; set; }
    public string Status { get; set; } = "PENDING";
    public List<StocktakeLine> Lines { get; set; } = [];
}

public class StocktakeLine
{
    public long StocktakeId { get; set; }
    public string Sku { get; set; } = "";
    public int Book { get; set; }
    public int Counted { get; set; }
    public long StockVersion { get; set; }
}
