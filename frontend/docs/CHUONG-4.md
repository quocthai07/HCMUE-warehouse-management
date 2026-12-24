# Chương 4. Cài đặt và sử dụng hệ thống quản lý kho quà lưu niệm

## 4.1. Môi trường thực hiện

Giao diện được xây dựng bằng React và Vite. Khi người dùng mở một phiếu, ứng dụng gửi yêu cầu đến API ASP.NET Core và đọc dữ liệu từ PostgreSQL. Mỗi thẻ trình duyệt giữ một phiên đăng nhập riêng. Cách tổ chức này giúp nhóm quan sát cùng một giao dịch ở cả ba vai trò.

Để chạy thử, thực hiện các bước tạo cơ sở dữ liệu, cập nhật migration và khởi động backend trong [README của dự án](../../README.md). Với cơ sở dữ liệu thử mới, chọn bộ dữ liệu `clean`. Trong thư mục `frontend`, chạy `npm ci` và `npm run dev`, sau đó mở địa chỉ Vite hiển thị. Cấu hình cổng kết nối và cách chạy tự động nằm trong [README frontend](../README.md).

## 4.2. Đăng nhập và tra cứu tồn kho

Kịch bản thực hành dùng ba phiên độc lập. Mật khẩu được đặt khi khởi tạo dữ liệu thử. Các tài khoản dưới đây chỉ áp dụng cho môi trường đó.

| Tài khoản | Vai trò | Công việc chính |
| --- | --- | --- |
| `demo_yeucau` | Người yêu cầu | Tra cứu, lập và theo dõi đề nghị cấp quà |
| `demo_thukho` | Thủ kho | Lập hộ, soạn hàng, bàn giao, nhập hàng và kiểm kê |
| `demo_quanly` | Quản lý kho | Xét duyệt, kiểm tra lịch sử, quản trị tài khoản và lập báo cáo |

Trong **Tra cứu tồn kho**, nhập mã SKU hoặc tên mặt hàng. Có thể tìm “so tay” để tra “Sổ tay”. Chọn nhóm và tình trạng tồn rồi bấm **Tìm kiếm**. Nếu danh sách trống, thử bỏ bớt điều kiện lọc.

Ví dụ, kho còn 10 ly và đã duyệt cấp 7 ly cho một đơn vị. Thủ kho vẫn đếm đủ 10 ly trên kệ, nhưng chỉ còn 3 ly có thể cấp cho yêu cầu khác. Khi bàn giao, số thực tế giảm còn 3 và số giữ chỗ về 0. Cảnh báo tồn thấp dựa trên số thực tế và chỉ xuất hiện với thủ kho, quản lý.

Trong **Danh mục quà**, thủ kho và quản lý có thể thêm, sửa, ngưng hoặc áp dụng lại mặt hàng. Cần ghi lý do để đối chiếu về sau. Mặt hàng đã có lịch sử có thể được chuyển sang ngưng sử dụng khi quản lý yêu cầu xóa.

## 4.3. Đề nghị cấp quà và bàn giao

1. Người yêu cầu chọn **Lập đề nghị**, điền bộ phận, người nhận, ngày cần và mục đích. Chọn LY-SU, nhập 7 và bấm **Gửi đề nghị**. Nếu lập hộ, thủ kho chọn **Lập đề nghị hộ** rồi chọn người yêu cầu có trong hệ thống.
2. Quản lý vào **Hàng chờ xét duyệt**, lọc theo loại chứng từ và thời điểm gửi. Mở đề nghị và kiểm tra từng dòng trước khi chọn **Duyệt đề xuất**. Nếu thiếu thông tin, chọn **Trả bổ sung** và ghi nội dung cần sửa. Người được phép sửa gửi lại trên cùng mã phiếu.
3. Thủ kho mở đề nghị đã duyệt, chọn **Lập phiếu xuất**, kiểm tra người nhận và số lượng rồi bấm **Trình duyệt**. Thông tin phiếu gốc được điền sẵn.
4. Quản lý mở phiếu xuất, xác nhận đã đối chiếu rồi duyệt. Thủ kho in phiếu và giao hàng. Sau khi giao đủ, ký giấy và ghi nhận thời điểm rời kho, thủ kho điền tình trạng hàng, đánh dấu các xác nhận và chọn **Xác nhận hoàn tất**.
5. Người yêu cầu mở lại đề nghị để kiểm tra tiến trình. Nếu phiếu xuất bị từ chối, xem lý do và lượng hàng còn giữ chỗ trước khi xử lý tiếp.

Có thể mở phiếu từ chuông thông báo hoặc dùng Ctrl+K để tìm theo mã. Từ phiếu đang xét duyệt, chọn **Trở về hàng chờ** để giữ bộ lọc hoặc **Mở phiếu chờ khác**.

## 4.4. Nhập hàng và đối soát

Thủ kho kiểm tra nhà cung cấp đang hợp tác, sau đó lập phiếu nhập. Với lô 5 ly, nếu có một ly bị mẻ thì nhập 5 theo chứng từ, 5 thực nhận, 4 đạt và 1 lỗi. Ghi rõ tình trạng hư hỏng và vị trí cách ly. Sau khi quản lý duyệt, chỉ 4 ly đạt được cộng vào số tồn sử dụng.

Khi có chênh lệch, mở phiếu nhập và chọn **Ghi đối soát NCC** nếu trạng thái phiếu cho phép. Ghi người liên hệ, thời điểm, kết quả và cách xử lý. Có thể in biên bản đối soát riêng. Trang **Nhà cung cấp** cũng cho phép mở các phiếu nhập trước đây của đối tác.

## 4.5. Kiểm kê và điều chỉnh tồn

Thủ kho vào **Kiểm kê → Lập biên bản**, nhập khu vực và thành phần tham gia. Chọn tất cả mặt hàng đang áp dụng hoặc chọn các SKU cụ thể. Bấm **Mở đợt kiểm kê** để máy chủ cấp mã KK và ghi nhận mốc tồn.

- Mỗi dòng phải có số thực đếm. Ô trống có nghĩa là chưa kiểm tra, còn 0 nghĩa là đã kiểm tra và không còn hàng.
- Với mỗi SKU đã chọn, cộng số lượng ở tất cả vị trí trong kho, kể cả kệ khác hoặc tủ trưng bày. Nếu chưa đếm xong, chọn **Lưu nháp**.
- Với dòng lệch, nhập lý do, kiểm tra mức tồn đề xuất rồi chọn **Đã đếm đủ mọi vị trí** trên chính dòng đó. Sửa số đếm hoặc mức đề xuất sẽ bỏ dấu xác nhận. Mức đề xuất phải đủ cho lượng đang giữ chỗ. Dòng khớp sổ giữ nguyên số tồn.
- Với biên bản chờ duyệt cũ thiếu xác nhận, quản lý chọn **Trả bổ sung**. Thủ kho mở vòng **Đếm lại** và xác nhận lại từng dòng lệch. Không sửa biên bản đã duyệt.
- **Lưu nháp** lưu các số đang nhập trong thẻ hiện tại. Đóng thẻ có thể mất phần nhập dở. Mã biên bản đã mở vẫn có trên máy chủ.
- Nếu khớp toàn bộ, **Gửi kết quả kiểm kê** sẽ đóng biên bản. Nếu lệch, chọn **Gửi đề nghị điều chỉnh**. Khi đang chờ duyệt, số tồn chưa thay đổi.
- Quản lý mở biên bản từ hàng chờ, đối chiếu và chọn duyệt, từ chối hoặc trả bổ sung. Khi được yêu cầu đếm lại, thủ kho đã mở biên bản chọn **Đếm lại** và nhập lý do. Vòng mới lấy mốc mới. Quản lý có thể mở **Lịch sử các vòng đếm** để xem số cũ.

Nếu kho đã phát sinh nhập, xuất hoặc giữ chỗ sau khi mở đợt, máy chủ có thể từ chối số liệu cũ. Xem danh sách SKU có biến động, mở vòng đếm lại hoặc trả bổ sung theo vai trò. Nếu có người vừa xử lý cùng phiếu, đọc trạng thái mới trước khi quyết định tiếp.

## 4.6. Lập báo cáo và truy nguồn

Quản lý mở **Báo cáo tồn kho**, chọn khoảng ngày theo giờ Việt Nam và nhập mã hàng nếu muốn xem riêng một SKU. Bỏ trống mã để xem toàn kho. Kỳ báo cáo phải bắt đầu từ ngày mở sổ trở đi. Kho hiện được hỗ trợ là HCMUE.

Chọn **Biến động** tại một dòng rồi mở mã chứng từ. Dùng **Trở về báo cáo** để giữ kỳ và mặt hàng đang xem. Số mở sổ thuộc tồn đầu kỳ. Phiếu mới duyệt xuất nhưng chưa bàn giao chưa được tính vào số xuất.

Sau khi đối chiếu, nhập nhận xét và chọn **Xuất CSV** hoặc **Xuất Excel**. Mỗi lần phát hành có một số riêng. In ngay sau khi xuất để bản in mang số vừa cấp. Khi chưa phát hành hoặc đã sửa nhận xét, bản in mang dấu bản nháp. Nếu phát sinh giao dịch mới trong kỳ, tải lại và kiểm tra các dòng trước khi xuất lại.

## 4.7. Tra cứu, in và lưu chứng từ

| Biểu mẫu | Vị trí in |
| --- | --- |
| BM01 | Sau khi lưu thay đổi mặt hàng. Quản lý in lại qua **Danh mục quà → Lịch sử / In** hoặc **Nhật ký** |
| BM02 | Chi tiết đề nghị đã lưu, ở cả ba vai trò theo quyền xem |
| BM03 | Chi tiết phiếu xuất hoặc màn hình bàn giao. Cột thực xuất chỉ có số khi đã giao |
| BM04 | Chi tiết phiếu nhập. Nút **In đối soát** xuất hiện khi đã có biên bản liên quan |
| BM05 | Chi tiết kiểm kê. Khi đang đếm, bản in có nhãn bản nháp |
| BM06 | Khu vực **Phát hành báo cáo** ở cuối trang báo cáo |

Chọn máy in hoặc **Lưu dưới dạng PDF**, khổ A4. Kiểm tra mã, ngày lập, tên hàng, đơn vị và các ô ký trước khi lưu. Biểu mẫu dùng chữ ký giấy. Một số trường người lập, người duyệt chỉ có mã tài khoản vì dữ liệu chi tiết chứng từ trả về mã định danh.

## 4.8. Kết quả thực hành

Trong lần chạy với 10 ly và 5 sổ, thủ kho giao 7 ly, nhập 4 ly đạt và điều chỉnh giảm 1 ly sau hai vòng kiểm kê. Số cuối kỳ là 6 ly và 5 sổ. Dòng LY-SU trên màn hình, CSV, Excel và bản in có cùng số liệu. [Biên bản kiểm thử](KIEM-THU.md) ghi rõ phạm vi và các bước cần kiểm tra chéo.
