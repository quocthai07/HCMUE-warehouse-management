# Kho quà lưu niệm HCMUE

Frontend dùng React và Vite. Màu sắc, phông Be Vietnam Pro, logo, ảnh khuôn viên và hình sản phẩm được lấy từ `FrontEnd-Temp.html`. Tài nguyên nằm trong `public/warehouse`, kèm giấy phép phông chữ.

## Chạy và kiểm tra

Chạy trong thư mục `frontend` với Node.js 24. Dùng `npm ci` khi chưa cài thư viện. Các lệnh kiểm tra có thể chạy trong cửa sổ khác khi Vite đang mở.

```sh
npm run dev
npm run lint
node --test
npm run build
```

## Kết nối backend

Khởi động PostgreSQL, chạy migration và bật API theo [hướng dẫn ở thư mục gốc](../README.md). Vite chuyển tiếp `/api` đến `http://localhost:5168`. Nếu backend chạy ở cổng khác, đặt `WAREHOUSE_API_TARGET` trong `frontend/.env.local` rồi khởi động lại Vite.

Đăng nhập bằng tài khoản đã có trên máy chủ. Có thể dùng ba thẻ độc lập tương ứng ba vai trò. Mỗi thẻ lưu JWT trong `sessionStorage`. Máy chủ xác minh quyền ở từng thao tác. Sau khi đổi mật khẩu, người dùng phải đăng nhập lại.

## Các màn hình dùng dữ liệu máy chủ

| Màn hình | Đường dẫn API chính | Vai trò và thao tác |
| --- | --- | --- |
| Tra cứu, danh mục | `/inventory`, `/categories`, `/items` | Cả ba vai trò tra cứu. Thủ kho và quản lý cập nhật danh mục. Chỉ quản lý được xóa SKU. Máy chủ có thể chuyển SKU sang ngưng áp dụng để giữ lịch sử. |
| Đề nghị cấp quà BM02 | `/requests`, `/requesters` | Người yêu cầu tự lập, thủ kho có thể lập hộ. Quản lý duyệt, trả bổ sung hoặc từ chối. Người có quyền sửa gửi lại trên cùng mã. |
| Xuất hàng BM03 | `/requests/{id}/issues`, `/issues` | Thủ kho lập phiếu, bổ sung và xác nhận bàn giao. Quản lý duyệt, yêu cầu bổ sung hoặc từ chối. |
| Nhập hàng BM04 | `/receipts`, `/suppliers` | Thủ kho lập phiếu, đối soát và gửi lại. Quản lý xét duyệt. Cả hai vai trò quản lý thông tin nhà cung cấp. |
| Kiểm kê BM05 | `/stocktakes` | Thủ kho mở đợt, đếm, trình duyệt hoặc đếm lại. Quản lý duyệt, từ chối, yêu cầu bổ sung và xem lịch sử. |
| Hàng chờ xét duyệt | `/approvals` | Quản lý lọc BM02–BM05 và chuyển đến phiếu nguồn để xử lý. |
| Báo cáo BM06 | `/reports/stock`, `/reports/stock/movements`, `/reports/stock/export` | Quản lý đối chiếu biến động, xuất CSV hoặc XLSX và in A4. |
| Tài khoản và nhật ký | `/auth`, `/users`, `/audit-events` | Cả ba vai trò đổi mật khẩu. Quản lý tạo, sửa, đổi vai trò, khóa hoặc mở tài khoản và xem lịch sử thao tác. |
| Chuông thông báo | `/notifications` | Máy chủ lọc sự kiện theo quyền xem. Trạng thái đã đọc và lịch sử thông báo lưu riêng theo tài khoản trên trình duyệt. |

## Thử luồng nhập và xuất

1. Người yêu cầu lập một đề nghị trong giới hạn tồn khả dụng. Quản lý mở đề nghị, duyệt rồi kiểm tra lượng giữ chỗ.
2. Thủ kho mở đề nghị đã duyệt và lập phiếu xuất. Quản lý chọn **Trả bổ sung** rồi ghi lý do.
3. Thủ kho mở phiếu từ chuông thông báo, sửa và gửi lại. Sau khi quản lý duyệt, thủ kho xác nhận giao đủ, ký nhận và ghi giờ rời kho. Kiểm tra tồn và lượng giữ chỗ cùng giảm, đề nghị chuyển sang hoàn tất.
4. Thử nhập hàng với một nhà cung cấp đang hợp tác. Kiểm tra số đạt và số lỗi trước khi quản lý duyệt. Dùng Ctrl+K hoặc Cmd+K để tìm phiếu theo mã.
5. Mở cùng một phiếu ở hai thẻ quản lý, xử lý ở thẻ đầu rồi thử duyệt ở thẻ còn lại. Máy chủ kiểm tra phiên bản qua `If-Match` để chặn thao tác trên dữ liệu cũ.
6. Thủ kho mở biên bản kiểm kê, nhập thực đếm và giải trình từng dòng lệch. Quản lý có thể yêu cầu đếm lại, sau đó duyệt kết quả hợp lệ.
7. Quản lý mở báo cáo theo kỳ, chọn **Biến động** rồi mở phiếu nguồn. Xuất báo cáo để có số chính thức trước khi in.

Xem [Chương 4 và hướng dẫn thực hành](docs/CHUONG-4.md) cùng [biên bản kiểm thử frontend](docs/KIEM-THU.md).

## Kiểm thử ba vai trò trên trình duyệt

Kịch bản `e2e/warehouse.cjs` tạo và duyệt phiếu, cập nhật tồn kho và sửa quy cách LY-SU. Dùng một PostgreSQL riêng vừa chạy migration và seed `clean`. Kiểm tra Vite đang trỏ đến API thử trước khi chạy. Không dùng cơ sở dữ liệu chung. Mỗi lượt chạy cần cơ sở dữ liệu mới hoặc bản sao sạch của bộ seed.

Lệnh sau dùng PowerShell trong thư mục `frontend`, Chrome đã cài và mật khẩu demo đã được đặt trong biến môi trường `Demo__Password` như lúc seed. Thay cổng Vite theo máy. Kịch bản dùng Playwright độc lập với gói ứng dụng. Có thể bỏ lệnh cài nếu môi trường đã có thư viện này.

```powershell
npm install --no-save --package-lock=false playwright
$env:WH_TEST_URL = 'http://127.0.0.1:5173'
$env:WH_BROWSER = 'chrome'
$env:WH_TEST_CONFIRM = 'clean'
$env:WH_TEST_OUTPUT = Join-Path $env:TEMP ('winnux-' + [guid]::NewGuid())
node e2e/warehouse.cjs
```

Kết quả gồm ảnh giao diện theo vai trò, sáu bản in và hai file báo cáo. Kịch bản mở ba ngữ cảnh trình duyệt riêng, không lưu mật khẩu hay token vào bộ minh chứng.

## Phạm vi sử dụng

- **Lưu nháp** ở BM05 giữ số đang nhập trong thẻ theo người dùng, mã phiếu và phiên bản. **Mở đợt** và **Gửi** mới ghi dữ liệu nghiệp vụ lên máy chủ. Mỗi vòng đếm lại lấy mốc tồn mới.
- Lịch sử kiểm kê lấy từ nhật ký quản trị. Thủ kho xem vòng hiện tại và lý do trả bổ sung. Số báo cáo do máy chủ cấp khi xuất từng file BM06.
- Các màn hình dự tính nhập và xuất có đơn giá phục vụ ước tính và in. Quyền người dùng cố định theo vai trò, có thể đổi vai trò tại **Người dùng**.
