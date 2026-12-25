using WarehouseManagement.Modules.StockReceipts;

namespace WarehouseManagement.UnitTests;

public class StockReceiptUnitTests
{
    // --- Kiểm tra cân đối số lượng dòng nhập (Document, Received, Accepted, Damaged) ---

    [Theory]
    [InlineData(20, 20, 20, 0, true)]   // Khớp chứng từ, không lỗi
    [InlineData(20, 18, 16, 2, true)]   // Thiếu hàng + có hàng lỗi, tổng nhận = đạt + lỗi
    [InlineData(10, 0, 0, 0, true)]     // Không nhận được hàng nào
    [InlineData(10, 12, 12, 0, true)]   // Nhận dư vẫn cân đối
    [InlineData(0, 0, 0, 0, false)]     // Số chứng từ phải > 0
    [InlineData(-1, 0, 0, 0, false)]    // Số chứng từ âm
    [InlineData(10, -1, 0, 0, false)]    // Received âm
    [InlineData(10, 10, 8, 1, false)]   // Received != Accepted + Damaged
    [InlineData(10, 10, -1, 11, false)] // Accepted âm
    [InlineData(10, 10, 11, -1, false)] // Damaged âm
    public void StockReceiptLine_IsBalanced_ValidatesQuantityInvariant(
        int docQty, int receivedQty, int acceptedQty, int damagedQty, bool expected)
    {
        var line = new StockReceiptLine
        {
            Sku = "LY-SU",
            DocumentQuantity = docQty,
            ReceivedQuantity = receivedQty,
            AcceptedQuantity = acceptedQty,
            DamagedQuantity = damagedQty,
        };

        Assert.Equal(expected, line.IsBalanced());
    }

    [Theory]
    [InlineData(20, 20, 0, false)] // Đủ hàng, không lỗi -> không chênh lệch
    [InlineData(20, 18, 0, true)]  // Nhận thiếu -> có chênh lệch
    [InlineData(20, 22, 0, true)]  // Nhận dư -> có chênh lệch
    [InlineData(20, 20, 2, true)]  // Đủ số lượng nhưng có hàng lỗi -> có chênh lệch
    public void StockReceiptLine_HasDiscrepancy_DetectsShortageOverageOrDamage(
        int docQty, int receivedQty, int damagedQty, bool expected)
    {
        var line = new StockReceiptLine
        {
            Sku = "LY-SU",
            DocumentQuantity = docQty,
            ReceivedQuantity = receivedQty,
            AcceptedQuantity = receivedQty - damagedQty,
            DamagedQuantity = damagedQty,
        };

        Assert.Equal(expected, line.HasDiscrepancy());
    }

    // --- Chuyển trạng thái phiếu nhập BM04 ---

    [Fact]
    public void Approve_SetsApprovedAndReviewerMetadata_AndIncrementsVersion()
    {
        var receipt = new StockReceipt { Id = 1, CreatedById = 2 };
        var now = new DateTimeOffset(2026, 12, 20, 4, 0, 0, TimeSpan.Zero);

        receipt.Approve(actorId: 3, now: now);

        Assert.Equal(StockReceiptStatus.Approved, receipt.Status);
        Assert.Equal(3, receipt.ReviewedById);
        Assert.Equal(now, receipt.ReviewedAt);
        Assert.Equal(2, receipt.Version);
    }

    [Fact]
    public void Reject_AndRequestInfo_RecordReasonAndReviewer_AndIncrementVersion()
    {
        var now = new DateTimeOffset(2026, 12, 20, 5, 0, 0, TimeSpan.Zero);

        var rejected = new StockReceipt { Id = 2, CreatedById = 2 };
        rejected.Reject(actorId: 3, reason: "Thiếu biên bản giao nhận", now: now);
        Assert.Equal(StockReceiptStatus.Rejected, rejected.Status);
        Assert.Equal("Thiếu biên bản giao nhận", rejected.RejectionReason);
        Assert.Equal(3, rejected.ReviewedById);
        Assert.Equal(now, rejected.ReviewedAt);
        Assert.Equal(2, rejected.Version);

        var needsInfo = new StockReceipt { Id = 3, CreatedById = 2 };
        needsInfo.RequestInfo(actorId: 3, reason: "Bổ sung ảnh hàng lỗi", now: now);
        Assert.Equal(StockReceiptStatus.NeedsInfo, needsInfo.Status);
        Assert.Equal("Bổ sung ảnh hàng lỗi", needsInfo.RejectionReason);
        Assert.Equal(3, needsInfo.ReviewedById);
        Assert.Equal(now, needsInfo.ReviewedAt);
        Assert.Equal(2, needsInfo.Version);
    }
}
