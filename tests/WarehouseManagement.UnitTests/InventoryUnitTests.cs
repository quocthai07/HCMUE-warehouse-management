using WarehouseManagement.Modules.Inventory;

namespace WarehouseManagement.UnitTests;

public class InventoryUnitTests
{
    [Theory]
    [InlineData(10, 0, 10)]
    [InlineData(10, 7, 3)]
    [InlineData(10, 10, 0)]
    public void Item_Available_ReturnsOnHandMinusReserved(int onHand, int reserved, int expected)
    {
        var item = new Item { Sku = "LY-SU", OnHand = onHand, Reserved = reserved };
        Assert.Equal(expected, item.Available());
    }

    [Theory]
    [InlineData(0, 5, true)]
    [InlineData(4, 5, true)]
    [InlineData(5, 5, true)]   // Đúng bằng ngưỡng tồn tối thiểu vẫn cảnh báo
    [InlineData(6, 5, false)]  // Vượt ngưỡng 1 đơn vị là tồn bình thường
    [InlineData(0, 0, true)]
    public void Item_IsLowStock_EvaluatesBoundaryAtMinimumStock(int onHand, int minimumStock, bool expectedLow)
    {
        var item = new Item { Sku = "MOC-KHOA", OnHand = onHand, MinimumStock = minimumStock };
        Assert.Equal(expectedLow, item.IsLowStock());
    }

    [Fact]
    public void Item_IsLowStock_UsesOnHandEvenWhenReserved()
    {
        var item = new Item
        {
            Sku = "LY-SU",
            OnHand = 10,
            Reserved = 9,
            MinimumStock = 5,
        };

        Assert.Equal(1, item.Available());
        Assert.False(item.IsLowStock());
    }

    [Fact]
    public void StockChange_DefaultsDamagedToZero_AndPreservesSignedDeltas()
    {
        var issue = new StockChange("LY-SU", Quantity: -7, Reserved: -7);
        var receipt = new StockChange("LY-SU", Quantity: 16, Reserved: 0, Damaged: 2);

        Assert.Equal(0, issue.Damaged);
        Assert.Equal(-7, issue.Quantity);
        Assert.Equal(-7, issue.Reserved);
        Assert.Equal(16, receipt.Quantity);
        Assert.Equal(2, receipt.Damaged);
    }
}
