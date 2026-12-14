namespace WarehouseManagement.Common;

public record StatusInput(bool? Active)
{
    public bool Value() => Active ?? throw new BusinessError("Thiếu trạng thái.");
}
public record Decision(string? Reason);
public record QuantityInput(string? Sku, int Quantity);
public record LinesInput(List<QuantityInput>? Lines);
