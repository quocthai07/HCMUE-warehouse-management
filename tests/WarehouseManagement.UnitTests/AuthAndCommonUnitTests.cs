using Microsoft.AspNetCore.Http;
using WarehouseManagement.Common;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.StockIssues;

namespace WarehouseManagement.UnitTests;

public class AuthAndCommonUnitTests
{
    private static int StatusOf(ApiException ex) =>
        ((IStatusCodeHttpResult)ex.ToProblem()).StatusCode!.Value;

    // --- Phân vai trò người dùng theo mô hình TPT (User / WarehouseClerk / WarehouseManager) ---

    [Fact]
    public void User_GetRole_MapsConcreteTypesToExpectedRoles()
    {
        User requester = new() { Username = "u1" };
        User clerk = new WarehouseClerk { Username = "u2" };
        User manager = new WarehouseManager { Username = "u3" };

        Assert.Equal(UserRole.REQUESTER, requester.GetRole());
        Assert.Equal(UserRole.CLERK, clerk.GetRole());
        Assert.Equal(UserRole.MANAGER, manager.GetRole());
    }

    // --- Kiểm soát phiên bản lạc quan (ETag & If-Match) ---

    [Fact]
    public void Documents_ETagOf_FormatsQuotedVersion()
    {
        var doc = new StockIssue { Id = 1, Version = 3 };
        Assert.Equal("\"3\"", Documents.ETagOf(doc));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Documents_RequireVersion_Throws428_WhenIfMatchMissing(string? ifMatch)
    {
        var doc = new StockIssue { Id = 1, Version = 2 };

        var ex = Assert.Throws<ApiException>(() => doc.RequireVersion(ifMatch));
        Assert.Equal(428, StatusOf(ex));
        Assert.Equal(ErrorCodes.PreconditionRequired, ex.Code);
    }

    [Theory]
    [InlineData("\"1\"")]
    [InlineData("2")]
    [InlineData("\"3\"")]
    public void Documents_RequireVersion_Throws412_WhenIfMatchMismatches(string ifMatch)
    {
        var doc = new StockIssue { Id = 1, Version = 2 };

        var ex = Assert.Throws<ApiException>(() => doc.RequireVersion(ifMatch));
        Assert.Equal(412, StatusOf(ex));
        Assert.Equal(ErrorCodes.VersionConflict, ex.Code);
    }

    [Theory]
    [InlineData("\"2\"")]
    [InlineData("  \"2\"  ")]
    public void Documents_RequireVersion_Succeeds_WhenETagMatches(string ifMatch)
    {
        var doc = new StockIssue { Id = 1, Version = 2 };
        doc.RequireVersion(ifMatch);
    }

    // --- Fingerprint SHA-256 cho cơ chế chống gửi lặp ---

    [Fact]
    public void Documents_Fingerprint_IsDeterministicAndSensitiveToChanges()
    {
        var fp1 = Documents.Fingerprint(new { Sku = "LY-SU", Quantity = 5 });
        var fp2 = Documents.Fingerprint(new { Sku = "LY-SU", Quantity = 5 });
        var fpDiff = Documents.Fingerprint(new { Sku = "LY-SU", Quantity = 6 });

        Assert.Equal(64, fp1.Length);
        Assert.Equal(fp1, fp2);
        Assert.NotEqual(fp1, fpDiff);
    }

    // --- AuditEvent.For: làm tròn micro giây & gắn fingerprint ---

    [Fact]
    public void AuditEvent_For_TruncatesToMicroseconds_AndEmbedsFingerprint()
    {
        var ev = AuditEvent.For(
            "STOCK_RECEIPT",
            12L,
            "CREATE",
            actorId: 3L,
            oldStatus: null,
            newStatus: "PENDING",
            before: new { onHand = 10 },
            after: new { onHand = 20 },
            fingerprint: "ABC123");

        Assert.Equal("STOCK_RECEIPT", ev.EntityType);
        Assert.Equal("12", ev.EntityKey);
        Assert.Equal(0, ev.OccurredAt.Ticks % 10);
        Assert.NotNull(ev.BeforeData);
        Assert.NotNull(ev.AfterData);
        Assert.Equal(10, ev.BeforeData!.RootElement.GetProperty("onHand").GetInt32());
        Assert.Equal(20, ev.AfterData!.RootElement.GetProperty("onHand").GetInt32());
        Assert.Equal("ABC123", ev.AfterData.RootElement.GetProperty("fingerprint").GetString());
    }

    // --- Phân trang (Paging): kiểm tra giá trị biên ---

    [Theory]
    [InlineData(0, 20)]
    [InlineData(-1, 20)]
    [InlineData(1, 0)]
    [InlineData(1, -5)]
    [InlineData(1, 101)]
    [InlineData(int.MaxValue, 20)]
    public async Task Paging_ReadAsync_RejectsOutOfRangeParameters(int page, int pageSize)
    {
        var paging = new Paging(page, pageSize);
        var source = Array.Empty<int>().AsQueryable();

        var ex = await Assert.ThrowsAsync<ApiException>(() => paging.ReadAsync(source, x => x, CancellationToken.None));
        Assert.Equal(400, StatusOf(ex));
        Assert.Equal(ErrorCodes.ValidationError, ex.Code);
    }
}
