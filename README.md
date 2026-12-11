# HCMUE Warehouse Management

Dự án quản lý kho quà lưu niệm của Trường Đại học Sư phạm Thành phố Hồ Chí Minh (HCMUE). Hệ thống được thiết kế để các đơn vị tra cứu quà và gửi đề xuất cấp phát, đồng thời giúp bộ phận kho theo dõi số lượng hàng từ khi nhập đến khi bàn giao cho người nhận.

## Phạm vi chức năng

- **Danh mục quà lưu niệm** — Quản lý mã SKU, tên quà, loại quà, đơn vị tính và hình ảnh. Người dùng có thể tìm theo tên hoặc lọc theo loại quà.
- **Nhập kho** — Lập phiếu nhập, ghi nhận số lượng thực nhận và tình trạng hàng. Số lượng đạt chuẩn được cộng vào tồn kho sau khi phiếu nhập được duyệt.
- **Đề xuất và xuất kho** — Đơn vị có nhu cầu lập phiếu ghi rõ mặt hàng, số lượng, mục đích và ngày cần nhận. Khi quản lý duyệt phiếu, số lượng tương ứng được giữ chỗ. Khi hoàn tất bàn giao, kho ghi giảm tồn thực tế.
- **Kiểm kê** — Đối chiếu số lượng thực đếm với số liệu trên sổ, ghi nhận nguyên nhân chênh lệch và lập đề xuất điều chỉnh.
- **Theo dõi tồn kho và báo cáo** — Tra cứu số lượng thực tế, số lượng đã giữ chỗ và số lượng còn khả dụng của từng mặt hàng. Bộ phận kho có thể theo dõi các mặt hàng chạm ngưỡng tồn thấp và tổng hợp số liệu nhập, xuất, điều chỉnh theo kỳ.

## Cấu trúc dự án

| Thư mục | Mục đích |
| --- | --- |
| `backend/` | Xử lý nghiệp vụ nhập, xuất, kiểm kê và lưu trữ dữ liệu kho. |
| `frontend/` | Giao diện tra cứu quà, lập phiếu và theo dõi hoạt động kho. |


## Nhóm tác giả: WinNux

Đổng Quốc Thái

Trần Nguyễn Xuân Sơn

Nguyễn Hoàng Long

Đặng Nhật Tinh
