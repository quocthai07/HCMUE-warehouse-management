# Ghép module StockIssues (BM03) · Tinh

Nhánh `feature/stock-issues` thêm module BM03 (`backend/Modules/StockIssues/`, `frontend/src/features/issues/`), cùng **bản nháp entity cho cả nhóm** để backend build được:

| File nháp | Người nhận lại |
|---|---|
| `Data/WarehouseDbContext.cs` (TPT cho người dùng, bảng `categories`, nạp mọi `IEntityTypeConfiguration`) | Sơn |
| `Modules/Auth/User.cs`, `WarehouseClerk.cs`, `WarehouseManager.cs`, `UserRole.cs` | Sơn |
| `Modules/Inventory/Category.cs`, `Item.cs`, `ItemConfiguration.cs` | Sơn |
| `Modules/StockRequests/StockRequest.cs`, `StockRequestLine.cs`, `StockRequestStatus.cs`, hai file `*Configuration.cs` | Thái |

Các file này theo đúng sơ đồ lớp và schema trong `software-architecture.md`, kèm check constraint của RBTV2–RBTV5. Sơn và Thái **dùng lại thay vì tạo file mới cùng tên**, và cứ sửa thoải mái. Chỉ cần giữ những phần BM03 đang dùng, được liệt kê bên dưới.

Không sửa `Program.cs`, chưa có migration.

## Sơn · Program.cs, migration, DbContext, Item, User

- Đăng ký `AddDbContext<WarehouseDbContext>(o => o.UseNpgsql(...))` trong `Program.cs`, rồi tạo migration `InitialDemo` từ các entity hiện có.
- Chưa có trigger chặn một tài khoản có cả hồ sơ thủ kho lẫn quản lý (mục 3.1). Phần này cần viết SQL thủ công trong migration.
- Giữ lời gọi `modelBuilder.ApplyConfigurationsFromAssembly(...)` trong `WarehouseDbContext`. Module dùng `db.Set<T>()` nên không bắt buộc thêm `DbSet`.
- `Program.cs` cần thêm hai dòng:

  ```csharp
  builder.Services.AddScoped<StockIssueService>();
  api.MapIssueEndpoints(); // api = app.MapGroup("/api").RequireAuthorization()
  ```

- JWT cần cấu hình `MapInboundClaims = false` và `RoleClaimType = "role"`. Endpoint đọc người thao tác từ claim `sub` và kiểm vai trò bằng `RequireRole("CLERK")` hoặc `RequireRole("MANAGER")`.
- `Item` nằm trong `WarehouseManagement.Modules.Inventory`, khóa chính `Sku`, có các thuộc tính `Name`, `Unit`, `OnHand`, `Reserved` với setter public. Bảng `items` có cột `sku`, `on_hand`, `reserved`.
- `User` nằm trong `WarehouseManagement.Modules.Auth`, `Id` kiểu `long`, bảng `users`.
- Seed `issue-fixture` phải đặt `items.reserved` của LY-SU bằng 7. Service đối chiếu `reserved` với tổng các dòng BM02 `APPROVED` và trả `409 INVALID_STATE` nếu lệch.
- Đang tự khóa SKU và tự đặt mã lỗi trong `StockIssueService` (đánh dấu `shortcut:`). Khi có `StockService.LockItemsAsync` và `Common/ErrorCodes`, báo Tinh để chuyển sang dùng chung.

## Thái · StockRequest

Module đọc và ghi các thành phần sau, đặt tên theo schema trong `software-architecture.md`:

| Thành phần | Yêu cầu |
|---|---|
| `StockRequest` (`WarehouseManagement.Modules.StockRequests`) | `Id`, `Department`, `Receiver`, `Purpose`, `ReviewedAt` (`DateTimeOffset?`), `Status` (string, **setter public**), `Lines` |
| `StockRequestLine` | `RequestId`, `Sku`, `Quantity` |
| `StockRequestStatus` | Hằng `const string`: `Approved = "APPROVED"`, `Completed = "COMPLETED"` |
| Bảng | `stock_requests (id, status)` |

- Khi bàn giao, `StockIssueService.CompleteAsync` tự đặt `StockRequest.Status = StockRequestStatus.Completed` trong cùng transaction. Nếu Thái muốn đổi qua một hàm như `request.Complete()`, báo Tinh để sửa một dòng.
- Quan hệ một-một BM02–BM03 đã cấu hình ở phía BM03 (`HasOne(x => x.Request).WithOne()`). Phía `StockRequest` **không** cấu hình thêm. Để trả `issueId` trong DTO BM02, truy vấn `db.Set<StockIssue>().Where(i => i.RequestId == id).Select(i => (long?)i.Id)`.
- Trang chi tiết BM02 gắn form lập phiếu cho CLERK như sau:

  ```jsx
  import CreateStockIssueForm from '../issues/CreateStockIssueForm.jsx'
  // Form tự ẩn khi BM02 chưa APPROVED hoặc đã có issueId.
  {role === 'CLERK' && <CreateStockIssueForm request={request} onCreated={(issue) => navigate(`/bm03/${issue.id}`)} />}
  ```

  Khi `request.issueId` có giá trị, hiện liên kết `/bm03/{issueId}` cho CLERK và MANAGER.

## Long · Router và api.js

- Route `/bm03/:issueId` dùng component sau:

  ```jsx
  import StockIssueDetail from './features/issues/StockIssueDetail.jsx'
  function IssueRoute() {
    const { issueId } = useParams()
    return <StockIssueDetail issueId={issueId} role={currentUser.role} />
  }
  ```

- `issueApi.js` tạm gọi `fetch` với token lấy từ `sessionStorage.getItem('accessToken')`. Nếu `api.js` dùng khóa khác, hoặc khi đã có helper chung, báo Tinh để chuyển sang. Lỗi ném ra có `status`, `code`, `items` và `message` (lấy từ `title` của Problem Details).

## API của module

| Method | Route | Quyền | Kết quả |
|---|---|---|---|
| POST | `/api/requests/{requestId}/issues` | CLERK | `201` BM03 `PENDING`. Lỗi `400` (chưa xác nhận soạn đủ, soạn lệch), `404` (BM02 chưa duyệt hoặc không có), `409 ISSUE_ALREADY_EXISTS`, `409 INSUFFICIENT_STOCK` |
| GET | `/api/issues/{issueId}` | CLERK, MANAGER | `200` BM03, `404` |
| POST | `/api/issues/{issueId}/approve` | MANAGER | `200` BM03 `READY`. Lỗi `409 INVALID_STATE` |
| POST | `/api/issues/{issueId}/complete` | CLERK | `200` BM03 `COMPLETED`, gửi lại vẫn `200` với dữ liệu cũ. Lỗi `400` (thiếu ký nhận, tình trạng, giờ rời kho, giao thiếu), `409` |

Lỗi `400` do dòng lệch trả `items: [{ sku, expected, actual }]`. Lỗi thiếu hàng trả `items: [{ sku, requested, available }]`.

Giờ rời kho phải nằm trong khoảng từ lúc duyệt BM03 đến hiện tại, có dung sai 2 phút vì đồng hồ máy khách và máy chủ có thể lệch.

## Đã kiểm thử

Chạy trên PostgreSQL 17 bằng harness tạm dùng entity và `WarehouseDbContext` thật, tạo schema bằng `EnsureCreated` và đăng nhập giả qua header (harness không commit). Qua 39 ca HTTP:

- Lập phiếu, lập trùng, sai quyền 401/403/404, soạn thiếu, SKU lặp.
- Duyệt, duyệt lại, BM02 vẫn `APPROVED`, tồn ly `10/7/3`.
- Bàn giao thiếu ký nhận, giao thiếu, giờ rời kho sai, thiếu tình trạng.
- Giao đủ cho ra `3/0/3` và cả hai phiếu `COMPLETED`. Gửi lại trả đúng dữ liệu cũ.
- Phiếu giữ cả 10 ly (khả dụng 0) vẫn lập, duyệt và giao được. Hai lượt bàn giao đồng thời chỉ trừ tồn một lần.
