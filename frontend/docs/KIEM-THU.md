# Kiểm thử giao diện kho quà lưu niệm HCMUE

## Môi trường

- Phạm vi của Long theo WinNux-Plan-v2 gồm W1-L đến W6-L và UC03.
- Mã nền `c123d8e`, nhánh `feature/frontend-stocktakes-reports`. Kết quả được ghi khi thay đổi frontend chưa commit. Cần ghi mã commit thực tế khi nhóm chốt bản bàn giao.
- Windows, Node.js 24.16.0, Vite 8.4.2, Chrome và Playwright 1.62.1, .NET 10, PostgreSQL thử biệt lập. Migration cuối `20261222185701_AddStockMovements`. Dữ liệu khởi tạo `clean`.
- [Hướng dẫn chạy](../README.md) và [kịch bản qua trình duyệt](../e2e/warehouse.cjs). Ba vai trò dùng các phiên tách biệt. Chỉ ghi nhận kết quả sau khi kiểm tra phản hồi hoặc đọc lại dữ liệu.
- Kiểm tra tĩnh và build frontend thành công. 62 kiểm thử bằng Node đạt. Backend biên dịch thành công. Kịch bản Chrome kết thúc với mã 0.

## Đối chiếu luồng chính

Các bộ ba số lần lượt là thực tế, giữ chỗ và khả dụng của LY-SU. Mã do hệ thống cấp trong lần chạy này có thể khác khi chạy lại.

| Bước | Chứng từ | Kỳ vọng | Đọc lại từ API |
| --- | --- | --- | --- |
| Tồn ban đầu | LY-SU | 10 / 0 / 10 | 10 / 0 / 10 |
| Duyệt cấp 7 ly | DX-0001 | 10 / 7 / 3 | 10 / 7 / 3 |
| Giao đủ 7 ly, đã ký và rời kho | PX-0001 | 3 / 0 / 3 | 3 / 0 / 3 |
| Nhận 5 ly, 4 đạt và 1 lỗi | PN-0001 | 7 / 0 / 7 | 7 / 0 / 7 |
| Gửi vòng 1, trả bổ sung, gửi vòng 2 | KK-0001 | 7 / 0 / 7 trước duyệt | 7 / 0 / 7 ở cả hai lần gửi |
| Duyệt điều chỉnh giảm 1 ly | KK-0001 phiên bản 6 | 6 / 0 / 6 | 6 / 0 / 6 |
| Xem báo cáo, mở phiếu nguồn | BC-0016 CSV và BC-0017 XLSX | 6 ly, 5 sổ | 6 ly, 5 sổ |

Trong các lần thử đầu, danh sách nhà cung cấp của bộ clean còn trống, truy nguồn toàn kho đã gửi nhầm mã SKU “null”, và thẻ thủ kho chưa tự đổi trạng thái sau khi quản lý duyệt. Kịch bản hiện tạo đối tác thử nếu cần. Giao diện đã sửa cách truyền bộ lọc và đọc lại biên bản khi có thông báo mới. Lần chạy cuối đã qua cả ba bước.

## Các tình huống đã kiểm tra

Các dòng dưới đây ghi phần đã thực hiện trong từng ca. Các nhánh phụ dùng cơ sở dữ liệu thử hoặc chứng từ khác với luồng chính.

| Ca liên quan | Thao tác và kết quả |
| --- | --- |
| T06 | Mở tồn kho bằng ba vai trò, tìm mã không tồn tại và kiểm tra cảnh báo sau khi giao 7 ly. Thủ kho và quản lý thấy cảnh báo. Người yêu cầu không thấy |
| T08, T14, T31 | Thủ kho lập hộ DX-0002 cho tài khoản khác. Quản lý trả bổ sung. Thủ kho sửa mục đích rồi gửi lại trên cùng mã, trạng thái trở về PENDING |
| T23–T26, T36 | Lưu nháp 0 và để trống dòng khác rồi tải lại. Dữ liệu phân biệt đúng. Khi khớp sổ, phiếu chuyển CLOSED. Kiểm tra giảm dưới số giữ chỗ bị chặn và mức bằng số giữ chỗ hợp lệ trên form |
| T25, T45 | Có giao dịch giữ chỗ sau mốc kiểm kê. Gửi vòng cũ nhận 409 và mở được vòng mới. Duyệt trên phiên bản đã được xử lý nhận 412, giao diện hiển thị quyết định mới |
| T27, T29 | Truy nguồn LY-SU và quay lại đúng kỳ. Chặn kết nối lúc tải CSV rồi thử lại thành công, dữ liệu xem vẫn còn. API báo cáo trả 403 với thủ kho |
| T39 | Báo cáo 60 SKU in ra 3 trang A4, lặp tiêu đề và giữ phần ký. Tên thử bắt đầu bằng dấu bằng được xuất dưới dạng văn bản. Kiểm tra XML của Excel không thấy ô công thức |
| T40 | Thêm mặt hàng sau khi mở báo cáo. Lần xuất theo phiên bản cũ nhận 409 và yêu cầu tải lại |
| T41 | Đổi tên và đơn vị của LY-SU. BM01 hiện cả hai giá trị. Đọc lại PDF BM02–BM05 vẫn thấy “Ly sứ HCMUE” và “Cái” |
| T48 | Mở KK-0001 từ chuông bằng tài khoản thủ kho thử, đổi vai trò sang người yêu cầu. Phiên cũ nhận 401. Sau khi đăng nhập lại, thông báo kiểm kê không còn hiển thị. API nhật ký trả 403 với hai vai trò ngoài quản lý |
| Màn hình nhỏ | Kiểm tra biên bản đã duyệt ở chiều rộng 390 px. Không tràn ngang toàn trang |

## Hồ sơ kèm theo

Bộ minh chứng gồm ảnh theo vai trò, sáu PDF, báo cáo CSV và XLSX. Bộ T39 dùng 60 mặt hàng trong một lần thử khác. Bộ T41 gồm các phiếu được in lại sau khi đổi thông tin mặt hàng. Mẫu in được kiểm tra bằng kết xuất PDF của Chrome, chưa xác nhận trên máy in giấy.

## Phần nhóm cần xác nhận

- Chạy lại kịch bản trên bản phát hành chung sau khi merge và ghi mã commit, người thử, người kiểm tra chéo và ngày xác nhận.
- Đo hiệu năng T47 theo cấu hình tải đã thống nhất, đối chiếu toàn bộ T01–T48 và kiểm tra phục hồi dữ liệu theo kế hoạch chung. Số kiểm thử Node không thể thay thế biên bản này.
- Thử lại trên máy của thành viên khác theo [hướng dẫn sử dụng](CHUONG-4.md). Tình trạng kiểm tra chéo và ký nhận hiện còn mở.
