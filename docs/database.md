# Cơ sở dữ liệu kho quà HCMUE

[← README](../README.md) · [Mở rộng ERD](images/erd.svg) · [Lược đồ EF Core](../backend/Data/Migrations/WarehouseDbContextModelSnapshot.cs)

![Quan hệ giữa 17 bảng nghiệp vụ](images/erd.svg)

## Cách đọc sơ đồ

- Mỗi dòng hàng có khóa chính ghép từ ID phiếu và SKU. Cả hai cột cũng là khóa ngoại. Một SKU chỉ xuất hiện một lần trên mỗi phiếu.
- Chỉ mục duy nhất trên `stock_issues.request_id` giới hạn mỗi đề nghị ở tối đa một phiếu xuất.
- Phiếu nhập cũ có thể thiếu `supplier_id`. Phiếu nhập mới phải chọn nhà cung cấp.
- BM06 tổng hợp dữ liệu từ `stock_movements`. Cặp `source_type` và `source_id` xác định nguồn nghiệp vụ. Khóa ngoại `audit_event_id` liên kết biến động với sự kiện ghi sổ.

## Tra cứu 30 khóa ngoại

Các bảng dưới đây lấy từ PostgreSQL sau khi áp dụng migration. Cột cho phép NULL có thể chưa có giá trị, chẳng hạn người duyệt của phiếu đang chờ. Sơ đồ bỏ qua bảng lịch sử migration của EF Core.

### Tài khoản và phân quyền

| Bảng | Khóa chính | Khóa ngoại → Bảng.cột |
| --- | --- | --- |
| `users` | `id` | — |
| `warehouse_clerks` | `id` | `id` → `users.id` |
| `warehouse_managers` | `id` | `id` → `users.id` |

### Danh mục và tồn kho

| Bảng | Khóa chính | Khóa ngoại → Bảng.cột |
| --- | --- | --- |
| `categories` | `id` | — |
| `items` | `sku` | `category_id` → `categories.id` |
| `suppliers` | `id` | — |

### Cấp phát · BM02 và BM03

| Bảng | Khóa chính | Khóa ngoại → Bảng.cột |
| --- | --- | --- |
| `stock_requests` | `id` | `requester_id` → `users.id`<br>`created_by_id` → `users.id`<br>`reviewed_by_id` → `users.id` (cho phép NULL) |
| `stock_request_lines` | `request_id` + `sku` | `request_id` → `stock_requests.id`<br>`sku` → `items.sku` |
| `stock_issues` | `id` | `request_id` → `stock_requests.id`<br>`created_by_id` → `users.id`<br>`approved_by_id` → `users.id` (cho phép NULL)<br>`handed_over_by_id` → `users.id` (cho phép NULL) |
| `stock_issue_lines` | `issue_id` + `sku` | `issue_id` → `stock_issues.id`<br>`sku` → `items.sku` |

### Nhập hàng · BM04

| Bảng | Khóa chính | Khóa ngoại → Bảng.cột |
| --- | --- | --- |
| `stock_receipts` | `id` | `created_by_id` → `users.id`<br>`reviewed_by_id` → `users.id` (cho phép NULL)<br>`supplier_id` → `suppliers.id` (cho phép NULL) |
| `stock_receipt_lines` | `receipt_id` + `sku` | `receipt_id` → `stock_receipts.id`<br>`sku` → `items.sku` |
| `stock_receipt_reconciliations` | `id` | `receipt_id` → `stock_receipts.id`<br>`recorded_by_id` → `users.id` |

### Kiểm kê · BM05

| Bảng | Khóa chính | Khóa ngoại → Bảng.cột |
| --- | --- | --- |
| `stocktakes` | `id` | `created_by_id` → `users.id`<br>`reviewed_by_id` → `users.id` (cho phép NULL)<br>`applied_by_id` → `users.id` (cho phép NULL) |
| `stocktake_lines` | `stocktake_id` + `sku` | `stocktake_id` → `stocktakes.id`<br>`sku` → `items.sku` |

### Nhật ký và sổ kho

| Bảng | Khóa chính | Khóa ngoại → Bảng.cột |
| --- | --- | --- |
| `audit_events` | `id` | `actor_id` → `users.id` |
| `stock_movements` | `id` | `audit_event_id` → `audit_events.id`<br>`sku` → `items.sku`<br>`actor_id` → `users.id` |
