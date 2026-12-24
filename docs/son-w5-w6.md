# Bàn giao W5-S và W6-S · WinNux

Bản thử ngày 24/12/2026 dùng mã nguồn `main` tại `d480450` và các thay đổi của nhánh `feature/son-release-readiness`. Backend 1.0.0, migration cuối `20261222185701_AddStockMovements`. PR #17 chỉ đổi frontend. Các phép đo API và phục hồi thực hiện với cùng mã backend trước và sau khi ghép PR. Tất cả số liệu dưới đây đến từ CSDL thử biệt lập.

## W5-S · Tích hợp sổ, nhật ký và thông báo

Kho mới có thể chưa có SKU. Mốc lập BM06 lấy từ sự kiện mở sổ duy nhất của kho HCMUE, theo ngày Việt Nam. Thiếu hoặc trùng mốc trả 409. Ngày báo cáo sớm hơn mốc trả 400. Giao dịch của từng SKU vẫn lấy từ sổ biến động. Không thêm biến động giả khi mở kho rỗng.

| Ca | Kết quả đã đối chiếu |
| --- | --- |
| T12, T19, T34 | Hai đề nghị cùng nhắm 10 ly. A giữ 7, B cần 4 ly và 1 sổ bị từ chối duyệt, không giữ sổ. Giao đồng thời chỉ trừ một lần. Lỗi dòng thứ hai hoàn tác cả giao dịch. |
| T21 | Chứng từ 6, nhận 5, đạt 4, hỏng 1, thiếu 1. Duyệt lặp chỉ cộng 4. |
| T24, T25 | Phải giải trình khi lệch. Chưa duyệt vẫn có 7 ly. Vòng đếm cũ bị chặn khi tồn đổi. Vòng hai được duyệt, sổ còn 6, truy được người lập và duyệt. |
| T27, T40 | Chuỗi API từ đầu kỳ cho LY-SU bằng 10 + 4 − 7 − 1 = 6, SO-TAY bằng 5. Truy ngược BM03–BM05, từ chối xuất phiên bản cũ, đọc lại từng SKU và tổng trong CSV và XLSX. |
| T33 | D01 đang tắt. Hủy trả 404, từ chối BM03 giữ nguyên số đã giữ và lịch sử. Nhánh hủy khi D01 bật chưa nghiệm thu. |
| T46, T48 | Kho trắng lập được BM06 với số 0. Nhập 5, xuất 2 còn 3. Thủ kho và quản lý mở đúng biên bản từ chuông sau khi tải lại. Người yêu cầu không thấy biên bản. |

Kịch bản [Chromium của PR #17](../frontend/e2e/warehouse.cjs) chạy trên CSDL riêng qua Vite preview. DX-0001 → PX-0001 → PN-0001 → KK-0001 qua hai vòng, còn 6 ly và 5 sổ. Đã xuất hai định dạng BM06 và tạo sáu PDF BM01–BM06. Mã biên bản của kịch bản API là KK-0002 vì KK-0001 dùng thử mốc cũ. Xem thêm [quy trình kiểm tra giao diện](../frontend/docs/KIEM-THU.md).

## W6-S · Kiểm tra CSDL và khôi phục

[Truy vấn M7](../database/verify-release.sql) dùng một ảnh chụp chỉ đọc và dừng khi phát hiện lỗi. Chạy sau khi tạo quản lý đầu tiên hoặc nâng cấp, rồi chạy lại trên bản phục hồi. Dùng tài khoản migration và xác nhận đúng tên CSDL.

```bash
docker compose exec -T postgres sh -c 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < database/verify-release.sql
```

- Kiểm tra mốc mở sổ, các khóa ngoại của nhà cung cấp, dòng kiểm kê và biến động, cùng chỉ mục duy nhất ngăn ghi trùng. So tồn và số giữ theo từng SKU với sổ và BM02 đã duyệt. Kiểm tra liên kết chứng từ, người thao tác và thời điểm với nhật ký.
- Đọc `legacy_receipts_to_review` trước khi ký xác nhận. Phiếu mới thiếu nhà cung cấp hoặc thông tin giao hàng làm kiểm tra thất bại. Với phiếu cũ, cần đối chiếu chứng từ thật và chạy lại trước khi siết `NOT NULL`. Không tự điền dữ liệu lịch sử. Bản này giữ nguyên 8 migration.
- T30 đã chạy SQL nâng cấp hai lần trên CSDL trắng, thử tạo quản lý đầu tiên đồng thời và xác nhận tài khoản ứng dụng không thể sửa sổ hoặc nhật ký. Nâng cấp từ `AddItemCatalogAndReceipts` giữ nguyên dữ liệu cũ ở 11 bảng, tiếp tục được các phiếu BM02–BM04 đang mở.
- T30 trên bản sao chuỗi kiểm kê đối chiếu dòng BM05, nhật ký, sổ, nội dung và phiên bản BM06. Đổi khóa ký làm JWT cũ bị từ chối. Đăng nhập lại thành công.

| Phép thử | Kết quả |
| --- | --- |
| Phục hồi chuỗi API | Bản sao 65.050 byte. Tạo DB và phục hồi mất 0,120 giây, hoàn tất kiểm tra BM05 và BM06 sau 3,933 giây. |
| Docker, dữ liệu tổng hợp | Bản sao 516.284 byte qua kiểm tra SHA-256. Tạo DB và phục hồi mất 0,297 giây. Sau 5,506 giây đã cấp lại quyền, đổi khóa, khởi động backend và đọc báo cáo qua Nginx. |
| Đối chiếu Docker | 1.000 SKU, 10.000 phiếu, tồn 99.815, giữ 0 trước và sau. Quay về image từ `c123d8e` trên cùng lược đồ, sau đó chạy lại bản mới. Kiểm tra lại với frontend PR #17 đạt. |

Các thời gian trên bắt đầu từ bước tạo CSDL đích, gồm thời gian chờ khởi động ở phép đo tới API. Chưa tính chuyển bản sao từ nơi lưu, kiểm kê giao dịch phát sinh hoặc phê duyệt mở lại. Đây là dữ liệu cục bộ trên bộ nhớ tạm.

## W6-S · Đo tải T47

Máy thử Intel Core Ultra 5 125U, RAM 15 GiB, Linux, .NET SDK 10.0.116, ASP.NET Core 10.0.14, EF Core 10.0.16, PostgreSQL 18.7, Node 26.15.1. API Release chạy trên cùng máy với PostgreSQL, `DOTNET_PROCESSOR_COUNT=2`, `fsync=on` cho T47. Thư mục tạm nằm trên tmpfs. Kết quả là thời gian máy khách gọi API qua localhost.

Bộ dữ liệu có 1.000 SKU, 365 phiếu nhập và 9.635 đề nghị. Hai mươi phiên JWT độc lập của cùng một quản lý, mỗi phiên tra cứu một trang 25 dòng và duyệt một phiếu mỗi giây, phân SKU để tránh tranh khóa. Làm nóng 60 giây, đo 300 giây, đọc thêm 10 báo cáo trong lúc ghi. Sau khi ổn định, xuất kỳ 365 ngày và so khớp với báo cáo. Lần đo thứ hai cho kết quả sau.

| Chỉ tiêu | Mẫu | Kết quả | Ngưỡng đề xuất |
| --- | ---: | ---: | ---: |
| N03 · p95 tra cứu tồn | 6.000 | 7,8 ms | ≤ 1 giây |
| N03 · p95 duyệt BM02 | 6.000 | 13,5 ms | ≤ 2 giây |
| N04 · tải CSV | 1.000 SKU | 0,054 giây | ≤ 10 giây |
| N04 · tải XLSX | 1.000 SKU | 0,065 giây | ≤ 10 giây |

Không có lỗi HTTP khi đo, không lệch sổ hoặc giữ chỗ. N01 chạy riêng 50 cặp đồng thời, mỗi cặp tranh cùng một SKU mới với 10 đơn vị. Mỗi bên cần 7, một bên nhận 200 và một bên nhận 409. Từng vòng có một lần ghi giữ, tồn 10, giữ 7, khả dụng 3.

## Chạy lại

Từ thư mục gốc, chuẩn bị công cụ theo [README](../README.md#kiểm-tra-giao-dịch-và-bàn-giao). Kiểm thử tự dựng cụm PostgreSQL và đóng sau khi chạy. Không dùng dữ liệu thật cho các lệnh thử.

```bash
(cd backend && dotnet tool restore)
dotnet build tests/Reservations -c Release
dotnet test tests/WarehouseManagement.UnitTests -c Release
python3 tests/verify-demo.py
python3 tests/verify-demo.py load
(cd frontend && npm ci && npm run lint && npm run build && node --test test/*.test.js)
```

Bộ mặc định gồm 11 nhóm. Có thể chọn `python3 tests/verify-demo.py chain upgrade deploy release contention` để thử riêng các luồng liên quan. Đã đạt 59 bài xUnit và 12 tệp kiểm thử frontend. Bộ nạp dữ liệu T47 chỉ dùng với CSDL tạm mới của lệnh `load`.

## Quay lui và phục hồi

1. Trước khi thay phiên bản, chặn ghi, ghi nhận mã nguồn, ID image, migration cuối, mốc sao lưu, số phiếu theo trạng thái và tổng tồn. Lưu bản sao theo [hướng dẫn nâng cấp](../README.md#nâng-cấp), kiểm tra danh sách và SHA-256. Giới hạn quyền đọc, mã hóa và lưu bản sao độc lập.
2. Nếu lược đồ tương thích và chỉ ứng dụng lỗi, dùng lại image đã kiểm tra cùng lược đồ. Không chạy backend chưa có sổ trên DB đã mở sổ M6.
3. Nếu lược đồ không tương thích, giữ nguyên CSDL hiện tại để đối chiếu. [Phục hồi vào CSDL khác](../README.md#khôi-phục), chọn đúng phiên bản ứng dụng tương ứng hoặc thử nâng cấp bản sao trước. Cấp lại quyền, so chứng từ phát sinh sau mốc sao lưu, xác nhận phương án xử lý với quản lý trước khi chuyển kết nối. Không hạ migration trên dữ liệu đang dùng.
4. Đổi khóa ký, chạy M7 trên bản có sổ, kiểm tra token cũ trả 401, đăng nhập lại và đối chiếu tồn, phiếu, báo cáo. Nếu có sai lệch thì giữ chế độ bảo trì. Theo dõi lỗi API và độ trễ sau khi mở ghi.

## Phạm vi cần xác nhận trước vận hành

Các phép đo trên thuộc bản trước D04. Xem [thay đổi BM05 và phiếu xác nhận D04–D06](d04-d06.md) khi nâng cấp từ bản này.

- D04 và D05 cần Sơn cùng Thái xác nhận phạm vi đếm đủ các vị trí trong một kho, mốc đầu ngày Việt Nam và quy tắc đánh số phát hành.
- D06 cần đại diện quản lý xác nhận quản trị viên đầu tiên, hạn mức, lịch và thời gian giữ bản sao. Mục tiêu đề xuất là mất tối đa 24 giờ dữ liệu và khôi phục trong 2 giờ. Cần thử lại trên hạ tầng đích và kiểm tra chéo với Tinh.
- Máy thử không tạo được cặp mạng ảo veth. Ba container dùng chung mạng cô lập, không công bố cổng, Nginx gọi API qua loopback. Cần chạy lại Compose với mạng bridge, DNS dịch vụ, TLS, lưu trữ bền vững và lịch sao lưu thật trước phát hành.

ID image thử cục bộ, chưa phát hành lên registry.

```text
backend   sha256:74962d1850cd6a51bf7466e6ce3dfce8ddf5ba677376e37070bb3ce36ab85030
frontend  sha256:564536b9706902d0e3f0564a570ec9bb98356a5f339957b555cf8db796904437
postgres  sha256:2e118f7c0f11ae3539241437f0c202cfbd8d6f3ee5188828b37fe8ee7eaeeb05
```
