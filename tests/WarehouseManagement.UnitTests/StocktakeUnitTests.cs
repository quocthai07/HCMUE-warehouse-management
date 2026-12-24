using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using WarehouseManagement.Common;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.Stocktakes;

namespace WarehouseManagement.UnitTests;

public class StocktakeUnitTests
{
    private static int StatusOf(ApiException ex) =>
        ((IStatusCodeHttpResult)ex.ToProblem()).StatusCode!.Value;

    // --- Kiểm tra đầu phiếu mở kiểm kê & phạm vi SKU ---

    [Theory]
    [InlineData(null, "Tổ kiểm kê 1")]
    [InlineData("   ", "Tổ kiểm kê 1")]
    [InlineData("Toàn kho", null)]
    [InlineData("Toàn kho", "  \t ")]
    public void ValidateOpenHeader_RejectsBlankFields(string? area, string? participants)
    {
        var ex = Assert.Throws<ApiException>(() => StocktakeService.ValidateOpenHeader(area, participants));
        Assert.Equal(400, StatusOf(ex));
    }

    [Fact]
    public void ValidateOpenHeader_EnforcesExactBoundaryLengths()
    {
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            StocktakeService.ValidateOpenHeader(new string('A', 121), "Tổ 1"))));
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            StocktakeService.ValidateOpenHeader("Toàn kho", new string('P', 251)))));

        var max = StocktakeService.ValidateOpenHeader(new string('A', 120), new string('P', 250));
        Assert.Equal(120, max.Area.Length);
        Assert.Equal(250, max.Participants.Length);
    }

    [Fact]
    public void ValidateRequestedSkus_RejectsEmptyBlankOrDuplicate_AndSortsOrdinal()
    {
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() => StocktakeService.ValidateRequestedSkus([]))));
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() => StocktakeService.ValidateRequestedSkus(["  "]))));
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() => StocktakeService.ValidateRequestedSkus(["LY-SU", " LY-SU "]))));

        var sorted = StocktakeService.ValidateRequestedSkus([" SO-TAY ", "LY-SU"]);
        Assert.Equal(["LY-SU", "SO-TAY"], sorted);
    }

    // --- T23: Chưa đếm (null) khác 0; khi tất cả dòng khớp sổ -> CLOSED, không sinh điều chỉnh ---

    [Fact]
    public void SubmitValidation_DistinguishesUncountedNullFromZero_AndClosesWhenAllMatched_T23()
    {
        var scope = new List<StocktakeLine>
        {
            new() { Sku = "LY-SU", ItemName = "Ly sứ", Unit = "Cái", BookQuantity = 0, StockVersion = 1 },
            new() { Sku = "SO-TAY", ItemName = "Sổ tay", Unit = "Quyển", BookQuantity = 5, StockVersion = 2 },
        };
        var scopeMap = scope.ToDictionary(l => l.Sku);
        var items = new Dictionary<string, Item>
        {
            ["LY-SU"] = new() { Sku = "LY-SU", OnHand = 0, Reserved = 0, StockVersion = 1 },
            ["SO-TAY"] = new() { Sku = "SO-TAY", OnHand = 5, Reserved = 0, StockVersion = 2 },
        };

        // Thiếu 1 dòng trong phạm vi -> 400
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            StocktakeService.ValidateSubmittedLines([new SubmitStocktakeLineDto("LY-SU", 0, null, null)], scopeMap))));

        // Gửi SKU ngoài phạm vi -> 400
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            StocktakeService.ValidateSubmittedLines(
                [new SubmitStocktakeLineDto("LY-SU", 0, null, null), new SubmitStocktakeLineDto("AO-THUN", 1, null, null)],
                scopeMap))));

        // Bỏ trống CountedQuantity = null (chưa đếm) trên dòng có tồn sổ = 0 vẫn phải bị chặn 400 (null != 0)
        var withUncounted = StocktakeService.ValidateSubmittedLines(
            [new SubmitStocktakeLineDto("LY-SU", null, null, null), new SubmitStocktakeLineDto("SO-TAY", 5, null, null)],
            scopeMap);
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            StocktakeService.EvaluateCountedLines(scope, withUncounted, items))));

        // Nhập rõ 0 cho LY-SU và 5 cho SO-TAY (khớp sổ 100%) -> AllMatched = true -> biên bản CLOSED
        var matchedInput = StocktakeService.ValidateSubmittedLines(
            [new SubmitStocktakeLineDto("LY-SU", 0, null, null), new SubmitStocktakeLineDto("SO-TAY", 5, null, null)],
            scopeMap);
        var evaluated = StocktakeService.EvaluateCountedLines(scope, matchedInput, items);
        Assert.True(evaluated.AllMatched);

        var stocktake = new Stocktake { Id = 1, CreatedById = 2, Lines = scope };
        stocktake.SubmitClosed(null);
        Assert.Equal(StocktakeStatus.Closed, stocktake.Status);
        Assert.Equal(2, stocktake.Version);
    }

    // --- 2.1: Thực đếm khớp sổ (10 == 10) thì không được đề xuất đổi tồn (15) ---

    [Fact]
    public void EvaluateCountedLines_RejectsProposedChangeWhenCountMatchesBook_2_1()
    {
        var scope = new List<StocktakeLine>
        {
            new() { Sku = "LY-SU", ItemName = "Ly sứ", Unit = "Cái", BookQuantity = 10, StockVersion = 1 },
        };
        var scopeMap = scope.ToDictionary(l => l.Sku);
        var items = new Dictionary<string, Item>
        {
            ["LY-SU"] = new() { Sku = "LY-SU", OnHand = 10, Reserved = 0, StockVersion = 1 },
        };

        var invalid = StocktakeService.ValidateSubmittedLines(
            [new SubmitStocktakeLineDto("LY-SU", CountedQuantity: 10, ProposedQuantity: 15, Reason: "Có nhập")],
            scopeMap);
        var ex = Assert.Throws<ApiException>(() => StocktakeService.EvaluateCountedLines(scope, invalid, items));
        Assert.Equal(400, StatusOf(ex));
    }

    // --- 2.2: Chỉ cho recount khi COUNTING bị cũ (StockVersion đổi) hoặc khi NEEDS_INFO ---

    [Fact]
    public void EnsureCanRecount_BlocksFreshCounting_AllowsStaleCountingAndNeedsInfo_2_2()
    {
        var line = new StocktakeLine { Sku = "LY-SU", BookQuantity = 10, StockVersion = 2 };
        var counting = new Stocktake { Id = 5, CreatedById = 2, Status = StocktakeStatus.Counting, Lines = [line] };
        var freshItems = new Dictionary<string, Item> { ["LY-SU"] = new() { Sku = "LY-SU", OnHand = 10, StockVersion = 2 } };
        var staleItems = new Dictionary<string, Item> { ["LY-SU"] = new() { Sku = "LY-SU", OnHand = 10, StockVersion = 3 } };

        // COUNTING chưa có biến động tồn -> chặn 409 INVALID_STATE
        var blocked = Assert.Throws<ApiException>(() => StocktakeService.EnsureCanRecount(counting, freshItems));
        Assert.Equal(409, StatusOf(blocked));
        Assert.Equal(ErrorCodes.InvalidState, blocked.Code);

        // COUNTING đã có biến động tồn -> cho phép đếm lại
        StocktakeService.EnsureCanRecount(counting, staleItems);

        // NEEDS_INFO -> luôn cho phép mở vòng đếm lại dù tồn chưa đổi
        var needsInfo = new Stocktake { Id = 6, CreatedById = 2, Status = StocktakeStatus.NeedsInfo, Lines = [line] };
        StocktakeService.EnsureCanRecount(needsInfo, freshItems);

        // PENDING / CLOSED / APPROVED / REJECTED -> chặn 409 INVALID_STATE
        foreach (var status in new[] { StocktakeStatus.Pending, StocktakeStatus.Closed, StocktakeStatus.Approved, StocktakeStatus.Rejected })
        {
            var other = new Stocktake { Id = 7, CreatedById = 2, Status = status, Lines = [line] };
            Assert.Equal(409, StatusOf(Assert.Throws<ApiException>(() => StocktakeService.EnsureCanRecount(other, staleItems))));
        }
    }

    [Theory]
    [InlineData(null)]
    [InlineData(false)]
    public void DiscrepancyRequiresConfirmationForEachSku_D04(bool? confirmed)
    {
        var lines = new[] { new StocktakeLine { Sku = "A", BookQuantity = 10 },
                            new StocktakeLine { Sku = "B", BookQuantity = 5 } };
        var items = lines.ToDictionary(l => l.Sku, l => new Item { Sku = l.Sku, OnHand = l.BookQuantity });
        var counts = new Dictionary<string, SubmitStocktakeLineDto>
        {
            ["A"] = new("A", 9, 9, "Thiếu một", true),
            ["B"] = new("B", 0, 0, "Mới đếm kệ A", confirmed),
        };

        var ex = Assert.Throws<ApiException>(() => StocktakeService.EvaluateCountedLines(lines, counts, items));
        Assert.Equal(400, StatusOf(ex));
        Assert.Contains("Dòng B", ex.Message);
        counts["B"] = new("B", 0, 0, "Đã hết hàng", true);
        var evaluated = StocktakeService.EvaluateCountedLines(lines, counts, items);
        Assert.True(evaluated.LinesBySku["B"].AllLocationsCounted);
    }

    // --- T24: Sổ 7, đếm 6, đề xuất 6 -> chênh -1, bắt buộc có lý do, chuyển PENDING ---

    [Fact]
    public void EvaluateCountedLines_RequiresReasonOnDiscrepancy_AndComputesMinusOneDifference_T24()
    {
        var line = new StocktakeLine { Sku = "LY-SU", ItemName = "Ly sứ", Unit = "Cái", BookQuantity = 7, StockVersion = 4 };
        var scope = new List<StocktakeLine> { line };
        var scopeMap = scope.ToDictionary(l => l.Sku);
        var items = new Dictionary<string, Item>
        {
            ["LY-SU"] = new() { Sku = "LY-SU", OnHand = 7, Reserved = 0, StockVersion = 4 },
        };

        // Thiếu lý do khi đếm lệch -> 400
        var noReason = StocktakeService.ValidateSubmittedLines(
            [new SubmitStocktakeLineDto("LY-SU", CountedQuantity: 6, ProposedQuantity: 6, Reason: "   ")],
            scopeMap);
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            StocktakeService.EvaluateCountedLines(scope, noReason, items))));

        // Thiếu mức tồn đề xuất khi đếm lệch -> 400
        var noProposed = StocktakeService.ValidateSubmittedLines(
            [new SubmitStocktakeLineDto("LY-SU", CountedQuantity: 6, ProposedQuantity: null, Reason: "Vỡ một ly")],
            scopeMap);
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() =>
            StocktakeService.EvaluateCountedLines(scope, noProposed, items))));

        // Đủ lý do và đề xuất -> AllMatched = false, chuyển PENDING, Difference = -1
        var valid = StocktakeService.ValidateSubmittedLines(
            [new SubmitStocktakeLineDto("LY-SU", CountedQuantity: 6, ProposedQuantity: 6, Reason: " Vỡ một ly ", AllLocationsCounted: true)],
            scopeMap);
        var evaluated = StocktakeService.EvaluateCountedLines(scope, valid, items);
        Assert.False(evaluated.AllMatched);
        Assert.Equal(6, evaluated.LinesBySku["LY-SU"].Counted);
        Assert.Equal(6, evaluated.LinesBySku["LY-SU"].Proposed);
        Assert.Equal("Vỡ một ly", evaluated.LinesBySku["LY-SU"].Reason);

        line.CountedQuantity = 6;
        line.ProposedQuantity = 6;
        line.Reason = "Vỡ một ly";
        var stocktake = new Stocktake { Id = 4, CreatedById = 2, Lines = scope };
        stocktake.SubmitPending("Điều chỉnh theo biên bản");
        var dto = StocktakeService.ToDto(stocktake);

        Assert.Equal("KK-0004", dto.Code);
        Assert.Equal(StocktakeStatus.Pending, dto.Status);
        Assert.Equal(-1, dto.Lines[0].Difference);
    }

    // --- T25: Đổi StockVersion trả 409 STOCKTAKE_STALE kể cả khi OnHand đã quay về đúng số cũ ---

    [Fact]
    public void EnsureSnapshotFresh_RejectsStaleStockVersionEvenWhenOnHandReturnedToSameValue_T25()
    {
        var lines = new List<StocktakeLine>
        {
            new() { Sku = "LY-SU", BookQuantity = 7, StockVersion = 3 },
        };

        // Giả lập nhập +2 rồi xuất -2: OnHand quay lại đúng bằng 7 nhưng StockVersion đã tăng lên 5
        var currentItems = new Dictionary<string, Item>
        {
            ["LY-SU"] = new() { Sku = "LY-SU", OnHand = 7, Reserved = 0, StockVersion = 5 },
        };

        var ex = Assert.Throws<ApiException>(() =>
            StocktakeService.EnsureSnapshotFresh(lines, currentItems, "Biên bản đã cũ."));
        Assert.Equal(409, StatusOf(ex));
        Assert.Equal(ErrorCodes.StocktakeStale, ex.Code);

        var problem = Assert.IsAssignableFrom<ProblemDetails>(
            Assert.IsAssignableFrom<IValueHttpResult>(ex.ToProblem()).Value);
        var staleItems = Assert.IsAssignableFrom<List<StocktakeStaleItem>>(problem.Extensions["items"]);
        Assert.Single(staleItems);
        Assert.Equal("LY-SU", staleItems[0].Sku);
        Assert.Equal(3, staleItems[0].SnapshotStockVersion);
        Assert.Equal(5, staleItems[0].CurrentStockVersion);
    }

    // --- T26 & RBTV7: Tồn đang giữ 7 -> chặn đề xuất 6 (409 BELOW_RESERVED), cho phép đề xuất 7 ---

    [Fact]
    public void EvaluateCountedLines_BlocksBelowReservedWith409_AndAllowsEqualReserved_T26_T37()
    {
        var scope = new List<StocktakeLine>
        {
            new() { Sku = "LY-SU", ItemName = "Ly sứ", Unit = "Cái", BookQuantity = 10, StockVersion = 1 },
        };
        var scopeMap = scope.ToDictionary(l => l.Sku);
        var items = new Dictionary<string, Item>
        {
            ["LY-SU"] = new() { Sku = "LY-SU", OnHand = 10, Reserved = 7, StockVersion = 1 },
        };

        // Đề xuất xuống 6 khi đang giữ chỗ 7 -> 409 BELOW_RESERVED
        var below6 = StocktakeService.ValidateSubmittedLines(
            [new SubmitStocktakeLineDto("LY-SU", CountedQuantity: 6, ProposedQuantity: 6, Reason: "Vỡ 4 ly", AllLocationsCounted: true)],
            scopeMap);
        var ex = Assert.Throws<ApiException>(() => StocktakeService.EvaluateCountedLines(scope, below6, items));
        Assert.Equal(409, StatusOf(ex));
        Assert.Equal(ErrorCodes.BelowReserved, ex.Code);

        // T26 & T37: Đếm 6 nhưng tìm thấy/bù 1 hoặc giữ mức đề xuất hợp lệ = 7 (>= Reserved 7) kèm giải trình -> hợp lệ
        var exact7 = StocktakeService.ValidateSubmittedLines(
            [new SubmitStocktakeLineDto("LY-SU", CountedQuantity: 6, ProposedQuantity: 7, Reason: "1 ly ở tủ trưng bày, chỉ giảm 3", AllLocationsCounted: true)],
            scopeMap);
        var evaluated = StocktakeService.EvaluateCountedLines(scope, exact7, items);
        Assert.False(evaluated.AllMatched);
        Assert.Equal(7, evaluated.LinesBySku["LY-SU"].Proposed);
    }

    // --- T36 & T37: Chu trình trả bổ sung -> đếm lại vòng 2 -> duyệt / từ chối & phân quyền ---

    [Fact]
    public void Stocktake_RequestInfoRecountApproveReject_AndPermissionGuards_T36_T37()
    {
        var stocktake = new Stocktake { Id = 10, CreatedById = 2, Status = StocktakeStatus.Counting };

        // Chỉ người lập (2) được gửi hoặc đếm lại; người lập không được tự duyệt (RBTV1)
        Assert.Equal(403, StatusOf(Assert.Throws<ApiException>(() =>
            StocktakeService.EnsureCreator(stocktake, actorId: 9, "Chỉ người lập."))));
        Assert.Equal(403, StatusOf(Assert.Throws<ApiException>(() =>
            StocktakeService.EnsureNotSelfReview(stocktake, actorId: 2))));
        StocktakeService.EnsureCreator(stocktake, actorId: 2, "Chỉ người lập.");
        StocktakeService.EnsureNotSelfReview(stocktake, actorId: 3);

        // Vòng 1 gửi lệch -> PENDING (v2) -> Quản lý trả bổ sung -> NEEDS_INFO (v3)
        stocktake.SubmitPending("Đề xuất vòng 1");
        Assert.Equal(StocktakeStatus.Pending, stocktake.Status);
        Assert.Equal(2, stocktake.Version);

        var t1 = new DateTimeOffset(2026, 12, 24, 7, 0, 0, TimeSpan.Zero);
        stocktake.RequestInfo(actorId: 3, reason: "Kiểm đếm lại kệ B", t1);
        Assert.Equal(StocktakeStatus.NeedsInfo, stocktake.Status);
        Assert.Equal("Kiểm đếm lại kệ B", stocktake.RejectionReason);
        Assert.Equal(3, stocktake.Version);

        // Thủ kho mở vòng 2 -> COUNTING, RoundNumber = 2, xóa thông tin duyệt cũ (v4)
        var t2 = t1.AddMinutes(15);
        stocktake.Recount(t2);
        Assert.Equal(StocktakeStatus.Counting, stocktake.Status);
        Assert.Equal(2, stocktake.RoundNumber);
        Assert.Equal(t2, stocktake.CountedAt);
        Assert.Null(stocktake.RejectionReason);
        Assert.Null(stocktake.ReviewedById);
        Assert.Null(stocktake.ProposedAction);
        Assert.Equal(4, stocktake.Version);

        // Duyệt biên bản lệch khác -> APPROVED, ghi người duyệt & người áp dụng
        stocktake.SubmitPending("Đề xuất vòng 2");
        var t3 = t2.AddMinutes(10);
        stocktake.Approve(actorId: 3, t3);
        Assert.Equal(StocktakeStatus.Approved, stocktake.Status);
        Assert.Equal(3, stocktake.ReviewedById);
        Assert.Equal(3, stocktake.AppliedById);
        Assert.Equal(t3, stocktake.AppliedAt);
        Assert.Equal(6, stocktake.Version);

        // Từ chối trên biên bản khác -> REJECTED, lưu lý do
        var rejected = new Stocktake { Id = 11, CreatedById = 2 };
        rejected.SubmitPending("Đề xuất");
        rejected.Reject(actorId: 3, reason: "Chưa đủ biên bản xác nhận", t3);
        Assert.Equal(StocktakeStatus.Rejected, rejected.Status);
        Assert.Equal("Chưa đủ biên bản xác nhận", rejected.RejectionReason);
    }
}
