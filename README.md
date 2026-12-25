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

## Chạy backend demo

Backend 1.0.0 dùng .NET 10, EF Core và dotnet-ef 10.0.16, Npgsql EF 10.0.4. Cần PostgreSQL đang chạy và một tài khoản có quyền tạo CSDL thử. Các lệnh dưới đây dùng Bash, công cụ PostgreSQL và OpenSSL. Cấu hình mật khẩu PostgreSQL trong `~/.pgpass` với quyền `0600` nếu máy chủ yêu cầu.

Trên máy Arch dùng SDK 10.0.116, nếu MSBuild báo `MSB4242` vì thiếu workload manifest 10.0.114, chạy `export MSBuildEnableWorkloadResolver=false` trong shell dùng cho backend. Dự án web này dùng SDK và targeting pack .NET 10.

### Tự nạp JSON lần đầu

Khi khởi động trong `Development`, backend kiểm tra CSDL trước khi chạy migration. Nếu chưa có bảng, ứng dụng đọc JSON, chạy migration rồi nạp toàn bộ dữ liệu trong một giao dịch. Khi đã có bảng, dù bảng còn rỗng, khởi động lại hoặc đổi `SEED_MODE` đều không tự nạp. Dịch vụ `migrate` của Compose vẫn áp dụng các migration mới. Trong `Production`, Compose chỉ chạy migration và API không tự nạp dữ liệu mẫu.

| `SEED_MODE` | Tệp dữ liệu | Nội dung |
| --- | --- | --- |
| `demo` (mặc định) | [demo.json](backend/Data/Seeds/demo.json) | 20 tài khoản, 50 mặt hàng, 12 nhà cung cấp, 200 chứng từ |
| `clean` | [clean.json](backend/Data/Seeds/clean.json) | 3 tài khoản, 2 mặt hàng, chưa có chứng từ |
| `issue-fixture` | [issue-fixture.json](backend/Data/Seeds/issue-fixture.json) | Như `clean`, có thêm đề nghị đã duyệt giữ 7 ly |

Với Docker Compose, điền `.env` theo `.env.example`, đặt `DEMO_PASSWORD` và chạy `docker compose up -d --build`. Khi chạy .NET trực tiếp, đặt `Demo__Password`. Mật khẩu được băm khi tạo tài khoản và không lưu trong JSON.

**Sửa dữ liệu mẫu.** Trong tệp đã chọn, `users` khai báo tài khoản, `openedBy` chọn quản lý mở sổ, `suppliers` khai báo nhà cung cấp và `items` khai báo mặt hàng cùng số lượng đầu kỳ `opening`. Mỗi tên `category` tạo một nhóm hàng. Trong `events`, dùng cùng `ref` cho các bước của một phiếu. Phiếu xuất liên kết với đề nghị qua trường `request`. Các bước xếp theo thời gian, với `at`, `leftAt`, `occurredAt` là khoảng thời gian `[d.]hh:mm:ss` tính từ lúc mở sổ cách hiện tại `daysAgo` ngày. Ứng dụng tính tồn, giữ chỗ và ghi nhật ký theo từng bước.

Build lại sau khi sửa tệp nguồn để cập nhật bản sao trong thư mục chạy. Muốn thử bộ khác, dùng CSDL phát triển mới. Nếu một bước nghiệp vụ lỗi sau khi tạo bảng, giao dịch nạp sẽ hoàn tác và các bảng vẫn còn. Sau khi sửa dữ liệu và build lại, có thể chủ động chạy `dotnet run -c Release --no-build -- --seed demo` từ `backend/` trên CSDL thử đã migrate còn rỗng. Với Compose dùng `docker compose run --rm --entrypoint dotnet migrate WarehouseManagement.dll --seed demo` sau khi build lại image.

### Chạy trực tiếp với bộ đầu kỳ nhỏ

Từ gốc dự án, chọn tên một **CSDL mới** và thay `warehouse_demo` bằng tài khoản PostgreSQL của máy.

```bash
cd backend
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=warehouse_demo
export PGDATABASE=hcmue_clean
createdb "$PGDATABASE"
export ConnectionStrings__DefaultConnection="Host=$PGHOST;Port=$PGPORT;Username=$PGUSER;Database=$PGDATABASE"

read -rsp 'Mật khẩu cho ba tài khoản demo: ' Demo__Password
echo
export Demo__Password
export Jwt__Issuer=hcmue-warehouse Jwt__Audience=hcmue-web
export Jwt__SigningKeyBase64="$(openssl rand -base64 32)"

dotnet restore
dotnet tool restore
dotnet build -c Release --no-restore
SEED_MODE=clean dotnet run -c Release --no-build --launch-profile http -- --init-dev
```

Ngay sau seed đầu kỳ, lưu bản sao vào thư mục riêng của người chạy rồi khởi động API.

```bash
umask 077
mkdir -p "$HOME/hcmue-backups"
pg_dump -Fc -f "$HOME/hcmue-backups/$PGDATABASE.dump" "$PGDATABASE"
dotnet run -c Release --no-build --launch-profile http
```

API demo chạy tại `http://localhost:5168/api`. Dùng HTTPS khi triển khai ngoài localhost. Gửi `POST /api/auth/login` với `username` và `password`. Ba tài khoản dùng mật khẩu vừa nhập. Dùng `accessToken` trong header `Authorization: Bearer <accessToken>` để gọi `GET /api/auth/me` và `GET /api/inventory`.

| Tài khoản | Vai trò |
| --- | --- |
| `demo_yeucau` | REQUESTER |
| `demo_thukho` | CLERK |
| `demo_quanly` | MANAGER |

Với `clean`, ly có tồn thực tế / giữ / khả dụng là **10/0/10**, sổ là **5/0/5**. `isLowStock` so sánh tồn thực tế với ngưỡng. Giao diện dùng vai trò để hiển thị cảnh báo cho thủ kho và quản lý. JWT có hạn 15 phút. Đăng xuất bằng `POST /api/auth/logout` thu hồi các JWT đang dùng của tài khoản.

### Kho mẫu với 200 chứng từ

Dùng chế độ `demo` để trình diễn, tra cứu và lập báo cáo trên **CSDL phát triển mới**. Chế độ này tạo 20 tài khoản (một tài khoản bị khóa), 10 nhóm hàng, 50 mặt hàng, 12 nhà cung cấp và 200 chứng từ. Sổ mở 91 ngày trước thời điểm nạp. Sau 12 tuần giao dịch là các phiếu gần đây để tiếp tục xử lý.

| Biểu mẫu | Số lượng | Tình huống để thử |
| --- | ---: | --- |
| BM02 · Đề nghị | 80 | Chờ duyệt, trả bổ sung, từ chối, đã duyệt và đã hoàn tất |
| BM03 · Xuất kho | 76 | Một phiếu chờ duyệt, hai phiếu sẵn sàng bàn giao, 73 phiếu hoàn tất |
| BM04 · Nhập kho | 28 | Hàng lỗi, giao thiếu, đối chiếu nhà cung cấp và phiếu cần bổ sung |
| BM05 · Kiểm kê | 16 | Đang đếm, chờ duyệt, khớp sổ và điều chỉnh tăng hoặc giảm |

**Chạy song song bằng Docker Compose.** Tại thư mục gốc, dùng tệp `.env` phát triển đã điền các giá trị bắt buộc theo `.env.example`. Chọn tên dự án Compose chưa dùng và hai cổng còn trống. Ví dụ sau tạo volume riêng `hcmue-demo-200_pgdata` và chỉ mở cổng trên máy cục bộ.

```bash
ASPNETCORE_ENVIRONMENT=Development SEED_MODE=demo DB_PORT=54321 WEB_PORT=127.0.0.1:8081 \
  docker compose -p hcmue-demo-200 up -d --build
```

Mở [ứng dụng mẫu](http://127.0.0.1:8081) và nhập một trong ba tên đăng nhập ở trên với mật khẩu `DEMO_PASSWORD`. Để dừng bản này và giữ dữ liệu, chạy `docker compose -p hcmue-demo-200 down`.

**Chạy trực tiếp với .NET.** Dùng cấu hình ở trên với tên CSDL mới, chẳng hạn `hcmue_demo_200`. Sau khi build, chạy ngay `dotnet run -c Release --no-build --launch-profile http` để khởi tạo kho và mở API. Bỏ qua bước `SEED_MODE=clean` và lệnh migration thủ công để ứng dụng nhận biết CSDL chưa có bảng.

**Đối chiếu ngay sau khi nạp**

- Vào bằng `demo_thukho`. Mã `TRANH-CS1` hết hàng, `MO-HINH` dưới ngưỡng và `GHIM-AO` có 5 sản phẩm đã giữ hết cho một phiếu sẵn sàng bàn giao. Xác nhận bàn giao sẽ đưa tồn và giữ chỗ của `GHIM-AO` cùng về 0.
- Vào bằng `demo_yeucau` để xem đề nghị cấp quà cho thành viên mới của câu lạc bộ. Tài khoản này chỉ thấy đề nghị thuộc phạm vi của mình.
- Vào bằng `demo_quanly` để lập BM06 từ ngày mở sổ đến ngày nạp. Toàn kho có 2.335 đầu kỳ, nhập 1.255, xuất 673, điều chỉnh giảm 2 và còn 2.915. Sau khi xử lý phiếu, số liệu sẽ thay đổi.
- Chạy `python3 tests/verify-demo.py startup demo` sau khi build Release để thử nạp hai lần, kiểm tra sổ, xuất CSV/XLSX và bàn giao trên PostgreSQL tạm.

### Dữ liệu bàn giao cho Tinh

Trong shell đã cấu hình ở trên, dừng API rồi chọn CSDL riêng cho fixture.

```bash
export PGDATABASE=hcmue_issue_fixture
createdb "$PGDATABASE"
export ConnectionStrings__DefaultConnection="Host=$PGHOST;Port=$PGPORT;Username=$PGUSER;Database=$PGDATABASE"
SEED_MODE=issue-fixture dotnet run -c Release --no-build --launch-profile http -- --init-dev
dotnet run -c Release --no-build --launch-profile http
```

Lệnh seed in `requestId` của BM02 đã duyệt 7 ly. BM03 chưa được lập. API tồn phải trả ly **10/7/3**, sổ **5/0/5**. Chạy lại seed trên CSDL đã nạp sẽ giữ nguyên tài khoản, tồn và chứng từ.

### Khôi phục đầu kỳ để Long diễn tập

Dừng API. Từ thư mục `backend/`, dùng cùng cấu hình PostgreSQL, issuer, audience và mật khẩu tài khoản demo ban đầu. Chọn tên CSDL mới cho mỗi lần khôi phục. Đổi khóa ký để yêu cầu đăng nhập lại sau khi phục hồi phiên bản tài khoản từ bản sao.

```bash
export PGDATABASE=hcmue_rehearsal_01
createdb "$PGDATABASE"
pg_restore --exit-on-error --single-transaction --no-owner -d "$PGDATABASE" "$HOME/hcmue-backups/hcmue_clean.dump"
export ConnectionStrings__DefaultConnection="Host=$PGHOST;Port=$PGPORT;Username=$PGUSER;Database=$PGDATABASE"
export Jwt__SigningKeyBase64="$(openssl rand -base64 32)"
dotnet run -c Release --no-build --launch-profile http
```

Đăng nhập mới và tra tồn. Ly phải về **10/0/10**, sổ **5/0/5**. Nếu đã dùng tên khác cho CSDL đầu kỳ, thay tên file dump tương ứng.

### Kiểm tra giao dịch và bàn giao

Chạy từ gốc dự án trên Linux hoặc Windows với Python 3.11+ và PostgreSQL server/client, bằng tài khoản thường có quyền chạy `initdb`. Linux cần PostgreSQL trong `PATH`, Windows tự tìm trong `C:\Program Files\PostgreSQL`. Bộ kiểm thử tự tạo cụm PostgreSQL tạm, mật khẩu và khóa ký riêng, không đụng tới CSDL đang dùng.

```bash
(cd backend && dotnet tool restore)
dotnet build tests/Reservations -c Release
python3 tests/verify-demo.py
```

Trên Windows dùng PowerShell:

```powershell
dotnet tool restore --tool-manifest backend/.config/dotnet-tools.json
dotnet build tests/Reservations -c Release
python tests/verify-demo.py
```

Bộ mặc định chạy 13 nhóm kiểm thử. Chạy riêng T30 và T47 từ thư mục gốc sau khi build Release.

**T30 · Phục hồi và đối chiếu số dư**

```bash
python3 tests/verify-demo.py restore
```

Lệnh tự tạo kho mẫu `t30` trên PostgreSQL tạm, sao lưu 50 SKU và 200 chứng từ, kiểm tra SHA-256 rồi phục hồi vào `t30_restored`. Kết quả hiển thị thời gian phục hồi, số dư trước và sau, số SKU lệch, đối soát sổ kho và giữ chỗ theo BM02. Chương trình so từng dòng của 12 bảng, cấp lại quyền ứng dụng, đổi khóa ký, kiểm tra JWT cũ bị từ chối, đăng nhập lại và đối chiếu BM06. Bản sao và cụm thử được dọn khi kết thúc. Lệnh không cần tệp trong Downloads hay thông tin đăng nhập của kho đang dùng.

**T47 · Đo tải**

Để đo T47 riêng, chạy `python3 tests/verify-demo.py load` (Windows dùng `python`). Cần khoảng 6 phút cộng thời gian dựng CSDL thử. Không chạy `tests/load-fixture.sql` trên kho đang sử dụng. Xem [kịch bản, kết quả đo và giới hạn](docs/son-w5-w6.md).

Kết quả T47 gồm thời điểm chạy, phiên bản Git và PostgreSQL, số mẫu, p95, thời gian lớn nhất của từng luồng, thời gian xuất CSV/XLSX, tổng phản hồi theo mã HTTP, số lỗi 4xx/5xx và số lỗi mạng. Mặc định bài đo đặt `DOTNET_PROCESSOR_COUNT=2` nếu chưa cấu hình. Tải gồm 20 phiên, 60 giây làm nóng và 300 giây đo. Số mẫu và p95 chỉ tính trong 300 giây đo. Bộ đếm HTTP tính từ lúc làm nóng đến hết bước xuất báo cáo, bỏ qua các bước khởi động và đăng nhập.

Khi ghép FR04, service của BM02 mở giao dịch `ReadCommitted`, khóa và đọc lại phiếu `PENDING`, kiểm tra người duyệt, rồi truyền đủ các dòng vào `StockService.ReserveAsync`. Lưu quyết định duyệt và commit trong cùng giao dịch. `LockItemsAsync` trả bản đọc mới dưới khóa SKU. Khi giữ chỗ hoặc bàn giao, dùng `ReserveAsync` hoặc `IssueReservedAsync` để cập nhật tồn trong giao dịch của phiếu.

Mọi thay đổi tồn đi qua `StockService.MoveAsync`. Hàm này cập nhật số dư, tăng `stock_version` và ghi `stock_movements` từ sự kiện `AuditEvent` của phiếu. BM05 khi duyệt gọi `MoveAsync(audit, StockMovementKind.Adjustment, …)` với số cộng thêm = tồn sau − tồn trước. Không cập nhật `items.on_hand` hoặc `items.reserved` bằng câu lệnh khác, vì sổ sẽ lệch.

Lệnh tạo BM02–BM05 cần `clientRequestId` (UUID mới cho mỗi lần lập). Lệnh xử lý phiếu cần header `If-Match` lấy từ `ETag` hoặc trường `version` của chi tiết phiếu.

`GET /requests`, `/issues`, `/receipts` và `/inventory` trả mảng đầy đủ khi không gửi tham số, trả `items`, `page`, `pageSize`, `total` khi gửi `page` hoặc `pageSize`. Giao diện nên dùng phân trang: với 10.000 phiếu, danh sách đầy đủ nặng 2–4 MB.

## Vận hành thật bằng Docker

Các lệnh chạy từ gốc dự án bằng Bash. Trong `.env` đặt `ASPNETCORE_ENVIRONMENT=Production`, `POSTGRES_PASSWORD`, `JWT_SIGNING_KEY_BASE64`, `APP_DB_USER=warehouse_app` và `APP_DB_PASSWORD`. Để trống `DEMO_PASSWORD`. Đặt máy chủ sau một reverse proxy có TLS và cấu hình `real_ip` trong `frontend/nginx.conf` theo địa chỉ proxy đó, nếu không mọi người dùng chung một giới hạn đăng nhập (30 lần mỗi phút cho một địa chỉ).

Trước khi mở ghi sau mỗi lần cài, nâng cấp hoặc phục hồi, chạy [kiểm tra M7](database/verify-release.sql) với tài khoản migration trên đúng CSDL đích. Dừng quy trình nếu lệnh trả lỗi hoặc số liệu khác biên bản. Đối chiếu riêng các phiếu lịch sử thiếu thông tin giao hàng.

### Cài mới

```bash
docker compose build
docker compose run --rm migrate

# Tài khoản CSDL của backend: đọc, ghi dữ liệu nhưng không sửa được nhật ký và sổ biến động.
read -rsp 'APP_DB_PASSWORD như trong .env: ' APP_DB_PASSWORD; echo; export APP_DB_PASSWORD
docker compose exec -T -e APP_DB_PASSWORD postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < database/app-role.sql

# Quản lý kho đầu tiên. Lệnh bị từ chối khi CSDL đã có tài khoản.
read -rp 'Tên đăng nhập: ' Bootstrap__Username
read -rp 'Họ tên: ' Bootstrap__FullName
read -rsp 'Mật khẩu: ' Bootstrap__Password; echo
export Bootstrap__Username Bootstrap__FullName Bootstrap__Password
docker compose run --rm -e Bootstrap__Username -e Bootstrap__FullName -e Bootstrap__Password backend --bootstrap-manager
unset Bootstrap__Password APP_DB_PASSWORD

docker compose exec -T postgres sh -c 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < database/verify-release.sql && docker compose up -d
```

### Nâng cấp

Bản D04 thêm migration `20261224160800_ConfirmStocktakeLocations` sau `AddStockMovements`. Dừng cả giao diện và API cũ, sao lưu rồi triển khai đồng bộ migration, backend và frontend. Sau nâng cấp, kiểm tra `pending_stocktakes_to_recount` trong kết quả M7. Quản lý trả bổ sung các biên bản cũ thiếu xác nhận để thủ kho mở vòng đếm mới. Xem [quy tắc kiểm kê và các mục cần xác nhận trước vận hành](docs/d04-d06.md).

Chạy các bước dưới đây trong Bash với `set -e` để dừng khi có lỗi. Dừng ghi trước khi sao lưu. Migration `AddStockMovements` chốt số mở sổ từ tồn hiện có, nên bản backend cũ không được chạy sau thời điểm đó.

```bash
docker compose stop frontend backend
umask 077; mkdir -p "$HOME/hcmue-backups"
backup="$HOME/hcmue-backups/warehouse-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker compose exec -T postgres sh -c 'pg_dump -Fc --no-owner -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$backup"
docker compose exec -T postgres pg_restore --list < "$backup" > "$backup.list"
sha256sum "$backup" > "$backup.sha256"

docker compose build
docker compose run --rm migrate
# Chạy lại lệnh database/app-role.sql ở trên để cấp quyền cho bảng mới.
docker compose exec -T postgres sh -c 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < database/verify-release.sql && docker compose up -d
```

Nếu migration báo số giữ chỗ không khớp BM02 đã duyệt, CSDL giữ nguyên ở bước trước đó. Đối chiếu các SKU được nêu tên rồi chạy lại, không tự sửa `items.reserved`.

### Khôi phục

Các lệnh sau dành cho bản sao có cùng phiên bản lược đồ. Với bản cũ, xem [quy trình quay lui](docs/son-w5-w6.md#quay-lui-và-phục-hồi). Luôn khôi phục vào CSDL có tên mới, không ghi đè CSDL đang dùng.

```bash
docker compose stop frontend backend
sha256sum -c "$backup.sha256"
docker compose exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" warehouse_restore'
docker compose exec -T postgres sh -c 'pg_restore --exit-on-error --single-transaction --no-owner --no-privileges -U "$POSTGRES_USER" -d warehouse_restore' < "$backup"
```

Trong `.env` đổi `POSTGRES_DB=warehouse_restore` và tạo `JWT_SIGNING_KEY_BASE64` mới để token cũ hết hiệu lực. Nạp cấu hình mới vào PostgreSQL trước khi cấp quyền, nếu không lệnh cấp quyền vẫn chạy trên CSDL cũ.

```bash
docker compose up -d --wait postgres
# Chạy lại lệnh database/app-role.sql ở phần Cài mới.
docker compose exec -T postgres sh -c 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < database/verify-release.sql && docker compose up -d
```

Sau khi khởi động, thử đăng nhập, kiểm tra tồn và đối chiếu báo cáo theo [hướng dẫn bàn giao W5-S và W6-S](docs/son-w5-w6.md) trước khi mở lại cho người dùng.

## Nhóm tác giả: WinNux

Đổng Quốc Thái

Trần Nguyễn Xuân Sơn

Nguyễn Hoàng Long

Đặng Nhật Tinh
