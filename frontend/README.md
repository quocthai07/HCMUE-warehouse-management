# Giao diện kho quà lưu niệm HCMUE

React và Vite sử dụng bố cục và tài nguyên từ `FrontEnd-Temp.html`. Phông Be Vietnam Pro và giấy phép nằm trong `public/warehouse`.

## Sử dụng

Xem [hướng dẫn khởi động](../backend/README.md) để chạy PostgreSQL và API. Trên máy đã cấu hình, [mở ứng dụng](http://127.0.0.1:5168/) sau khi chạy `backend\start-local.cmd`. Tài khoản đầu tiên là `quanly`. Tạo tài khoản khác trong **Người dùng** và đổi mật khẩu ở menu tài khoản góc trên bên phải.

## Phát triển

Dùng Node.js 24. Chạy `npm ci` trong thư mục `frontend` nếu chưa cài thư viện. Sau đó chạy `npm run dev` và mở địa chỉ Vite in trên terminal. Chỉ cần một tiến trình Vite cho dự án. Nếu gặp `vite:command-lock`, dùng địa chỉ máy chủ đang chạy hoặc dừng nó bằng Ctrl+C trong terminal đã mở.

Cả Vite dev và preview chuyển tiếp `/api` tới `http://127.0.0.1:5168`. Có thể đặt `WAREHOUSE_API_TARGET` trong `.env.local` để đổi đích tới API tin cậy. Khi triển khai bản build riêng, cần chuyển tiếp `/api` cùng nguồn tới ASP.NET Core. Mọi khóa JWT và mật khẩu database thuộc về máy chủ.

- `src/Session.jsx` quản lý đăng nhập, thay đổi mật khẩu và nạp lại dữ liệu. JWT nằm trong sessionStorage của tab.
- `src/api.js` gửi Bearer token và chuyển phản hồi lỗi sang tiếng Việt.
- `src/warehouseApi.js` ánh xạ các trường và vai trò giữa API với giao diện. Dữ liệu được nạp sau đăng nhập, sau khi ghi và khi nhấn **Làm mới dữ liệu**. Nếu API mất kết nối, giao diện thông báo lỗi.
- `src/features/issues` xử lý lập phiếu, phê duyệt, từ chối, bàn giao và in phiếu xuất.

Kiểm tra bằng `npm run lint`, `node --test` và `npm run build`. Kết quả build nằm trong `dist`.
