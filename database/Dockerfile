# syntax=docker/dockerfile:1

FROM postgres:18-alpine

ENV LANG=C.UTF-8

# -h 127.0.0.1 để chỉ báo healthy khi đã xong khởi tạo (lúc init, PostgreSQL chỉ nghe qua unix socket).
HEALTHCHECK --interval=5s --timeout=3s --start-period=20s --retries=12 \
  CMD pg_isready -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" || exit 1
