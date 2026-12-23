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
| Đề nghị cấp quà BM02 | `/requests`, `/requesters` | Người yêu cầu gửi đề nghị. Quản lý duyệt hoặc từ chối. Thủ kho xem các đề nghị đã duyệt và hoàn tất. |
| Xuất hàng BM03 | `/requests/{id}/issues`, `/issues` | Thủ kho lập phiếu, bổ sung và xác nhận bàn giao. Quản lý duyệt, yêu cầu bổ sung hoặc từ chối. |
| Nhập hàng BM04 | `/receipts`, `/suppliers` | Thủ kho lập phiếu, đối soát và gửi lại. Quản lý xét duyệt. Cả hai vai trò quản lý thông tin nhà cung cấp. |
| Tài khoản và nhật ký | `/auth`, `/users`, `/audit-events` | Cả ba vai trò đổi mật khẩu. Quản lý tạo, sửa, đổi vai trò, khóa hoặc mở tài khoản và xem lịch sử thao tác. |
| Chuông thông báo | `/notifications` | Máy chủ lọc sự kiện theo quyền xem. Trạng thái đã đọc và lịch sử thông báo lưu riêng theo tài khoản trên trình duyệt. |

## Thử luồng nhập và xuất

1. Người yêu cầu lập một đề nghị trong giới hạn tồn khả dụng. Quản lý mở đề nghị, duyệt rồi kiểm tra lượng giữ chỗ.
2. Thủ kho mở đề nghị đã duyệt và lập phiếu xuất. Quản lý chọn **Trả bổ sung** rồi ghi lý do.
3. Thủ kho mở phiếu từ chuông thông báo, sửa và gửi lại. Sau khi quản lý duyệt, thủ kho xác nhận giao đủ, ký nhận và ghi giờ rời kho. Kiểm tra tồn và lượng giữ chỗ cùng giảm, đề nghị chuyển sang hoàn tất.
4. Thử nhập hàng với một nhà cung cấp đang hợp tác. Kiểm tra số đạt và số lỗi trước khi quản lý duyệt. Dùng Ctrl+K hoặc Cmd+K để tìm phiếu theo mã.
5. Mở cùng một phiếu ở hai thẻ quản lý, xử lý ở thẻ đầu rồi thử duyệt ở thẻ còn lại. Máy chủ kiểm tra phiên bản qua `If-Match` để chặn thao tác trên dữ liệu cũ.

## Phạm vi bản thiết kế HCMUE-Material

- Thủ kho chọn người yêu cầu đang hoạt động để điền và in bản nháp BM02. `POST /requests` hiện chỉ nhận vai trò REQUESTER.
- BM05 dùng số liệu từ `/inventory`. Bản nháp kiểm kê lưu theo tài khoản trong `sessionStorage` của thẻ hiện tại và mất khi đóng thẻ. Khi mở lại, giao diện so sánh số tồn, giữ chỗ, đơn vị và phạm vi hàng. Chưa có endpoint lưu, gửi duyệt, điều chỉnh tồn hoặc tra cứu sổ biến động.
- Phiếu có đơn giá của quản lý dùng để dự tính và in. API chỉ nhận phiếu nhập, xuất từ thủ kho và chưa có trường đơn giá.
- Bảng quyền liệt kê quyền cố định theo vai trò. Muốn đổi vai trò của tài khoản, vào **Người dùng**. Chưa có API thay đổi từng ô quyền.
