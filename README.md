![Quản lý kho quà lưu niệm · Trường Đại học Sư phạm Thành phố Hồ Chí Minh · Nhóm WinNux](docs/images/cover.svg)

# HCMUE Warehouse Management

[Dashboard](#dashboard-quản-lý-kho) · [Chạy thử](#chạy-thử-với-docker) · [Kho mẫu](#khám-phá-kho-mẫu) · [Kiến trúc](#kiến-trúc-ứng-dụng) · [Hạ tầng](#hạ-tầng-docker-compose) · [ERD](#sơ-đồ-cơ-sở-dữ-liệu) · [Thư mục](#tổ-chức-thư-mục) · [Kiểm thử](#kiểm-thử) · [Vận hành](docs/operations.md)

Hệ thống quản lý kho quà lưu niệm của **Trường Đại học Sư phạm Thành phố Hồ Chí Minh**. Các đơn vị tra cứu quà và gửi đề nghị cấp phát. Thủ kho theo dõi hàng từ lúc nhập đến khi bàn giao. Quản lý xét duyệt và đối chiếu từng biến động với chứng từ gốc.

## Dashboard quản lý kho

[![Màn hình Tổng quan của quản lý kho với biểu đồ nhập xuất trong 30 ngày, mặt hàng xuất nhiều và chứng từ gần đây](docs/images/dashboard.png)](docs/images/dashboard.png)

*Ảnh chụp từ tài khoản `demo_quanly` sau khi thủ kho bàn giao hai phiếu PX-0074 và PX-0076 trên kho mẫu. Nhấn vào ảnh để xem kích thước gốc.*

## Chạy thử với Docker

Cần Docker và Docker Compose v2. Chạy các lệnh sau từ thư mục chứa [compose.yaml](compose.yaml).

**1. Tạo tệp cấu hình** nếu chưa có `.env`. Giữ nguyên tệp hiện tại nếu bạn đã cấu hình dự án.

```powershell
# PowerShell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

```bash
# Bash
test -e .env || cp .env.example .env
```

**2. Điền ba biến trong `.env`** theo [mẫu cấu hình](.env.example). Giữ `ASPNETCORE_ENVIRONMENT=Development` và `SEED_MODE=demo` để thử kho mẫu.

| Biến | Giá trị cần điền |
| --- | --- |
| `POSTGRES_PASSWORD` | Mật khẩu riêng cho PostgreSQL. Tránh dấu chấm phẩy trong chuỗi kết nối. |
| `DEMO_PASSWORD` | Mật khẩu đăng nhập chung cho các tài khoản mẫu. |
| `JWT_SIGNING_KEY_BASE64` | Khóa ngẫu nhiên ít nhất 32 byte, mã hóa Base64. |

<details>
<summary>Tạo khóa JWT bằng PowerShell hoặc OpenSSL</summary>

Chạy một trong hai cách rồi chép kết quả vào `JWT_SIGNING_KEY_BASE64`. Giữ khóa trong `.env` trên máy của bạn.

```powershell
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$rng.Dispose()
[Convert]::ToBase64String($bytes)
```

```bash
openssl rand -base64 32
```

</details>

**3. Khởi động và kiểm tra dịch vụ.** Để chỉ truy cập từ máy đang chạy demo, đặt `WEB_PORT=127.0.0.1:8080` trong `.env`.

```sh
docker compose up -d --build
docker compose ps -a
```

Mở [localhost:8080](http://localhost:8080). Dịch vụ `migrate` chạy một lần rồi thoát với mã `0`. Nếu giao diện chưa mở được, xem `docker compose logs migrate backend`. Dùng `docker compose down` để dừng và giữ dữ liệu.

> [!IMPORTANT]
> **Dữ liệu mẫu chỉ tự nạp khi CSDL chưa có bảng.** Đổi `SEED_MODE` sau lần chạy đầu sẽ không thay thế dữ liệu. Để thử bộ khác mà vẫn giữ kho cũ, [chạy một dự án Compose riêng](docs/development.md#kho-mẫu-với-200-chứng-từ).

## Khám phá kho mẫu

Bộ [demo.json](backend/Data/Seeds/demo.json) có **50 mặt hàng**, **12 nhà cung cấp** và **200 chứng từ**. Mở ba thẻ trình duyệt độc lập, đăng nhập từng vai trò bằng `DEMO_PASSWORD` và thử các thao tác sau.

| Vai trò | Tài khoản | Thử ngay trên giao diện |
| --- | --- | --- |
| Người yêu cầu | `demo_yeucau` | Vào **Đề nghị của tôi** để xem đề nghị cấp quà cho thành viên mới của câu lạc bộ. |
| Thủ kho | `demo_thukho` | Tra cứu `GHIM-AO` và tìm phiếu xuất đã sẵn sàng bàn giao. Cả 5 sản phẩm đều được giữ chỗ. |
| Quản lý | `demo_quanly` | Mở **Hàng chờ xét duyệt**, sau đó vào **Báo cáo tồn kho** để đối chiếu và xuất CSV hoặc XLSX. |

**Mốc đối chiếu BM06** ngay sau khi nạp, trước khi xử lý thêm phiếu. Chọn toàn kho từ ngày mở sổ (91 ngày trước ngày nạp) đến ngày nạp.

| Tồn đầu kỳ | Nhập đạt chuẩn | Xuất hoàn tất | Điều chỉnh | Tồn cuối kỳ |
| ---: | ---: | ---: | ---: | ---: |
| 2.335 | +1.255 | −673 | −2 | **2.915** |

### Khi nào số dư thay đổi?

**Kho có 10 ly sứ. Sau khi duyệt cấp 7 ly, còn bao nhiêu ly cho đơn vị khác?**

![Lúc lập đề nghị có 10 ly khả dụng. Khi duyệt, 7 ly được giữ chỗ và 3 ly còn khả dụng. Sau bàn giao, kho còn 3 ly và không còn giữ chỗ.](docs/images/allocation.svg)

Bộ mặc định chạy 13 nhóm kiểm thử. Chạy riêng T30 và T47 từ thư mục gốc sau khi build Release.

**T30 · Phục hồi và đối chiếu số dư**

```bash
python3 tests/verify-demo.py restore
```

Lệnh tự tạo kho mẫu `t30` trên PostgreSQL tạm, sao lưu 50 SKU và 200 chứng từ, kiểm tra SHA-256 rồi phục hồi vào `t30_restored`. Kết quả hiển thị thời gian phục hồi, số dư trước và sau, số SKU lệch, đối soát sổ kho và giữ chỗ theo BM02. Chương trình so từng dòng của 12 bảng, cấp lại quyền ứng dụng, đổi khóa ký, kiểm tra JWT cũ bị từ chối, đăng nhập lại và đối chiếu BM06. Bản sao và cụm thử được dọn khi kết thúc. Lệnh không cần tệp trong Downloads hay thông tin đăng nhập của kho đang dùng.

**T47 · Đo tải**

Để đo T47 riêng, chạy `python3 tests/verify-demo.py load` (Windows dùng `python`). Cần khoảng 6 phút cộng thời gian dựng CSDL thử. Không chạy `tests/load-fixture.sql` trên kho đang sử dụng. Xem [kịch bản, kết quả đo và giới hạn](docs/son-w5-w6.md).

Kết quả T47 gồm thời điểm chạy, phiên bản Git và PostgreSQL, số mẫu, p95, thời gian lớn nhất của từng luồng, thời gian xuất CSV/XLSX, tổng phản hồi theo mã HTTP, số lỗi 4xx/5xx và số lỗi mạng. Mặc định bài đo đặt `DOTNET_PROCESSOR_COUNT=2` nếu chưa cấu hình. Tải gồm 20 phiên, 60 giây làm nóng và 300 giây đo. Số mẫu và p95 chỉ tính trong 300 giây đo. Bộ đếm HTTP tính từ lúc làm nóng đến hết bước xuất báo cáo, bỏ qua các bước khởi động và đăng nhập.

| Chứng từ | Tác động đến kho |
| --- | --- |
| **BM02** · Đề nghị cấp quà | Khi duyệt, hệ thống giữ chỗ cho toàn bộ dòng hàng. Nếu thiếu một dòng, phiếu vẫn chờ duyệt. |
| **BM03** · Xuất kho | Khi bàn giao, tồn thực tế và lượng giữ chỗ cùng giảm. |
| **BM04** · Nhập kho | Khi duyệt, chỉ hàng đạt chuẩn được cộng vào tồn. Hàng lỗi được theo dõi riêng. |
| **BM05** · Kiểm kê | Khớp sổ thì đóng biên bản. Nếu có chênh lệch, quản lý duyệt trước khi điều chỉnh tồn. |
| **BM06** · Báo cáo | Tổng hợp từ sổ biến động theo ngày Việt Nam. Có thể xem chứng từ gốc và xuất báo cáo. |

## Kiến trúc ứng dụng

![React gọi Minimal API qua HTTP. ASP.NET Core kiểm tra quyền và xử lý chứng từ, EF Core và Npgsql kết nối PostgreSQL.](docs/images/architecture.svg)

- [Giao diện React](frontend/src/features/) tổ chức theo nghiệp vụ. Mỗi thẻ trình duyệt lưu phiên riêng. Máy chủ kiểm tra quyền ở từng yêu cầu.
- [API ASP.NET Core](backend/Program.cs) dùng `clientRequestId` để nhận diện lệnh lập phiếu gửi lặp. Khi xử lý phiếu, `If-Match` giúp phát hiện phiên bản đã cũ.
- [StockService](backend/Modules/Inventory/StockService.cs) khóa mặt hàng theo thứ tự SKU và ghi số dư, biến động cùng nhật ký trong giao dịch của chứng từ. [BM06](backend/Modules/Reports/) đọc sổ để tính lại số tồn theo kỳ.

## Hạ tầng Docker Compose

![Trình duyệt kết nối Nginx, Nginx chuyển đường dẫn API đến backend nội bộ. Dịch vụ migrate chuẩn bị PostgreSQL trước khi backend chạy. Volume pgdata lưu dữ liệu.](docs/images/infrastructure.svg)

[Nginx](frontend/nginx.conf) phục vụ giao diện và chuyển tiếp `/api/` đến `backend:8080` trong mạng Compose. Cổng web mặc định trên máy là `8080`. PostgreSQL chỉ mở cổng `54320` trên `127.0.0.1` cho công cụ quản trị cục bộ.

Khi chạy ngoài môi trường demo, xem [hướng dẫn vận hành](docs/operations.md) để cấu hình TLS, phân quyền CSDL, sao lưu và phục hồi. Trong `Production`, dịch vụ `migrate` chỉ cập nhật lược đồ.

## Sơ đồ cơ sở dữ liệu

Mỗi chứng từ có một bảng lưu thông tin chung và một bảng lưu các dòng hàng theo SKU. Khi tồn kho thay đổi, mỗi dòng trong `stock_movements` liên kết với một sự kiện trong `audit_events` để truy lại người thực hiện và thời điểm ghi sổ.

[![ERD gồm 17 bảng nghiệp vụ PostgreSQL về chứng từ, mặt hàng, sổ kho và tài khoản](docs/images/erd.svg)](docs/images/erd.svg)

[Phóng to sơ đồ](docs/images/erd.svg) · [Tra cứu khóa chính và 30 khóa ngoại](docs/database.md)

## Tổ chức thư mục

| Đường dẫn | Nội dung |
| --- | --- |
| [`frontend/src/features/`](frontend/src/features/) | Màn hình React và các hàm gọi API theo nghiệp vụ |
| [`backend/Modules/`](backend/Modules/) | Endpoint, quy tắc nghiệp vụ và mô hình dữ liệu của từng module |
| [`backend/Common/`](backend/Common/) | Xử lý lỗi, phân trang, phiên bản chứng từ và nhật ký dùng chung |
| [`backend/Data/`](backend/Data/) | `WarehouseDbContext`, migration và các bộ dữ liệu mẫu JSON |
| [`database/`](database/) | Cấu hình PostgreSQL, phân quyền và truy vấn đối soát |
| [`tests/`](tests/) · [`frontend/test/`](frontend/test/) | Kiểm thử backend, giao dịch trên PostgreSQL và giao diện |
| [`docs/`](docs/) | Hướng dẫn phát triển, vận hành và [hình minh họa](docs/images/) |

<details>
<summary>Tra cứu mã nguồn theo biểu mẫu BM02–BM06</summary>

| Biểu mẫu | Giao diện React | Backend .NET |
| --- | --- | --- |
| BM02 · Đề nghị cấp quà | [requests](frontend/src/features/requests/) | [StockRequests](backend/Modules/StockRequests/) |
| BM03 · Xuất kho | [issues](frontend/src/features/issues/) | [StockIssues](backend/Modules/StockIssues/) |
| BM04 · Nhập kho | [receipts](frontend/src/features/receipts/) | [StockReceipts](backend/Modules/StockReceipts/) |
| BM05 · Kiểm kê | [stocktake](frontend/src/features/stocktake/) | [Stocktakes](backend/Modules/Stocktakes/) |
| BM06 · Báo cáo | [reports](frontend/src/features/reports/) | [Reports](backend/Modules/Reports/) |

</details>

## Kiểm thử

Chạy từ thư mục gốc với .NET SDK 10 và Node.js 24. Các lệnh dưới đây kiểm tra backend và frontend mà không cần khởi động kho demo.

```sh
dotnet test tests/WarehouseManagement.UnitTests/WarehouseManagement.UnitTests.csproj -c Release
cd frontend
npm ci
npm run lint
node --test
npm run build
```

Để kiểm tra giao dịch đồng thời, phân quyền API, dữ liệu mẫu và khôi phục, chạy [bộ kiểm thử tích hợp](docs/development.md#kiểm-tra-giao-dịch-và-bàn-giao) trên cụm PostgreSQL tạm.

## Tài liệu dự án

| Bạn muốn… | Xem hướng dẫn |
| --- | --- |
| Chạy API trực tiếp, đổi bộ dữ liệu hoặc thử bàn giao 7 ly | [Phát triển và kiểm thử](docs/development.md) |
| Chạy Vite, kết nối API và kiểm tra giao diện | [Frontend](frontend/README.md) · [Kịch bản kiểm thử](frontend/docs/KIEM-THU.md) |
| Tra cứu quy tắc kiểm kê và các quyết định nghiệp vụ | [D04–D06](docs/d04-d06.md) |
| Cài mới, nâng cấp hoặc phục hồi kho | [Vận hành Docker](docs/operations.md) · [SQL đối soát](database/verify-release.sql) |
| Xem kết quả đo tải và diễn tập phục hồi | [Bàn giao W5–W6](docs/son-w5-w6.md) |

## Nhóm WinNux

Đổng Quốc Thái · Trần Nguyễn Xuân Sơn · Nguyễn Hoàng Long · Đặng Nhật Tinh

<sub>Đồ án môn học · HCMUE. Logo, khẩu hiệu và hình minh họa khuôn viên được trích từ mẫu trình chiếu của trường.</sub>
