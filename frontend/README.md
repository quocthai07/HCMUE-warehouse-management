# Kho quà lưu niệm HCMUE

Frontend dùng React và Vite. Màu sắc, phông Be Vietnam Pro, logo, ảnh khuôn viên và hình sản phẩm được lấy từ `FrontEnd-Temp.html`. Tài nguyên nằm trong `public/warehouse`, kèm giấy phép phông chữ.

## Chạy và kiểm tra

Chạy trong thư mục `frontend` với Node.js 24. Dùng `npm ci` khi chưa cài thư viện.

```sh
npm run dev
npm run lint
node --test
npm run build
```

## Thử quy trình bằng dữ liệu minh họa

Mở địa chỉ Vite in ra. Trang `#dashboard` dùng dữ liệu riêng trên trình duyệt. Chọn tên tài khoản ở góc phải để chuyển vai trò. Đây là cách thử giao diện, không xác thực người dùng. Tìm kiếm nhanh bằng Ctrl+K hoặc Cmd+K.

1. Với bộ dữ liệu ban đầu, chọn **Thủ kho**, vào **Xuất kho** và chọn **Lập phiếu xuất kho**.
2. Chọn đề xuất đã duyệt `DX-0002`, đối chiếu 30 ly và 10 bình, xác nhận soạn đủ rồi lập phiếu. Ghi lại mã PX.
3. Đổi sang **Quản lý kho**, mở phiếu vừa tạo và duyệt. Tồn thực tế vẫn giữ nguyên.
4. Đổi lại **Thủ kho**, mở phiếu, kiểm tra số lượng, nhập tình trạng và giờ rời kho, xác nhận giao đủ và ký nhận. Kiểm tra trạng thái của hai phiếu, số lượng tồn, báo cáo và bản in BM03.

Dữ liệu minh họa được lưu ở `localStorage` với khóa `hcmue-warehouse-v1`. Các thay đổi này không được gửi lên máy chủ. Mở một cửa sổ riêng tư mới nếu muốn thử bộ dữ liệu ban đầu.

## Phiếu xuất trên máy chủ

Mở **Phiếu xuất máy chủ** ở thanh bên hoặc vào `#server`. Hiện backend có định nghĩa các endpoint trong `Modules/StockIssues/IssueEndpoints.cs`. Để sử dụng thực tế, backend cần cấu hình PostgreSQL, đăng ký `WarehouseDbContext` và `StockIssueService`, xác thực JWT với `sub` và vai trò, rồi gọi `MapIssueEndpoints()` trên nhóm `/api`. Cần có dữ liệu BM02 đã duyệt và số lượng giữ chỗ tương ứng. Chưa có API đăng nhập trong dự án.

Vite chuyển tiếp `/api` đến `http://localhost:5168` theo hồ sơ HTTP của backend. Để đổi đích, đặt `WAREHOUSE_API_TARGET` trong `.env.local` rồi khởi động lại Vite. Khi triển khai bản build, cấu hình máy chủ web chuyển tiếp `/api` cùng nguồn.

Dùng JWT do hệ thống kho cấp. Giao diện lấy token từ `sessionStorage.accessToken` và gửi bằng Bearer. Vai trò trong token chỉ dùng để hiển thị nút. Backend phải kiểm tra quyền ở từng yêu cầu. Nút **Xóa mã truy cập** chỉ xóa token của thẻ hiện tại.

| Thao tác | API | Vai trò |
| --- | --- | --- |
| Lập từ mã DX, xác nhận đủ hàng theo SKU | `POST /api/requests/{requestId}/issues` | CLERK |
| Tra cứu bằng mã PX, số ID hoặc liên kết `#server/7` | `GET /api/issues/{issueId}` | CLERK, MANAGER |
| Duyệt để cho phép giao | `POST /api/issues/{issueId}/approve` | MANAGER |
| Xác nhận giao và ghi giảm tồn | `POST /api/issues/{issueId}/complete` | CLERK |

Chưa có API danh sách phiếu, đọc BM02 hoặc từ chối BM03. Thủ kho cần nhập các dòng đã soạn theo đề xuất gốc. Mã và số lượng được máy chủ đối chiếu khi gửi. Khi có lỗi, giao diện giữ lại dữ liệu đang nhập và hiển thị chi tiết theo SKU nếu máy chủ cung cấp.

Các kiểm thử trong `test/issues.test.js` kiểm tra luồng minh họa và yêu cầu HTTP với phản hồi giả lập. Chúng không khởi động .NET hoặc ghi vào PostgreSQL.
