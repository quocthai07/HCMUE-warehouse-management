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
dotnet ef database update --configuration Release --no-build
dotnet run -c Release --no-build -- --seed clean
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

### Dữ liệu bàn giao cho Tinh

Trong shell đã cấu hình ở trên, dừng API rồi chọn CSDL riêng cho fixture.

```bash
export PGDATABASE=hcmue_issue_fixture
createdb "$PGDATABASE"
export ConnectionStrings__DefaultConnection="Host=$PGHOST;Port=$PGPORT;Username=$PGUSER;Database=$PGDATABASE"
dotnet ef database update --configuration Release --no-build
dotnet run -c Release --no-build -- --seed issue-fixture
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

Khi ghép FR04, service của BM02 mở giao dịch `ReadCommitted`, khóa và đọc lại phiếu `PENDING`, kiểm tra người duyệt, rồi truyền đủ các dòng vào `StockService.ReserveAsync`. Lưu quyết định duyệt và commit trong cùng giao dịch. `LockItemsAsync` trả bản đọc mới dưới khóa SKU. Khi giữ chỗ hoặc bàn giao, dùng `ReserveAsync` hoặc `IssueReservedAsync` để cập nhật tồn trong giao dịch của phiếu.

Mọi thay đổi tồn đi qua `StockService.MoveAsync`. Hàm này cập nhật số dư, tăng `stock_version` và ghi `stock_movements` từ sự kiện `AuditEvent` của phiếu. BM05 khi duyệt gọi `MoveAsync(audit, StockMovementKind.Adjustment, …)` với số cộng thêm = tồn sau − tồn trước. Không cập nhật `items.on_hand` hoặc `items.reserved` bằng câu lệnh khác, vì sổ sẽ lệch.

Lệnh tạo BM02–BM05 cần `clientRequestId` (UUID mới cho mỗi lần lập). Lệnh xử lý phiếu cần header `If-Match` lấy từ `ETag` hoặc trường `version` của chi tiết phiếu.

`GET /requests`, `/issues`, `/receipts` và `/inventory` trả mảng đầy đủ khi không gửi tham số, trả `items`, `page`, `pageSize`, `total` khi gửi `page` hoặc `pageSize`. Giao diện nên dùng phân trang: với 10.000 phiếu, danh sách đầy đủ nặng 2–4 MB.

## Vận hành thật bằng Docker

Các lệnh chạy từ gốc dự án bằng Bash. Trong `.env` đặt `ASPNETCORE_ENVIRONMENT=Production`, `POSTGRES_PASSWORD`, `JWT_SIGNING_KEY_BASE64`, `APP_DB_USER=warehouse_app` và `APP_DB_PASSWORD`. Để trống `DEMO_PASSWORD`. Đặt máy chủ sau một reverse proxy có TLS và cấu hình `real_ip` trong `frontend/nginx.conf` theo địa chỉ proxy đó, nếu không mọi người dùng chung một giới hạn đăng nhập (30 lần mỗi phút cho một địa chỉ).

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

docker compose up -d
```

### Nâng cấp

Dừng ghi trước khi sao lưu. Migration `AddStockMovements` chốt số mở sổ từ tồn hiện có, nên bản backend cũ không được chạy sau thời điểm đó.

```bash
docker compose stop frontend backend
umask 077; mkdir -p "$HOME/hcmue-backups"
backup="$HOME/hcmue-backups/warehouse-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker compose exec -T postgres sh -c 'pg_dump -Fc --no-owner -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$backup"
sha256sum "$backup" > "$backup.sha256"

docker compose build
docker compose run --rm migrate
# Chạy lại lệnh database/app-role.sql ở trên để cấp quyền cho bảng mới.
docker compose up -d
```

Nếu migration báo số giữ chỗ không khớp BM02 đã duyệt, CSDL giữ nguyên ở bước trước đó. Đối chiếu các SKU được nêu tên rồi chạy lại, không tự sửa `items.reserved`.

### Khôi phục

Luôn khôi phục vào CSDL có tên mới, không ghi đè CSDL đang dùng.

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
docker compose up -d
```

Sổ khớp khi câu sau không trả dòng nào:

```bash
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT i.sku, i.on_hand, i.reserved, sum(m.quantity_delta) AS so_ton, sum(m.reserved_delta) AS so_giu
FROM items i LEFT JOIN stock_movements m USING (sku) GROUP BY i.sku
HAVING i.on_hand <> coalesce(sum(m.quantity_delta), 0) OR i.reserved <> coalesce(sum(m.reserved_delta), 0);
SQL
```

### Kết quả chạy phần việc của Sơn

Bản backend đã kiểm tra tại commit `ae8b1ff` trên nhánh `feature/auth-inventory`, với .NET SDK 10.0.116 và PostgreSQL 18.7. Các ID dưới đây thuộc CSDL thử tạm của mỗi ca.

| Buổi | Kết quả |
| --- | --- |
| B1-1 | Migration tạo đủ chín bảng nghiệp vụ. Ba tài khoản gọi được `/auth/me`. Tài khoản khóa nhận 401. Seed `clean` có 10 ly, 5 sổ và giữ 0. |
| B2-1 | Trong ca hai giao dịch duyệt qua `StockService`, A giữ 7 ly. B vẫn `PENDING`, lưu khả dụng lúc lập là 10, khi duyệt chỉ còn 3 và giữ 0 sổ. |
| B3-1 | Hai lần gán hồ sơ cạnh tranh chỉ thành công một lần. Đăng xuất thu hồi cả hai token của tài khoản. Với fixture `DX-0001` / `PX-0001`, giao 7 ly và gửi lại vẫn còn 3. Phiếu riêng 1 ly + 1 sổ rollback toàn bộ khi dòng thứ hai lỗi. |
| B4-1 | Build backend Release và frontend thành công. Đã chạy migration lên, xuống rồi lên trên CSDL rỗng, khôi phục bản sao đầu kỳ sang CSDL khác và đăng nhập, đọc tồn sau phục hồi. |

Nghiệm thu xuyên giao diện còn chờ API tạo, duyệt, từ chối BM02 của Thái và phần ghép giao diện của Long. Các ô WBS dành cho lần chạy xác nhận của thành viên khác.

## Nhóm tác giả: WinNux

Đổng Quốc Thái

Trần Nguyễn Xuân Sơn

Nguyễn Hoàng Long

Đặng Nhật Tinh
