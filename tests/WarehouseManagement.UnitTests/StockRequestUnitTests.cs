using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using WarehouseManagement.Common;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockRequests;

namespace WarehouseManagement.UnitTests;

public class StockRequestUnitTests
{
    private static int StatusOf(ApiException ex) =>
        ((IStatusCodeHttpResult)ex.ToProblem()).StatusCode!.Value;

    // --- T10: Kiểm tra thông tin đầu phiếu (Bộ phận, Người nhận, Mục đích) ---

    [Theory]
    [InlineData(null, "Nguyễn Văn A", "Hội thảo")]
    [InlineData("   ", "Nguyễn Văn A", "Hội thảo")]
    [InlineData("Khoa CNTT", null, "Hội thảo")]
    [InlineData("Khoa CNTT", "   ", "Hội thảo")]
    [InlineData("Khoa CNTT", "Nguyễn Văn A", null)]
    [InlineData("Khoa CNTT", "Nguyễn Văn A", "\t\n ")]
    public void ValidateHeader_RejectsEmptyOrWhitespaceFields_T10(string? department, string? receiver, string? purpose)
    {
        var ex = Assert.Throws<ApiException>(() => StockRequestService.ValidateHeader(department, receiver, purpose));
        Assert.Equal(400, StatusOf(ex));
        Assert.Equal(ErrorCodes.ValidationError, ex.Code);
    }

    [Fact]
    public void ValidateHeader_RejectsOverlengthFields_AndTrimsValidInput_T10()
    {
        var d121 = new string('D', 121);
        var r121 = new string('R', 121);
        var p251 = new string('P', 251);

        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() => StockRequestService.ValidateHeader(d121, "Người nhận", "Mục đích"))));
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() => StockRequestService.ValidateHeader("Bộ phận", r121, "Mục đích"))));
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() => StockRequestService.ValidateHeader("Bộ phận", "Người nhận", p251))));

        var (dept, recv, purp) = StockRequestService.ValidateHeader("  Khoa CNTT  ", "  Thầy An  ", "  Đón đoàn khách  ");
        Assert.Equal("Khoa CNTT", dept);
        Assert.Equal("Thầy An", recv);
        Assert.Equal("Đón đoàn khách", purp);
    }

    [Fact]
    public void ValidateHeader_AcceptsExactBoundaryLengths_T10()
    {
        // Phân tích giá trị biên (Boundary Value Analysis): min = 1, max = 120 / 120 / 250
        var min = StockRequestService.ValidateHeader("A", "B", "C");
        Assert.Equal(1, min.Department.Length);
        Assert.Equal(1, min.Receiver.Length);
        Assert.Equal(1, min.Purpose.Length);

        var max = StockRequestService.ValidateHeader(
            new string('D', 120),
            new string('R', 120),
            new string('P', 250));
        Assert.Equal(120, max.Department.Length);
        Assert.Equal(120, max.Receiver.Length);
        Assert.Equal(250, max.Purpose.Length);
    }

    // --- T10 & RBTV3: Kiểm tra danh sách dòng hàng BM02 ---

    [Fact]
    public void ValidateAndMapLines_RejectsNullEmptyOrNullElement_T10()
    {
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() => StockRequestService.ValidateAndMapLines(null))));
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() => StockRequestService.ValidateAndMapLines([]))));
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() => StockRequestService.ValidateAndMapLines([null]))));
    }

    [Theory]
    [InlineData(null, 2)]
    [InlineData("   ", 2)]
    [InlineData("LY-SU", 0)]
    [InlineData("LY-SU", -5)]
    public void ValidateAndMapLines_RejectsBlankSkuOrNonPositiveQuantity_T10(string? sku, int quantity)
    {
        var lines = new List<CreateStockRequestLineDto?> { new(sku, quantity) };
        var ex = Assert.Throws<ApiException>(() => StockRequestService.ValidateAndMapLines(lines));
        Assert.Equal(400, StatusOf(ex));
    }

    [Fact]
    public void ValidateAndMapLines_RejectsDuplicateSkuAfterTrimming_T10()
    {
        var lines = new List<CreateStockRequestLineDto?>
        {
            new("LY-SU", 3),
            new("  LY-SU  ", 2),
        };
        var ex = Assert.Throws<ApiException>(() => StockRequestService.ValidateAndMapLines(lines));
        Assert.Equal(400, StatusOf(ex));
        Assert.Contains("LY-SU", ex.Message);
    }

    [Fact]
    public void ValidateAndMapLines_MapsAndTrimsValidLines()
    {
        var lines = new List<CreateStockRequestLineDto?>
        {
            new("  LY-SU ", 7),
            new("SO-TAY", 2),
        };
        var mapped = StockRequestService.ValidateAndMapLines(lines);
        Assert.Equal(2, mapped.Count);
        Assert.Equal(7, mapped["LY-SU"]);
        Assert.Equal(2, mapped["SO-TAY"]);
    }

    // --- T10 & T28: Mốc ngày theo giờ Việt Nam (UTC+7) sát biên nửa đêm ---

    [Fact]
    public void DateVietnam_AndValidateNeededOn_RespectVietnamMidnightBoundary_T10_T28()
    {
        // 2026-12-23 16:59:59 UTC == 2026-12-23 23:59:59 ICT (UTC+7)
        var beforeMidnightVn = new DateTimeOffset(2026, 12, 23, 16, 59, 59, TimeSpan.Zero);
        Assert.Equal(new DateOnly(2026, 12, 23), StockRequestService.DateVietnam(beforeMidnightVn));

        // 2026-12-23 17:00:00 UTC == 2026-12-24 00:00:00 ICT (đã sang ngày 24 ở Việt Nam dù UTC vẫn là 23)
        var atMidnightVn = new DateTimeOffset(2026, 12, 23, 17, 0, 0, TimeSpan.Zero);
        Assert.Equal(new DateOnly(2026, 12, 24), StockRequestService.DateVietnam(atMidnightVn));

        // Gửi ngày 23/12 đúng lúc vừa sang 00:00 ngày 24/12 giờ VN phải bị chặn (400)
        var ex = Assert.Throws<ApiException>(() =>
            StockRequestService.ValidateNeededOn(new DateOnly(2026, 12, 23), atMidnightVn));
        Assert.Equal(400, StatusOf(ex));

        // Ngày hôm nay theo giờ VN (24/12) và ngày mai (25/12) đều hợp lệ
        StockRequestService.ValidateNeededOn(new DateOnly(2026, 12, 24), atMidnightVn);
        StockRequestService.ValidateNeededOn(new DateOnly(2026, 12, 25), atMidnightVn);
    }

    // --- T14: Lý do từ chối BM02 ---

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   \t\r\n  ")]
    public void ValidateRejectionReason_RejectsBlankReason_T14(string? raw)
    {
        var ex = Assert.Throws<ApiException>(() => StockRequestService.ValidateRejectionReason(raw));
        Assert.Equal(400, StatusOf(ex));
    }

    [Fact]
    public void ValidateRejectionReason_RejectsOver250Chars_AndAcceptsExactBoundaryLengths_T14()
    {
        var over250 = new string('X', 251);
        Assert.Equal(400, StatusOf(Assert.Throws<ApiException>(() => StockRequestService.ValidateRejectionReason(over250))));

        // Giá trị biên hợp lệ: 1 ký tự và đúng 250 ký tự (kèm khoảng trắng hai đầu)
        Assert.Equal("A", StockRequestService.ValidateRejectionReason(" A "));
        var exact250 = new string('A', 250);
        Assert.Equal(exact250, StockRequestService.ValidateRejectionReason($"  {exact250}  "));
    }

    // --- T11, T14, T45: Chuyển trạng thái StockRequest, Version và ETag / If-Match ---

    [Fact]
    public void StockRequest_ApproveAndComplete_TransitionsAndIncrementsVersion_T11()
    {
        var request = new StockRequest { Id = 5, RequesterId = 10, CreatedById = 10 };
        var reviewedAt = new DateTimeOffset(2026, 12, 24, 2, 0, 0, TimeSpan.Zero);

        Assert.Equal(StockRequestStatus.Pending, request.Status);
        Assert.Equal(1, request.Version);
        Assert.Equal("\"1\"", Documents.ETagOf(request));

        request.Approve(actorId: 3, reviewedAt);
        Assert.Equal(StockRequestStatus.Approved, request.Status);
        Assert.Equal(3, request.ReviewedById);
        Assert.Equal(reviewedAt, request.ReviewedAt);
        Assert.Equal(2, request.Version);
        Assert.Equal("\"2\"", Documents.ETagOf(request));

        request.Complete();
        Assert.Equal(StockRequestStatus.Completed, request.Status);
        Assert.Equal(3, request.Version);
    }

    [Fact]
    public void StockRequest_Reject_SetsReasonReviewerAndIncrementsVersion_T14()
    {
        var request = new StockRequest { Id = 6, RequesterId = 10, CreatedById = 10 };
        var reviewedAt = new DateTimeOffset(2026, 12, 24, 3, 0, 0, TimeSpan.Zero);

        request.Reject(actorId: 3, reason: "Không đủ ngân sách sự kiện", reviewedAt);
        Assert.Equal(StockRequestStatus.Rejected, request.Status);
        Assert.Equal("Không đủ ngân sách sự kiện", request.RejectionReason);
        Assert.Equal(3, request.ReviewedById);
        Assert.Equal(reviewedAt, request.ReviewedAt);
        Assert.Equal(2, request.Version);
    }

    [Fact]
    public void RequireVersion_EnforcesMissing428AndStale412ETag_T45()
    {
        var request = new StockRequest { Id = 1, Version = 2 };

        var missing = Assert.Throws<ApiException>(() => request.RequireVersion(null));
        Assert.Equal(428, StatusOf(missing));
        Assert.Equal(ErrorCodes.PreconditionRequired, missing.Code);

        var blank = Assert.Throws<ApiException>(() => request.RequireVersion("   "));
        Assert.Equal(428, StatusOf(blank));

        var stale = Assert.Throws<ApiException>(() => request.RequireVersion("\"1\""));
        Assert.Equal(412, StatusOf(stale));
        Assert.Equal(ErrorCodes.VersionConflict, stale.Code);

        // Đúng phiên bản hiện tại (kể cả có khoảng trắng hai đầu) thì cho qua
        request.RequireVersion(" \"2\" ");
    }

    // --- T03 & RBTV1: Chặn tự duyệt phiếu do chính mình lập hoặc đứng tên ---

    [Fact]
    public void EnsureNotSelfReview_BlocksCreatorAndRequester_AllowsOtherManager_T03()
    {
        var request = new StockRequest { Id = 10, RequesterId = 11, CreatedById = 12 };

        var byRequester = Assert.Throws<ApiException>(() =>
            StockRequestService.EnsureNotSelfReview(request, actorId: 11, "Không được tự duyệt."));
        Assert.Equal(403, StatusOf(byRequester));

        var byCreator = Assert.Throws<ApiException>(() =>
            StockRequestService.EnsureNotSelfReview(request, actorId: 12, "Không được tự duyệt."));
        Assert.Equal(403, StatusOf(byCreator));

        StockRequestService.EnsureNotSelfReview(request, actorId: 99, "Không được tự duyệt.");
    }

    // --- T07: Phạm vi xem BM02 theo từng vai trò (REQUESTER / CLERK / MANAGER) ---

    [Fact]
    public void ApplyVisibilityScope_FiltersCorrectlyPerRole_T07()
    {
        var data = new List<StockRequest>
        {
            new() { Id = 1, RequesterId = 10, CreatedById = 10, Status = StockRequestStatus.Pending },
            new() { Id = 2, RequesterId = 10, CreatedById = 10, Status = StockRequestStatus.Approved },
            new() { Id = 3, RequesterId = 10, CreatedById = 10, Status = StockRequestStatus.Rejected },
            new() { Id = 4, RequesterId = 20, CreatedById = 20, Status = StockRequestStatus.Completed },
            new() { Id = 5, RequesterId = 20, CreatedById = 20, Status = StockRequestStatus.Pending },
        }.AsQueryable();

        // REQUESTER 10 chỉ thấy phiếu của chính mình (Id 1, 2, 3), không thấy phiếu của người 20
        var requesterIds = StockRequestService.ApplyVisibilityScope(data, actorId: 10, role: "REQUESTER")
            .Select(r => r.Id).OrderBy(x => x).ToArray();
        Assert.Equal([1L, 2L, 3L], requesterIds);

        // CLERK chỉ thấy APPROVED và COMPLETED (Id 2, 4)
        var clerkIds = StockRequestService.ApplyVisibilityScope(data, actorId: 2, role: "CLERK")
            .Select(r => r.Id).OrderBy(x => x).ToArray();
        Assert.Equal([2L, 4L], clerkIds);

        // MANAGER thấy toàn bộ 5 phiếu
        var managerIds = StockRequestService.ApplyVisibilityScope(data, actorId: 3, role: "MANAGER")
            .Select(r => r.Id).OrderBy(x => x).ToArray();
        Assert.Equal([1L, 2L, 3L, 4L, 5L], managerIds);

        // Vai trò lạ không thấy phiếu nào
        Assert.Empty(StockRequestService.ApplyVisibilityScope(data, actorId: 10, role: "GUEST"));
    }

    // --- Bổ trợ T42 (Unit scope): chuẩn hóa dấu vân tay nội dung & kiểm tra khóa UUID rỗng ---
    // Lưu ý phạm vi: các kịch bản giao dịch DB (gửi lặp trả phiếu cũ, 409 REQUEST_KEY_REUSED,
    // khóa đồng thời FOR UPDATE / advisory lock, ReadCommitted, ReserveAsync) thuộc bộ integration test (tests/verify-demo.py).

    [Fact]
    public void DocumentsFingerprint_SupportsIdempotencyPayloadComparison_T42()
    {
        var first = new CreateStockRequestRequest(
            "Khoa CNTT", "Thầy An", "Hội nghị", new DateOnly(2026, 12, 30),
            [new CreateStockRequestLineDto("LY-SU", 5)], Guid.NewGuid());
        var replaySamePayload = first with { ClientRequestId = Guid.NewGuid() };
        var alteredQuantity = first with { Lines = [new CreateStockRequestLineDto("LY-SU", 6)] };

        var fp1 = Documents.Fingerprint(first with { ClientRequestId = null });
        var fp2 = Documents.Fingerprint(replaySamePayload with { ClientRequestId = null });
        var fpChanged = Documents.Fingerprint(alteredQuantity with { ClientRequestId = null });

        Assert.Equal(fp1, fp2);
        Assert.NotEqual(fp1, fpChanged);
    }

    [Fact]
    public async Task FindCreatedAsync_RejectsNullOrEmptyClientRequestIdBeforeTouchingDb_T42()
    {
        WarehouseManagement.Data.WarehouseDbContext nullDb = null!;

        var missing = await Assert.ThrowsAsync<ApiException>(() =>
            nullDb.FindCreatedAsync<StockRequest>("STOCK_REQUEST", 10, null, "fp", CancellationToken.None));
        Assert.Equal(400, StatusOf(missing));

        var empty = await Assert.ThrowsAsync<ApiException>(() =>
            nullDb.FindCreatedAsync<StockRequest>("STOCK_REQUEST", 10, Guid.Empty, "fp", CancellationToken.None));
        Assert.Equal(400, StatusOf(empty));
    }

    // --- T44: Đọc thông tin người thao tác từ JWT Claims an toàn ---

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("abc")]
    [InlineData("0")]
    [InlineData("-7")]
    public void ClaimsPrincipal_ActorId_RejectsInvalidSubClaim_T44(string? sub)
    {
        var claims = sub is null ? Array.Empty<Claim>() : [new Claim("sub", sub)];
        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, "Bearer"));
        var ex = Assert.Throws<ApiException>(() => principal.ActorId());
        Assert.Equal(401, StatusOf(ex));
    }

    [Fact]
    public void ClaimsPrincipal_ActorIdAndRole_ParseValidClaims_AndRejectMissingRole_T44()
    {
        var valid = new ClaimsPrincipal(new ClaimsIdentity([new Claim("sub", "42"), new Claim("role", "MANAGER")], "Bearer"));
        Assert.Equal(42L, valid.ActorId());
        Assert.Equal("MANAGER", valid.ActorRole());

        var noRole = new ClaimsPrincipal(new ClaimsIdentity([new Claim("sub", "42")], "Bearer"));
        Assert.Equal(401, StatusOf(Assert.Throws<ApiException>(() => noRole.ActorRole())));
    }

    // --- T09 & T12: Cấu trúc ProblemDetails (code + danh sách StockShortage theo SKU) cho Frontend BM02 ---

    [Fact]
    public void ApiException_ToProblem_IncludesStockShortageItems_T09_T12()
    {
        var shortages = new List<StockShortage>
        {
            new("LY-SU", Requested: 7, Available: 3),
            new("SO-TAY", Requested: 6, Available: 5),
        };

        var exception = new ApiException(
            409,
            "Không đủ tồn khả dụng để lập đề xuất.",
            ErrorCodes.InsufficientStock,
            shortages);

        var result = exception.ToProblem();

        var status = Assert.IsAssignableFrom<IStatusCodeHttpResult>(result);
        Assert.Equal(409, status.StatusCode);

        var value = Assert.IsAssignableFrom<IValueHttpResult>(result);
        var details = Assert.IsAssignableFrom<ProblemDetails>(value.Value);

        Assert.Equal("Không đủ tồn khả dụng để lập đề xuất.", details.Title);
        Assert.Equal(ErrorCodes.InsufficientStock, details.Extensions["code"]);
        Assert.Same(shortages, details.Extensions["items"]);

        // Khi không có code và items (ví dụ 403), extensions không sinh khóa thừa
        var forbidden = new ApiException(403, "Không được tự duyệt.");
        var forbiddenDetails = Assert.IsAssignableFrom<ProblemDetails>(
            Assert.IsAssignableFrom<IValueHttpResult>(forbidden.ToProblem()).Value);
        Assert.False(forbiddenDetails.Extensions.ContainsKey("code"));
        Assert.False(forbiddenDetails.Extensions.ContainsKey("items"));
    }
}
