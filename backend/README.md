# API quản lý kho HCMUE

ASP.NET Core 10, Entity Framework Core, Npgsql và PostgreSQL. Ứng dụng dùng một kho, ba vai trò và ngày nghiệp vụ theo giờ Việt Nam.

## Khởi động trên máy đã cấu hình

Nếu [ứng dụng trên cổng 5168](http://127.0.0.1:5168/) đã mở được thì dùng ngay. Để khởi động lại sau khi tắt máy, chạy lệnh sau từ thư mục `HCMUE-warehouse-management` trong CMD hoặc PowerShell.

```powershell
.\backend\start-local.cmd
```

Giữ cửa sổ này mở khi sử dụng. Script biên dịch backend và dựng lại frontend nếu có npm cùng thư viện đã cài. Khi có `frontend/dist/index.html`, ASP.NET Core ở môi trường Development phục vụ cả giao diện và API. Xem [hướng dẫn Vite](../frontend/README.md) khi cần sửa giao diện trực tiếp.

| Thành phần | Cấu hình cục bộ |
| --- | --- |
| Ứng dụng và API | [http://127.0.0.1:5168/](http://127.0.0.1:5168/) và [OpenAPI](http://127.0.0.1:5168/openapi/v1.json) |
| PostgreSQL 17 | `127.0.0.1:55432`, database và role ứng dụng `hcmue_warehouse` |
| Tài khoản quản lý khởi tạo | `quanly` |
| Mật khẩu ban đầu | `CK\.warehouse-local\hcmue_warehouse.initial-password.txt` |
| Dữ liệu PostgreSQL | `CK\.warehouse-local\data` |
| Bộ công cụ cục bộ | `CK\.warehouse-local\dotnet` và `CK\.warehouse-local\postgres\native\bin` |

**Đổi mật khẩu** tại menu tài khoản sau khi đăng nhập lần đầu. Mật khẩu khởi tạo chỉ dùng khi bảng người dùng còn trống. Khởi động lại sẽ giữ nguyên tài khoản và mật khẩu đã đổi. Thư mục `.warehouse-local` nằm cạnh repository và chứa dữ liệu, mật khẩu, khóa JWT cùng bộ công cụ riêng của máy. Giữ riêng thư mục đó và sao lưu database trước khi di chuyển hoặc nâng cấp.

Nhấn Ctrl+C trong terminal đang chạy để dừng API. Khi tất cả API đã dừng, nếu PostgreSQL vẫn chạy thì dùng `.\backend\start-local.cmd -StopPostgres` để dừng cụm dữ liệu này. Hai database chính và kiểm thử dùng chung cụm.

## Bắt đầu sử dụng

1. Quản lý tạo tài khoản **Thủ kho** và **Người yêu cầu** tại **Người dùng**. Mỗi người chỉ có một vai trò.
2. Quản lý hoặc thủ kho thêm mặt hàng, nhóm hàng và nhà cung cấp. Mặt hàng mới bắt đầu với tồn bằng 0.
3. Thủ kho lập phiếu nhập và quản lý xét duyệt. Thực nhận bằng đạt chuẩn cộng lỗi hỏng. Chỉ phần đạt chuẩn được cộng vào tồn có thể cấp phát.
4. Người yêu cầu lập đề xuất hoặc thủ kho lập hộ. Khi quản lý duyệt, hệ thống giữ chỗ toàn bộ số lượng.
5. Thủ kho lập phiếu xuất từ đề xuất đã duyệt. Quản lý duyệt phiếu xuất. Thủ kho xác nhận đủ hàng, tình trạng, ký nhận và giờ rời kho để trừ tồn. Mỗi đề xuất có tối đa một phiếu xuất. Khi từ chối phiếu xuất, hệ thống đóng đề xuất gốc, lưu lý do và trả lại lượng giữ chỗ. Nếu vẫn cần hàng, lập đề xuất mới.
6. Thủ kho kiểm kê. Nếu có chênh lệch, quản lý duyệt điều chỉnh. Khi lượng tồn hoặc phiên bản dữ liệu đã thay đổi, cần kiểm đếm lại. Báo cáo tính theo thời điểm ghi nhận biến động trong múi giờ UTC+7.

## Cấu hình trên máy khác

Bộ công cụ cục bộ nằm ngoài Git. Trên máy khác, cài .NET SDK 10, Node.js 24 và PostgreSQL. Tạo database PostgreSQL trống cho ứng dụng cùng role sở hữu database. Cung cấp các biến sau qua trình quản lý bí mật hoặc môi trường của tiến trình backend.

| Biến | Ý nghĩa |
| --- | --- |
| `ConnectionStrings__Warehouse` | Chuỗi kết nối Npgsql có Host, Port, Database, Username và Password |
| `Jwt__Key` | Khóa bí mật ngẫu nhiên tối thiểu 32 byte, mã hóa Base64 và giữ ổn định giữa các lần chạy |
| `Database__Migrate` | Đặt `true` khi muốn áp dụng migration EF và khởi tạo quản lý |
| `Bootstrap__Password` | Mật khẩu riêng từ 10 đến 128 ký tự cho lần khởi tạo đầu tiên. Có thể bỏ biến sau khi đã tạo tài khoản |
| `ASPNETCORE_ENVIRONMENT` | `Development` cho môi trường cục bộ |
| `ASPNETCORE_URLS` | `http://127.0.0.1:5168` cho cấu hình frontend mặc định |

Ví dụ chạy từ thư mục gốc khi đã cấp các biến môi trường.

```powershell
npm --prefix frontend ci
npm --prefix frontend run build
dotnet restore backend
dotnet run --project backend --no-launch-profile
```

Migration đầu tiên tạo lược đồ mới. Với database cũ đã có bảng, hãy sao lưu và đối chiếu lược đồ trước khi áp dụng. Môi trường triển khai cần HTTPS, cấp bí mật riêng và phục vụ bản build frontend cùng nguồn với đường dẫn `/api`.

## Tra cứu API

Mọi đường dẫn trong bảng đều có tiền tố `/api`. Ngoài đăng nhập, các API yêu cầu header `Authorization: Bearer <token>`. JWT có hạn hai giờ. Đăng xuất, đổi mật khẩu, đổi vai trò hoặc khóa tài khoản thu hồi các phiên hiện có của tài khoản đó. Xem thêm [mẫu HTTP](WarehouseManagement.http) và [đặc tả OpenAPI](http://127.0.0.1:5168/openapi/v1.json).

| Nhóm | Phương thức và đường dẫn | Quyền và công dụng |
| --- | --- | --- |
| Xác thực | `POST /auth/login`, `GET /auth/me`, `PUT /auth/change-password`, `POST /auth/logout` | Đăng nhập, hồ sơ, đổi mật khẩu, đăng xuất |
| Tài khoản | `GET, POST /users`, `GET, PUT /users/{id}`, `PATCH /users/{id}/role`, `PATCH /users/{id}/status` | Quản lý tạo, sửa, phân quyền và khóa tài khoản |
| Lập hộ | `GET /requesters` | Thủ kho xem người yêu cầu đang hoạt động |
| Mặt hàng | `GET, POST /items`, `GET, PUT /items/{sku}`, `PATCH /items/{sku}/status` | Tra cứu theo `q` và `categoryId`. Nhân sự kho quản lý danh mục |
| Nhóm hàng | `GET, POST /categories`, `PUT /categories/{id}` | Xem nhóm, tạo hoặc cập nhật nhóm |
| Tồn kho | `POST /inventory/check`, `GET /inventory/low-stock` | Kiểm tra khả dụng từng SKU, xem cảnh báo cho nhân sự kho |
| Nhà cung cấp | `GET, POST /suppliers`, `GET, PUT /suppliers/{id}`, `PATCH /suppliers/{id}/status`, `GET /suppliers/{id}/receipts` | Quản lý liên hệ, trạng thái và lịch sử nhập hàng |
| Đề xuất | `GET, POST /requests`, `GET /requests/{id}`, `GET /requests/approved` | Lập, xem theo quyền, chọn phiếu đủ điều kiện xuất |
| Nhập kho | `GET, POST /receipts`, `GET /receipts/{id}` | Lập và xem phiếu nhập |
| Kiểm kê | `GET, POST /stocktakes`, `GET /stocktakes/{id}` | Ghi nhận kiểm đếm và chênh lệch |
| Xuất kho | `POST /requests/{id}/issues`, `GET /issues`, `GET /issues/{id}`, `POST /issues/{id}/complete` | Lập từ đề xuất đã duyệt, xem và xác nhận bàn giao |
| Xét duyệt | `POST /{nhóm}/{id}/approve`, `POST /{nhóm}/{id}/reject` | Quản lý duyệt hoặc từ chối kèm `reason` cho từng nhóm `requests`, `receipts`, `stocktakes`, `issues` |
| Tổng quan | `GET /movements`, `GET /dashboard/summary`, `GET /dashboard/activity`, `GET /dashboard/top-items` | Sổ biến động, chỉ số kho, nhập xuất và mặt hàng xuất nhiều |
| Báo cáo | `GET /reports/stock-summary`, `GET /reports/receipts`, `GET /reports/issues`, `GET /reports/adjustments`, `GET /reports/export` | Quản lý lọc theo `from`, `to` ở dạng YYYY-MM-DD và `sku`, xuất CSV |

## Kiểm thử tích hợp

Trên máy đã cấu hình, chạy `.\backend\start-local.cmd -TestDatabase` từ thư mục gốc. Trong cửa sổ khác, chạy `node backend/tests/warehouse.mjs`. Bộ kiểm thử dùng database `hcmue_test` trên API cổng 5169, có mật khẩu và khóa riêng. Mỗi lần chạy tạo dữ liệu kiểm thử mới. Các trường hợp bao gồm phân quyền, duyệt đồng thời, bàn giao lặp, từ chối, kiểm kê với số liệu cũ, báo cáo và thu hồi phiên.
