-- Tài khoản PostgreSQL cho backend khi vận hành thật, tách khỏi tài khoản chạy migration.
-- Chạy bằng tài khoản migration, chạy lại sau mỗi lần nâng cấp. Mật khẩu đọc từ biến môi trường APP_DB_PASSWORD.
\set ON_ERROR_STOP on
\getenv app_password APP_DB_PASSWORD
SELECT 'CREATE ROLE warehouse_app LOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'warehouse_app') \gexec
BEGIN;
ALTER ROLE warehouse_app PASSWORD :'app_password';
GRANT USAGE ON SCHEMA public TO warehouse_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO warehouse_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO warehouse_app;
-- Nhật ký và sổ biến động chỉ được ghi thêm.
REVOKE UPDATE, DELETE ON audit_events, stock_movements FROM warehouse_app;
REVOKE ALL ON "__EFMigrationsHistory" FROM warehouse_app;
COMMIT;
