# Vận hành bằng Docker

[← Trang dự án](../README.md)

Các lệnh chạy từ gốc dự án bằng Bash. Trong `.env` đặt `ASPNETCORE_ENVIRONMENT=Production`, `POSTGRES_PASSWORD`, `JWT_SIGNING_KEY_BASE64`, `APP_DB_USER=warehouse_app` và `APP_DB_PASSWORD`. Để trống `DEMO_PASSWORD`. Đặt máy chủ sau một reverse proxy có TLS và cấu hình `real_ip` trong `frontend/nginx.conf` theo địa chỉ proxy đó, nếu không mọi người dùng chung một giới hạn đăng nhập (30 lần mỗi phút cho một địa chỉ).

Trước khi mở ghi sau mỗi lần cài, nâng cấp hoặc phục hồi, chạy [kiểm tra M7](../database/verify-release.sql) với tài khoản migration trên đúng CSDL đích. Dừng quy trình nếu lệnh trả lỗi hoặc số liệu khác biên bản. Đối chiếu riêng các phiếu lịch sử thiếu thông tin giao hàng.

## Cài mới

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

## Nâng cấp

Bản D04 thêm migration `20261224160800_ConfirmStocktakeLocations` sau `AddStockMovements`. Dừng cả giao diện và API cũ, sao lưu rồi triển khai đồng bộ migration, backend và frontend. Sau nâng cấp, kiểm tra `pending_stocktakes_to_recount` trong kết quả M7. Quản lý trả bổ sung các biên bản cũ thiếu xác nhận để thủ kho mở vòng đếm mới. Xem [quy tắc kiểm kê và các mục cần xác nhận trước vận hành](d04-d06.md).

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

## Khôi phục

Các lệnh sau dành cho bản sao có cùng phiên bản lược đồ. Với bản cũ, xem [quy trình quay lui](son-w5-w6.md#quay-lui-và-phục-hồi). Luôn khôi phục vào CSDL có tên mới, không ghi đè CSDL đang dùng.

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

Sau khi khởi động, thử đăng nhập, kiểm tra tồn và đối chiếu báo cáo theo [hướng dẫn bàn giao W5-S và W6-S](son-w5-w6.md) trước khi mở lại cho người dùng.
