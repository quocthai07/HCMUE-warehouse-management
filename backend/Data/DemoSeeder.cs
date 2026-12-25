using System.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using WarehouseManagement.Common;
using WarehouseManagement.Modules.Auth;
using WarehouseManagement.Modules.Inventory;
using WarehouseManagement.Modules.StockIssues;
using WarehouseManagement.Modules.StockReceipts;
using WarehouseManagement.Modules.StockRequests;
using WarehouseManagement.Modules.Stocktakes;

namespace WarehouseManagement.Data;

public sealed class DemoSeeder(WarehouseDbContext db, StockService stock, PasswordHasher<User> hasher, IConfiguration configuration)
{
    static readonly TimeZoneInfo VietnamTz = TimeZoneInfo.FindSystemTimeZoneById("Asia/Ho_Chi_Minh");

    public async Task RunAsync(string mode)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted);
        // Two seed commands against the same new database must make a single opening balance.
        await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(1464421976)");
        if (await db.Set<User>().AnyAsync() || await db.Set<Category>().AnyAsync())
        {
            Console.WriteLine("CSDL đã có dữ liệu. Muốn nạp lại từ đầu, hãy dùng CSDL thử mới.");
            return;
        }
        var password = configuration["Demo:Password"];
        if (string.IsNullOrWhiteSpace(password))
            throw new InvalidOperationException("Thiếu Demo__Password để tạo tài khoản mẫu.");

        if (mode == "demo")
        {
            await SeedDemoAsync(password);
            await tx.CommitAsync();
            Console.WriteLine("Đã nạp bộ dữ liệu demo đầy đủ (8 tài khoản, 10 mặt hàng, 3 NCC, BM02/BM03/BM04/BM05 và sổ biến động).");
            return;
        }

        var requester = new User { Username = "demo_yeucau", FullName = "Người yêu cầu", Department = "CLB HCMUE" };
        var clerk = new WarehouseClerk { Username = "demo_thukho", FullName = "Thủ kho", Department = "Kho", Area = "Kho quà", Shift = "Ngày" };
        var manager = new WarehouseManager { Username = "demo_quanly", FullName = "Quản lý", Department = "Kho", ApprovalLevel = "Quản lý" };
        foreach (var user in new User[] { requester, clerk, manager })
        {
            user.PasswordHash = hasher.HashPassword(user, password);
            db.Add(user);
        }

        var mug = new Item { Sku = "LY-SU", Name = "Ly sứ HCMUE", Category = new Category { Name = "Đồ uống" },
            Unit = "Cái", OnHand = 10, MinimumStock = 3 };
        var notebook = new Item { Sku = "SO-TAY", Name = "Sổ tay HCMUE", Category = new Category { Name = "Văn phòng phẩm" },
            Unit = "Quyển", OnHand = 5, MinimumStock = 1 };
        db.AddRange(mug, notebook);
        await db.SaveChangesAsync();
        stock.OpenLedger(manager.Id, [mug, notebook]);
        await db.SaveChangesAsync();

        StockRequest? fixture = null;
        if (mode == "issue-fixture")
        {
            var now = DateTimeOffset.UtcNow;
            fixture = new StockRequest
            {
                RequesterId = requester.Id,
                CreatedById = requester.Id,
                Department = requester.Department,
                Purpose = "Quà hội thảo",
                Receiver = "Nguyễn Minh Anh",
                CreatedAt = now,
                NeededOn = VnDate(now).AddDays(1),
                Lines = [new() { Sku = "LY-SU", ItemName = mug.Name, Unit = mug.Unit, Quantity = 7, AvailableAtCreation = mug.Available() }],
            };
            db.Add(fixture);
            await db.SaveChangesAsync(); // sổ biến động cần mã phiếu
            var approval = AuditEvent.For("STOCK_REQUEST", fixture.Id, "APPROVE", manager.Id, StockRequestStatus.Pending, StockRequestStatus.Approved);
            db.Add(approval);
            await stock.ReserveAsync(approval, fixture.Lines.ToDictionary(l => l.Sku, l => l.Quantity), CancellationToken.None);
            fixture.Approve(manager.Id, now);
            await db.SaveChangesAsync();
        }
        await tx.CommitAsync();
        Console.WriteLine(fixture is null ? "Đã nạp tồn đầu kỳ." :
            $"Đã nạp BM02 DX-{fixture.Id:D4} (requestId={fixture.Id}), giữ 7 ly.");
    }

    async Task SeedDemoAsync(string password)
    {
        var now = TruncateMicros(DateTimeOffset.UtcNow);
        DateTimeOffset At(int daysAgo, int plusHours = 0) => TruncateMicros(now.AddDays(-daysAgo).AddHours(plusHours));

        // 1. Tài khoản (8 tài khoản: 3 demo chuẩn + 4 tài khoản nghiệp vụ + 1 tài khoản đã khóa)
        var demoRequester = new User { Username = "demo_yeucau", FullName = "Người yêu cầu", Department = "CLB HCMUE" };
        var demoClerk = new WarehouseClerk { Username = "demo_thukho", FullName = "Thủ kho", Department = "Phòng CSVC", Area = "Kho quà tặng", Shift = "Sáng" };
        var demoManager = new WarehouseManager { Username = "demo_quanly", FullName = "Quản lý kho", Department = "Phòng CSVC", ApprovalLevel = "Trưởng phòng" };
        var reqMinhAnh = new User { Username = "nguyen.minhanh", FullName = "Nguyễn Minh Anh", Department = "Phòng CTSV" };
        var reqQuocHuy = new User { Username = "tran.quochuy", FullName = "Trần Nguyễn Hoàng Thái", Department = "Khoa CNTT" };
        var clerkThiMai = new WarehouseClerk { Username = "le.thimai", FullName = "Lê Thị Mai", Department = "Phòng CSVC", Area = "Kho ấn phẩm", Shift = "Chiều" };
        var mgrHoangAn = new WarehouseManager { Username = "pham.hoangan", FullName = "Phạm Hoàng An", Department = "Phòng CSVC", ApprovalLevel = "Phó trưởng phòng" };
        var lockedUser = new User { Username = "cuu.nhanvien", FullName = "Đỗ Văn Minh", Department = "Khoa Toán - Tin", IsActive = false };

        var allUsers = new User[] { demoRequester, demoClerk, demoManager, reqMinhAnh, reqQuocHuy, clerkThiMai, mgrHoangAn, lockedUser };
        foreach (var user in allUsers)
        {
            user.PasswordHash = hasher.HashPassword(user, password);
            db.Add(user);
        }

        // 2. Danh mục & Mặt hàng (5 danh mục, 10 mặt hàng)
        var catDrink = new Category { Name = "Đồ uống" };
        var catStationery = new Category { Name = "Văn phòng phẩm" };
        var catApparel = new Category { Name = "Trang phục" };
        var catAccessory = new Category { Name = "Túi & Phụ kiện" };
        var catSouvenir = new Category { Name = "Quà lưu niệm" };

        var items = new[]
        {
            new Item { Sku = "LY-SU", Name = "Ly sứ HCMUE", Category = catDrink, Unit = "Cái", Specification = "Sứ Minh Long trắng 350ml, in logo trường", OnHand = 40, MinimumStock = 10 },
            new Item { Sku = "BINH-GIU-NHIET", Name = "Bình giữ nhiệt HCMUE", Category = catDrink, Unit = "Cái", Specification = "Inox 304 dung tích 500ml, màu xanh dương", OnHand = 25, MinimumStock = 8 },
            new Item { Sku = "SO-TAY", Name = "Sổ tay bìa da HCMUE", Category = catStationery, Unit = "Quyển", Specification = "Khổ A5, 200 trang giấy kem, dập nổi logo", OnHand = 50, MinimumStock = 15 },
            new Item { Sku = "BUT-KY", Name = "Bút ký kim loại khắc logo", Category = catStationery, Unit = "Cây", Specification = "Mực gel xanh, vỏ hợp kim đen bóng", OnHand = 80, MinimumStock = 20 },
            new Item { Sku = "AO-POLO", Name = "Áo polo đồng phục sự kiện", Category = catApparel, Unit = "Cái", Specification = "Vải cá sấu cotton, size L, thêu logo ngực trái", OnHand = 30, MinimumStock = 10 },
            new Item { Sku = "TUI-CANVAS", Name = "Túi vải canvas HCMUE", Category = catAccessory, Unit = "Cái", Specification = "Vải bố dày 35x40cm, in lụa 2 mặt", OnHand = 45, MinimumStock = 12 },
            new Item { Sku = "MOC-KHOA", Name = "Móc khóa mica logo trường", Category = catAccessory, Unit = "Cái", Specification = "Mica trong 2 lớp, khoen inox chống gỉ", OnHand = 12, MinimumStock = 15 },
            new Item { Sku = "HUY-HIEU", Name = "Huy hiệu đồng HCMUE", Category = catSouvenir, Unit = "Cái", Specification = "Hợp kim mạ vàng, cài ghim sau, kèm hộp nhung", OnHand = 40, MinimumStock = 10 },
            new Item { Sku = "BIEU-TRUNG", Name = "Biểu trưng pha lê hội nghị", Category = catSouvenir, Unit = "Cái", Specification = "Pha lê K9 cao 18cm, hộp lót lụa đỏ", OnHand = 8, MinimumStock = 5 },
            new Item { Sku = "LICH-BAN-2025", Name = "Lịch để bàn 2025", Category = catStationery, Unit = "Cuốn", Specification = "Ấn phẩm cũ đã ngừng cấp phát", OnHand = 0, MinimumStock = 5, IsActive = false },
        };
        db.AddRange(items);

        // 3. Nhà cung cấp (3 NCC)
        var supMinhLong = new Supplier { Name = "Công ty TNHH Minh Long I", ContactName = "Nguyễn Hoàng Nam", Phone = "02838221100", Address = "333 Hưng Lộc, Thuận An, Bình Dương" };
        var supThienLong = new Supplier { Name = "Tập đoàn Thiên Long", ContactName = "Võ Thị Bích Ngọc", Phone = "02837505555", Address = "Lô 6-8-10-12 Đường số 3, KCN Tân Tạo, TP.HCM" };
        var supXuongMay = new Supplier { Name = "Xưởng May & Quà tặng ĐHSP", ContactName = "Trần Minh Tuấn", Phone = "0909123456", Address = "280 An Dương Vương, Quận 5, TP.HCM" };
        db.AddRange(supMinhLong, supThienLong, supXuongMay);

        await db.SaveChangesAsync();

        // 4. Mốc mở sổ (10 ngày trước)
        var t0 = At(10);
        stock.OpenLedger(demoManager.Id, items);
        foreach (var entry in db.ChangeTracker.Entries<AuditEvent>().Where(e => e.State == EntityState.Added))
            entry.Entity.OccurredAt = t0;
        foreach (var entry in db.ChangeTracker.Entries<StockMovement>().Where(e => e.State == EntityState.Added))
            entry.Entity.PostedAt = t0;
        await db.SaveChangesAsync();

        var itemBySku = items.ToDictionary(i => i.Sku);

        // 5. BM04 PN-0001 (APPROVED, 7 ngày trước — có hàng lỗi + khu cách ly)
        var snap = await SnapshotItemsAsync();
        var tPn1Create = At(7);
        var tPn1Approve = At(7, 2);
        var pn1 = new StockReceipt
        {
            SupplierId = supMinhLong.Id,
            SupplierName = supMinhLong.Name,
            DeliveredBy = "Lê Văn Dũng",
            DeliveredOn = VnDate(tPn1Create),
            DeliveryNote = "GH-ML-2026-014",
            DiscrepancyReason = "Thiếu 2 ly so với chứng từ và 2 ly bị sứt men ở thùng số 2.",
            IsolationArea = "Kệ K1 - Khu cách ly hàng lỗi",
            Notes = "Đã chụp ảnh biên bản giao nhận cùng tài xế.",
            CreatedById = demoClerk.Id,
            CreatedAt = tPn1Create,
            ClientRequestId = Guid.NewGuid(),
            Lines =
            [
                new() { Sku = "LY-SU", ItemName = itemBySku["LY-SU"].Name, Unit = itemBySku["LY-SU"].Unit, DocumentQuantity = 20, ReceivedQuantity = 18, AcceptedQuantity = 16, DamagedQuantity = 2 },
                new() { Sku = "SO-TAY", ItemName = itemBySku["SO-TAY"].Name, Unit = itemBySku["SO-TAY"].Unit, DocumentQuantity = 15, ReceivedQuantity = 15, AcceptedQuantity = 15, DamagedQuantity = 0 },
            ],
        };
        db.Add(pn1);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_RECEIPT", pn1.Id, "CREATE", demoClerk.Id, null, StockReceiptStatus.Pending, tPn1Create));
        var pn1ApproveEv = AuditAt("STOCK_RECEIPT", pn1.Id, "APPROVE", demoManager.Id, StockReceiptStatus.Pending, StockReceiptStatus.Approved, tPn1Approve,
            before: pn1.Lines.ToDictionary(l => l.Sku, l => snap[l.Sku].OnHand),
            after: pn1.Lines.ToDictionary(l => l.Sku, l => snap[l.Sku].OnHand + l.AcceptedQuantity));
        db.Add(pn1ApproveEv);
        await stock.MoveAsync(pn1ApproveEv, StockMovementKind.Receipt,
            [new StockChange("LY-SU", 16, 0, 2), new StockChange("SO-TAY", 15, 0, 0)], CancellationToken.None);
        pn1.Approve(demoManager.Id, tPn1Approve);
        await db.SaveChangesAsync();

        // 6. BM02 DX-0001 (COMPLETED) + BM03 PX-0001 (COMPLETED) — 6 đến 5 ngày trước
        snap = await SnapshotItemsAsync();
        var tDx1Create = At(6);
        var tDx1Approve = At(6, 2);
        var dx1 = new StockRequest
        {
            RequesterId = demoRequester.Id,
            CreatedById = demoRequester.Id,
            Department = demoRequester.Department,
            Receiver = "Nguyễn Thu Hà",
            Purpose = "Quà tặng diễn giả Hội thảo Khoa học Sinh viên 2026",
            CreatedAt = tDx1Create,
            NeededOn = VnDate(tDx1Create).AddDays(2),
            ClientRequestId = Guid.NewGuid(),
            Lines =
            [
                new() { Sku = "LY-SU", ItemName = snap["LY-SU"].Name, Unit = snap["LY-SU"].Unit, Quantity = 10, AvailableAtCreation = snap["LY-SU"].Available() },
                new() { Sku = "BUT-KY", ItemName = snap["BUT-KY"].Name, Unit = snap["BUT-KY"].Unit, Quantity = 15, AvailableAtCreation = snap["BUT-KY"].Available() },
            ],
        };
        db.Add(dx1);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_REQUEST", dx1.Id, "CREATE", demoRequester.Id, null, StockRequestStatus.Pending, tDx1Create));
        var dx1ApproveEv = AuditAt("STOCK_REQUEST", dx1.Id, "APPROVE", demoManager.Id, StockRequestStatus.Pending, StockRequestStatus.Approved, tDx1Approve);
        db.Add(dx1ApproveEv);
        await stock.ReserveAsync(dx1ApproveEv, dx1.Lines.ToDictionary(l => l.Sku, l => l.Quantity), CancellationToken.None);
        dx1.Approve(demoManager.Id, tDx1Approve);
        await db.SaveChangesAsync();

        var tPx1Create = At(5);
        var tPx1Approve = At(5, 2);
        var tPx1Complete = At(5, 5);
        var px1 = new StockIssue
        {
            RequestId = dx1.Id,
            CreatedById = demoClerk.Id,
            CreatedAt = tPx1Create,
            ClientRequestId = Guid.NewGuid(),
            Lines = dx1.Lines.Select(l => new StockIssueLine { Sku = l.Sku, ItemName = l.ItemName, Unit = l.Unit, ApprovedQuantity = l.Quantity, IssuedQuantity = l.Quantity }).ToList(),
        };
        db.Add(px1);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_ISSUE", px1.Id, "CREATE", demoClerk.Id, null, StockIssueStatus.Pending, tPx1Create));
        px1.Approve(demoManager.Id, tPx1Approve);
        db.Add(AuditAt("STOCK_ISSUE", px1.Id, "APPROVE", demoManager.Id, StockIssueStatus.Pending, StockIssueStatus.Ready, tPx1Approve));
        await db.SaveChangesAsync();

        snap = await SnapshotItemsAsync();
        var px1CompleteEv = AuditAt("STOCK_ISSUE", px1.Id, "COMPLETE", demoClerk.Id, StockIssueStatus.Ready, StockIssueStatus.Completed, tPx1Complete,
            before: px1.Lines.ToDictionary(l => l.Sku, l => snap[l.Sku].OnHand),
            after: px1.Lines.ToDictionary(l => l.Sku, l => snap[l.Sku].OnHand - l.IssuedQuantity));
        db.Add(px1CompleteEv);
        await stock.IssueReservedAsync(px1CompleteEv, px1.Lines.ToDictionary(l => l.Sku, l => l.IssuedQuantity), CancellationToken.None);
        px1.Complete(demoClerk.Id, "Nguyên vẹn, đủ hộp và tem logo", "Người nhận đã ký biên bản bàn giao.", tPx1Complete.AddMinutes(-15), tPx1Complete);
        dx1.Complete();
        db.Add(AuditAt("STOCK_REQUEST", dx1.Id, "COMPLETE", demoClerk.Id, StockRequestStatus.Approved, StockRequestStatus.Completed, tPx1Complete));
        await db.SaveChangesAsync();

        // 7. BM02 DX-0002 (REJECTED, 5 ngày trước)
        snap = await SnapshotItemsAsync();
        var tDx2Create = At(5, 1);
        var tDx2Reject = At(5, 3);
        var dx2 = new StockRequest
        {
            RequesterId = reqMinhAnh.Id,
            CreatedById = reqMinhAnh.Id,
            Department = reqMinhAnh.Department,
            Receiver = "Nguyễn Minh Anh",
            Purpose = "Quà giao lưu CLB sinh viên cuối tuần",
            CreatedAt = tDx2Create,
            NeededOn = VnDate(tDx2Create).AddDays(3),
            ClientRequestId = Guid.NewGuid(),
            Lines = [new() { Sku = "BIEU-TRUNG", ItemName = snap["BIEU-TRUNG"].Name, Unit = snap["BIEU-TRUNG"].Unit, Quantity = 6, AvailableAtCreation = snap["BIEU-TRUNG"].Available() }],
        };
        db.Add(dx2);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_REQUEST", dx2.Id, "CREATE", reqMinhAnh.Id, null, StockRequestStatus.Pending, tDx2Create));
        const string dx2Reason = "Biểu trưng pha lê chỉ cấp cho hội nghị cấp trường, vui lòng đổi sang ly sứ hoặc sổ tay.";
        dx2.Reject(demoManager.Id, dx2Reason, tDx2Reject);
        db.Add(AuditAt("STOCK_REQUEST", dx2.Id, "REJECT", demoManager.Id, StockRequestStatus.Pending, StockRequestStatus.Rejected, tDx2Reject, dx2Reason));
        await db.SaveChangesAsync();

        // 8. BM05 KK-0001 (CLOSED — khớp sổ, 5 ngày trước, sau khi PX-0001 bàn giao)
        snap = await SnapshotItemsAsync();
        var tKk1 = At(5, 6);
        var kk1 = new Stocktake
        {
            Area = "Kệ B - Văn phòng phẩm",
            CountedAt = tKk1,
            Participants = "Lê Thị Mai, Nguyễn Văn Bình",
            CreatedById = clerkThiMai.Id,
            CreatedAt = tKk1,
            ClientRequestId = Guid.NewGuid(),
            Lines =
            [
                new() { Sku = "SO-TAY", ItemName = snap["SO-TAY"].Name, Unit = snap["SO-TAY"].Unit, BookQuantity = snap["SO-TAY"].OnHand, StockVersion = snap["SO-TAY"].StockVersion, CountedQuantity = snap["SO-TAY"].OnHand, ProposedQuantity = snap["SO-TAY"].OnHand },
                new() { Sku = "BUT-KY", ItemName = snap["BUT-KY"].Name, Unit = snap["BUT-KY"].Unit, BookQuantity = snap["BUT-KY"].OnHand, StockVersion = snap["BUT-KY"].StockVersion, CountedQuantity = snap["BUT-KY"].OnHand, ProposedQuantity = snap["BUT-KY"].OnHand },
            ],
        };
        kk1.SubmitClosed("Thực đếm khớp sổ, không cần điều chỉnh.");
        db.Add(kk1);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCKTAKE", kk1.Id, "CREATE", clerkThiMai.Id, null, StocktakeStatus.Counting, tKk1));
        db.Add(AuditAt("STOCKTAKE", kk1.Id, "SUBMIT", clerkThiMai.Id, StocktakeStatus.Counting, StocktakeStatus.Closed, tKk1.AddMinutes(30)));
        await db.SaveChangesAsync();

        // 9. BM04 PN-0002 (REJECTED, 4 ngày trước)
        var tPn2Create = At(4);
        var tPn2Reject = At(4, 2);
        var pn2 = new StockReceipt
        {
            SupplierId = supThienLong.Id,
            SupplierName = supThienLong.Name,
            DeliveredBy = "Phạm Văn Hải",
            DeliveredOn = VnDate(tPn2Create),
            DeliveryNote = "GH-TL-2026-089",
            Notes = "Chưa có phiếu xuất kho gốc từ NCC.",
            CreatedById = clerkThiMai.Id,
            CreatedAt = tPn2Create,
            ClientRequestId = Guid.NewGuid(),
            Lines = [new() { Sku = "BUT-KY", ItemName = itemBySku["BUT-KY"].Name, Unit = itemBySku["BUT-KY"].Unit, DocumentQuantity = 20, ReceivedQuantity = 20, AcceptedQuantity = 20, DamagedQuantity = 0 }],
        };
        db.Add(pn2);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_RECEIPT", pn2.Id, "CREATE", clerkThiMai.Id, null, StockReceiptStatus.Pending, tPn2Create));
        const string pn2Reason = "Thiếu biên bản giao nhận có chữ ký và đóng dấu của nhà cung cấp.";
        pn2.Reject(mgrHoangAn.Id, pn2Reason, tPn2Reject);
        db.Add(AuditAt("STOCK_RECEIPT", pn2.Id, "REJECT", mgrHoangAn.Id, StockReceiptStatus.Pending, StockReceiptStatus.Rejected, tPn2Reject, pn2Reason));
        await db.SaveChangesAsync();

        // 10. BM05 KK-0002 (APPROVED — điều chỉnh LY-SU -2, 3 ngày trước)
        snap = await SnapshotItemsAsync();
        var tKk2Create = At(3);
        var tKk2Submit = At(3, 1);
        var tKk2Approve = At(3, 2);
        var lyBook = snap["LY-SU"].OnHand;
        var kk2 = new Stocktake
        {
            Area = "Kệ A - Đồ uống",
            CountedAt = tKk2Create,
            Participants = "Thủ kho, Phạm Hoàng An",
            CreatedById = demoClerk.Id,
            CreatedAt = tKk2Create,
            ClientRequestId = Guid.NewGuid(),
            Lines =
            [
                new()
                {
                    Sku = "LY-SU", ItemName = snap["LY-SU"].Name, Unit = snap["LY-SU"].Unit,
                    BookQuantity = lyBook, StockVersion = snap["LY-SU"].StockVersion,
                    CountedQuantity = lyBook - 2, ProposedQuantity = lyBook - 2,
                    Reason = "2 ly bị nứt men trong quá trình sắp xếp lại kệ.",
                    AllLocationsCounted = true,
                },
                new()
                {
                    Sku = "BINH-GIU-NHIET", ItemName = snap["BINH-GIU-NHIET"].Name, Unit = snap["BINH-GIU-NHIET"].Unit,
                    BookQuantity = snap["BINH-GIU-NHIET"].OnHand, StockVersion = snap["BINH-GIU-NHIET"].StockVersion,
                    CountedQuantity = snap["BINH-GIU-NHIET"].OnHand, ProposedQuantity = snap["BINH-GIU-NHIET"].OnHand,
                },
            ],
        };
        kk2.SubmitPending("Đề xuất điều chỉnh giảm 2 ly sứ bị nứt men.");
        db.Add(kk2);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCKTAKE", kk2.Id, "CREATE", demoClerk.Id, null, StocktakeStatus.Counting, tKk2Create));
        db.Add(AuditAt("STOCKTAKE", kk2.Id, "SUBMIT", demoClerk.Id, StocktakeStatus.Counting, StocktakeStatus.Pending, tKk2Submit));
        var kk2Changed = kk2.Lines.Where(l => l.ProposedQuantity!.Value != snap[l.Sku].OnHand).ToList();
        var kk2ApproveEv = AuditAt("STOCKTAKE", kk2.Id, "APPROVE", demoManager.Id, StocktakeStatus.Pending, StocktakeStatus.Approved, tKk2Approve,
            before: kk2Changed.ToDictionary(l => l.Sku, l => snap[l.Sku].OnHand),
            after: kk2Changed.ToDictionary(l => l.Sku, l => l.ProposedQuantity!.Value));
        db.Add(kk2ApproveEv);
        await stock.MoveAsync(kk2ApproveEv, StockMovementKind.Adjustment, [new StockChange("LY-SU", -2, 0)], CancellationToken.None);
        kk2.Approve(demoManager.Id, tKk2Approve);
        await db.SaveChangesAsync();

        // 11. BM02 DX-0003 (APPROVED) + BM03 PX-0002 (READY — sẵn sàng bàn giao), 3 ngày trước
        snap = await SnapshotItemsAsync();
        var tDx3Create = At(3, 4);
        var tDx3Approve = At(3, 5);
        var dx3 = new StockRequest
        {
            RequesterId = reqMinhAnh.Id,
            CreatedById = reqMinhAnh.Id,
            Department = reqMinhAnh.Department,
            Receiver = "Nguyễn Minh Anh",
            Purpose = "Quà tặng Ngày hội Tư vấn Tuyển sinh 2026",
            CreatedAt = tDx3Create,
            NeededOn = VnDate(tDx3Create).AddDays(5),
            ClientRequestId = Guid.NewGuid(),
            Lines =
            [
                new() { Sku = "BINH-GIU-NHIET", ItemName = snap["BINH-GIU-NHIET"].Name, Unit = snap["BINH-GIU-NHIET"].Unit, Quantity = 5, AvailableAtCreation = snap["BINH-GIU-NHIET"].Available() },
                new() { Sku = "TUI-CANVAS", ItemName = snap["TUI-CANVAS"].Name, Unit = snap["TUI-CANVAS"].Unit, Quantity = 10, AvailableAtCreation = snap["TUI-CANVAS"].Available() },
            ],
        };
        db.Add(dx3);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_REQUEST", dx3.Id, "CREATE", reqMinhAnh.Id, null, StockRequestStatus.Pending, tDx3Create));
        var dx3ApproveEv = AuditAt("STOCK_REQUEST", dx3.Id, "APPROVE", demoManager.Id, StockRequestStatus.Pending, StockRequestStatus.Approved, tDx3Approve);
        db.Add(dx3ApproveEv);
        await stock.ReserveAsync(dx3ApproveEv, dx3.Lines.ToDictionary(l => l.Sku, l => l.Quantity), CancellationToken.None);
        dx3.Approve(demoManager.Id, tDx3Approve);
        await db.SaveChangesAsync();

        var tPx2Create = At(2, 1);
        var tPx2Approve = At(2, 3);
        var px2 = new StockIssue
        {
            RequestId = dx3.Id,
            CreatedById = demoClerk.Id,
            CreatedAt = tPx2Create,
            ClientRequestId = Guid.NewGuid(),
            Lines = dx3.Lines.Select(l => new StockIssueLine { Sku = l.Sku, ItemName = l.ItemName, Unit = l.Unit, ApprovedQuantity = l.Quantity, IssuedQuantity = l.Quantity }).ToList(),
        };
        db.Add(px2);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_ISSUE", px2.Id, "CREATE", demoClerk.Id, null, StockIssueStatus.Pending, tPx2Create));
        px2.Approve(mgrHoangAn.Id, tPx2Approve);
        db.Add(AuditAt("STOCK_ISSUE", px2.Id, "APPROVE", mgrHoangAn.Id, StockIssueStatus.Pending, StockIssueStatus.Ready, tPx2Approve));
        await db.SaveChangesAsync();

        // 12. BM02 DX-0004 (APPROVED, thủ kho lập hộ cho Khoa CNTT) + BM03 PX-0003 (PENDING — chờ duyệt)
        snap = await SnapshotItemsAsync();
        var tDx4Create = At(2);
        var tDx4Approve = At(2, 2);
        var dx4 = new StockRequest
        {
            RequesterId = reqQuocHuy.Id,
            CreatedById = demoClerk.Id,
            Department = reqQuocHuy.Department,
            Receiver = "Trần Quốc Huy",
            Purpose = "Đồng phục và sổ tay cho Ban tổ chức Hội thi Tin học Trẻ",
            CreatedAt = tDx4Create,
            NeededOn = VnDate(tDx4Create).AddDays(4),
            ClientRequestId = Guid.NewGuid(),
            Lines =
            [
                new() { Sku = "AO-POLO", ItemName = snap["AO-POLO"].Name, Unit = snap["AO-POLO"].Unit, Quantity = 8, AvailableAtCreation = snap["AO-POLO"].Available() },
                new() { Sku = "SO-TAY", ItemName = snap["SO-TAY"].Name, Unit = snap["SO-TAY"].Unit, Quantity = 10, AvailableAtCreation = snap["SO-TAY"].Available() },
            ],
        };
        db.Add(dx4);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_REQUEST", dx4.Id, "CREATE", demoClerk.Id, null, StockRequestStatus.Pending, tDx4Create));
        var dx4ApproveEv = AuditAt("STOCK_REQUEST", dx4.Id, "APPROVE", mgrHoangAn.Id, StockRequestStatus.Pending, StockRequestStatus.Approved, tDx4Approve);
        db.Add(dx4ApproveEv);
        await stock.ReserveAsync(dx4ApproveEv, dx4.Lines.ToDictionary(l => l.Sku, l => l.Quantity), CancellationToken.None);
        dx4.Approve(mgrHoangAn.Id, tDx4Approve);
        await db.SaveChangesAsync();

        var tPx3Create = At(1, 1);
        var px3 = new StockIssue
        {
            RequestId = dx4.Id,
            CreatedById = demoClerk.Id,
            CreatedAt = tPx3Create,
            ClientRequestId = Guid.NewGuid(),
            Lines = dx4.Lines.Select(l => new StockIssueLine { Sku = l.Sku, ItemName = l.ItemName, Unit = l.Unit, ApprovedQuantity = l.Quantity, IssuedQuantity = l.Quantity }).ToList(),
        };
        db.Add(px3);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_ISSUE", px3.Id, "CREATE", demoClerk.Id, null, StockIssueStatus.Pending, tPx3Create));
        await db.SaveChangesAsync();

        // 13. BM02 DX-0005 (APPROVED, chưa lập BM03 — 1 ngày trước)
        snap = await SnapshotItemsAsync();
        var tDx5Create = At(1);
        var tDx5Approve = At(1, 2);
        var dx5 = new StockRequest
        {
            RequesterId = demoRequester.Id,
            CreatedById = demoRequester.Id,
            Department = demoRequester.Department,
            Receiver = "Lê Hoàng Phúc",
            Purpose = "Quà tri ân khách mời Lễ kỷ niệm ngày Nhà giáo Việt Nam",
            CreatedAt = tDx5Create,
            NeededOn = VnDate(tDx5Create).AddDays(5),
            ClientRequestId = Guid.NewGuid(),
            Lines =
            [
                new() { Sku = "LY-SU", ItemName = snap["LY-SU"].Name, Unit = snap["LY-SU"].Unit, Quantity = 6, AvailableAtCreation = snap["LY-SU"].Available() },
                new() { Sku = "HUY-HIEU", ItemName = snap["HUY-HIEU"].Name, Unit = snap["HUY-HIEU"].Unit, Quantity = 10, AvailableAtCreation = snap["HUY-HIEU"].Available() },
            ],
        };
        db.Add(dx5);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_REQUEST", dx5.Id, "CREATE", demoRequester.Id, null, StockRequestStatus.Pending, tDx5Create));
        var dx5ApproveEv = AuditAt("STOCK_REQUEST", dx5.Id, "APPROVE", demoManager.Id, StockRequestStatus.Pending, StockRequestStatus.Approved, tDx5Approve);
        db.Add(dx5ApproveEv);
        await stock.ReserveAsync(dx5ApproveEv, dx5.Lines.ToDictionary(l => l.Sku, l => l.Quantity), CancellationToken.None);
        dx5.Approve(demoManager.Id, tDx5Approve);
        await db.SaveChangesAsync();

        // 14. BM02 DX-0006 (NEEDS_INFO — trả bổ sung, 1 ngày trước)
        snap = await SnapshotItemsAsync();
        var tDx6Create = At(1, 3);
        var tDx6Return = At(1, 4);
        var dx6 = new StockRequest
        {
            RequesterId = demoRequester.Id,
            CreatedById = demoRequester.Id,
            Department = demoRequester.Department,
            Receiver = "Người yêu cầu",
            Purpose = "Quà tặng khách mời sự kiện cuối tháng",
            CreatedAt = tDx6Create,
            NeededOn = VnDate(tDx6Create).AddDays(6),
            ClientRequestId = Guid.NewGuid(),
            Lines = [new() { Sku = "BIEU-TRUNG", ItemName = snap["BIEU-TRUNG"].Name, Unit = snap["BIEU-TRUNG"].Unit, Quantity = 3, AvailableAtCreation = snap["BIEU-TRUNG"].Available() }],
        };
        db.Add(dx6);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_REQUEST", dx6.Id, "CREATE", demoRequester.Id, null, StockRequestStatus.Pending, tDx6Create));
        const string dx6Reason = "Vui lòng ghi rõ tên hội nghị cấp trường và danh sách khách mời dự kiến nhận biểu trưng.";
        dx6.RequestInfo(demoManager.Id, dx6Reason, tDx6Return);
        db.Add(AuditAt("STOCK_REQUEST", dx6.Id, "REQUEST_INFO", demoManager.Id, StockRequestStatus.Pending, StockRequestStatus.NeedsInfo, tDx6Return, dx6Reason));
        await db.SaveChangesAsync();

        // 15. BM04 PN-0003 (PENDING — có chênh lệch + nhật ký đối chiếu NCC, 1 ngày trước)
        var tPn3Create = At(1, 5);
        var pn3 = new StockReceipt
        {
            SupplierId = supXuongMay.Id,
            SupplierName = supXuongMay.Name,
            DeliveredBy = "Trần Minh Tuấn",
            DeliveredOn = VnDate(tPn3Create),
            DeliveryNote = "GH-XM-2026-031",
            DiscrepancyReason = "Thiếu 2 áo polo size L do xưởng đang hoàn thiện thêu logo, hẹn giao bổ sung.",
            Notes = "Đã liên hệ xác nhận với chủ xưởng.",
            CreatedById = demoClerk.Id,
            CreatedAt = tPn3Create,
            Version = 2,
            ClientRequestId = Guid.NewGuid(),
            Lines =
            [
                new() { Sku = "AO-POLO", ItemName = itemBySku["AO-POLO"].Name, Unit = itemBySku["AO-POLO"].Unit, DocumentQuantity = 20, ReceivedQuantity = 18, AcceptedQuantity = 18, DamagedQuantity = 0 },
                new() { Sku = "TUI-CANVAS", ItemName = itemBySku["TUI-CANVAS"].Name, Unit = itemBySku["TUI-CANVAS"].Unit, DocumentQuantity = 25, ReceivedQuantity = 25, AcceptedQuantity = 25, DamagedQuantity = 0 },
            ],
            Reconciliations =
            [
                new()
                {
                    ContactName = "Trần Minh Tuấn (Xưởng May ĐHSP)",
                    OccurredAt = tPn3Create.AddMinutes(40),
                    Outcome = "NCC xác nhận thiếu 2 áo polo size L.",
                    ActionTaken = "Cam kết giao bù 2 áo trong vòng 3 ngày làm việc.",
                    RecordedById = demoClerk.Id,
                    RecordedAt = tPn3Create.AddMinutes(45),
                },
            ],
        };
        db.Add(pn3);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_RECEIPT", pn3.Id, "CREATE", demoClerk.Id, null, StockReceiptStatus.Pending, tPn3Create));
        await db.SaveChangesAsync();

        // 16. BM02 DX-0007 (PENDING — chờ duyệt, hôm nay)
        snap = await SnapshotItemsAsync();
        var tDx7Create = At(0, -4);
        var dx7 = new StockRequest
        {
            RequesterId = reqQuocHuy.Id,
            CreatedById = reqQuocHuy.Id,
            Department = reqQuocHuy.Department,
            Receiver = "Trần Quốc Huy",
            Purpose = "Quà tặng sinh viên tham gia Workshop AI & Ứng dụng",
            CreatedAt = tDx7Create,
            NeededOn = VnDate(tDx7Create).AddDays(3),
            ClientRequestId = Guid.NewGuid(),
            Lines =
            [
                new() { Sku = "SO-TAY", ItemName = snap["SO-TAY"].Name, Unit = snap["SO-TAY"].Unit, Quantity = 8, AvailableAtCreation = snap["SO-TAY"].Available() },
                new() { Sku = "BUT-KY", ItemName = snap["BUT-KY"].Name, Unit = snap["BUT-KY"].Unit, Quantity = 12, AvailableAtCreation = snap["BUT-KY"].Available() },
            ],
        };
        db.Add(dx7);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCK_REQUEST", dx7.Id, "CREATE", reqQuocHuy.Id, null, StockRequestStatus.Pending, tDx7Create));
        await db.SaveChangesAsync();

        // 17. BM05 KK-0003 (PENDING — chờ duyệt, có lệch MOC-KHOA 12 -> 10, hôm nay)
        snap = await SnapshotItemsAsync();
        var tKk3Create = At(0, -3);
        var tKk3Submit = At(0, -2);
        var kk3 = new Stocktake
        {
            Area = "Kệ C - Túi & Phụ kiện",
            CountedAt = tKk3Create,
            Participants = "Thủ kho, Lê Thị Mai",
            CreatedById = demoClerk.Id,
            CreatedAt = tKk3Create,
            ClientRequestId = Guid.NewGuid(),
            Lines =
            [
                new()
                {
                    Sku = "MOC-KHOA", ItemName = snap["MOC-KHOA"].Name, Unit = snap["MOC-KHOA"].Unit,
                    BookQuantity = snap["MOC-KHOA"].OnHand, StockVersion = snap["MOC-KHOA"].StockVersion,
                    CountedQuantity = snap["MOC-KHOA"].OnHand - 2, ProposedQuantity = snap["MOC-KHOA"].OnHand - 2,
                    Reason = "Phát hiện 2 móc khóa gãy khoen kim loại, không thể cấp phát.",
                    AllLocationsCounted = true,
                },
                new()
                {
                    Sku = "TUI-CANVAS", ItemName = snap["TUI-CANVAS"].Name, Unit = snap["TUI-CANVAS"].Unit,
                    BookQuantity = snap["TUI-CANVAS"].OnHand, StockVersion = snap["TUI-CANVAS"].StockVersion,
                    CountedQuantity = snap["TUI-CANVAS"].OnHand, ProposedQuantity = snap["TUI-CANVAS"].OnHand,
                },
            ],
        };
        kk3.SubmitPending("Đề xuất điều chỉnh giảm 2 móc khóa hỏng và lập kế hoạch nhập bổ sung.");
        db.Add(kk3);
        await db.SaveChangesAsync();
        db.Add(AuditAt("STOCKTAKE", kk3.Id, "CREATE", demoClerk.Id, null, StocktakeStatus.Counting, tKk3Create));
        db.Add(AuditAt("STOCKTAKE", kk3.Id, "SUBMIT", demoClerk.Id, StocktakeStatus.Counting, StocktakeStatus.Pending, tKk3Submit));
        await db.SaveChangesAsync();
    }

    Task<Dictionary<string, Item>> SnapshotItemsAsync() =>
        db.Set<Item>().AsNoTracking().ToDictionaryAsync(i => i.Sku);

    static AuditEvent AuditAt(string entityType, object entityKey, string action, long actorId,
        string? oldStatus, string? newStatus, DateTimeOffset at, string? reason = null,
        object? before = null, object? after = null)
    {
        var ev = AuditEvent.For(entityType, entityKey, action, actorId, oldStatus, newStatus, reason, before, after);
        ev.OccurredAt = TruncateMicros(at);
        return ev;
    }

    static DateTimeOffset TruncateMicros(DateTimeOffset dt) => dt.AddTicks(-(dt.Ticks % 10));

    static DateOnly VnDate(DateTimeOffset utc) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(utc, VietnamTz).Date);
}
