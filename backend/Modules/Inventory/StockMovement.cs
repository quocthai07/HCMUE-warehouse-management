namespace WarehouseManagement.Modules.Inventory;

public class StockMovement
{
    public long Id { get; set; }
    public string Sku { get; set; } = "";
    public string Type { get; set; } = "";
    public string DocumentId { get; set; } = "";
    public int Before { get; set; }
    public int After { get; set; }
    public long ActorId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public static StockMovement Apply(Item item, int delta, string type, string code, long actor)
    {
        var before = item.OnHand;
        var after = checked(before + delta);
        if (after < item.Reserved)
            throw Common.Rules.Conflict($"Tồn sau điều chỉnh của {item.Sku} thấp hơn lượng giữ chỗ.");
        item.OnHand = after;
        item.StockVersion++;
        return new StockMovement
        {
            Sku = item.Sku, Type = type, DocumentId = code, Before = before, After = after,
            ActorId = actor, CreatedAt = DateTimeOffset.UtcNow
        };
    }
}
