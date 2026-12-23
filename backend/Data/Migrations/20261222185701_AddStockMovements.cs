using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace WarehouseManagement.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddStockMovements : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "stock_movements",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    audit_event_id = table.Column<long>(type: "bigint", nullable: false),
                    source_type = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    source_id = table.Column<long>(type: "bigint", nullable: false),
                    sku = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    kind = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    quantity_delta = table.Column<int>(type: "integer", nullable: false),
                    reserved_delta = table.Column<int>(type: "integer", nullable: false),
                    posted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    actor_id = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_stock_movements", x => x.id);
                    table.CheckConstraint("ck_stock_movements_kind", "CASE kind WHEN 'OPENING' THEN quantity_delta >= reserved_delta AND reserved_delta >= 0 WHEN 'RESERVE' THEN quantity_delta = 0 AND reserved_delta > 0 WHEN 'RELEASE' THEN quantity_delta = 0 AND reserved_delta < 0 WHEN 'ISSUE' THEN quantity_delta < 0 AND reserved_delta = quantity_delta WHEN 'RECEIPT' THEN quantity_delta > 0 AND reserved_delta = 0 WHEN 'ADJUSTMENT' THEN quantity_delta <> 0 AND reserved_delta = 0 ELSE false END");
                    table.ForeignKey(
                        name: "FK_stock_movements_audit_events_audit_event_id",
                        column: x => x.audit_event_id,
                        principalTable: "audit_events",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_movements_items_sku",
                        column: x => x.sku,
                        principalTable: "items",
                        principalColumn: "sku",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_movements_users_actor_id",
                        column: x => x.actor_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_stock_movements_actor_id",
                table: "stock_movements",
                column: "actor_id");

            migrationBuilder.CreateIndex(
                name: "IX_stock_movements_audit_event_id",
                table: "stock_movements",
                column: "audit_event_id");

            migrationBuilder.CreateIndex(
                name: "IX_stock_movements_sku_posted_at",
                table: "stock_movements",
                columns: new[] { "sku", "posted_at" });

            migrationBuilder.CreateIndex(
                name: "IX_stock_movements_source_type_source_id_sku_kind",
                table: "stock_movements",
                columns: new[] { "source_type", "source_id", "sku", "kind" },
                unique: true);

            // An empty database opens its books in the seeder or the bootstrap command instead.
            migrationBuilder.Sql("""
                DO $$
                DECLARE
                    wrong text;
                    manager bigint;
                    opening bigint;
                BEGIN
                    IF NOT EXISTS (SELECT FROM users) AND NOT EXISTS (SELECT FROM items) THEN RETURN; END IF;

                    SELECT string_agg(i.sku, ', ' ORDER BY i.sku) INTO wrong FROM items i LEFT JOIN (
                        SELECT l.sku, sum(l.quantity) AS expected FROM stock_request_lines l
                        JOIN stock_requests r ON r.id = l.request_id WHERE r.status = 'APPROVED' GROUP BY l.sku) held USING (sku)
                    WHERE i.reserved <> coalesce(held.expected, 0);
                    IF wrong IS NOT NULL THEN
                        RAISE EXCEPTION 'Chưa mở sổ được: số giữ chỗ không khớp tổng BM02 đã duyệt ở SKU %.', wrong;
                    END IF;

                    SELECT min(id) INTO manager FROM users JOIN warehouse_managers USING (id) WHERE is_active;
                    IF manager IS NULL THEN
                        RAISE EXCEPTION 'Chưa mở sổ được: cần một quản lý kho đang hoạt động để đứng tên mốc mở sổ.';
                    END IF;

                    INSERT INTO audit_events (entity_type, entity_key, action, actor_id, occurred_at, reason)
                        VALUES ('OPENING', '1', 'OPENING', manager, now(), 'Số mở sổ khi nâng cấp') RETURNING id INTO opening;
                    INSERT INTO stock_movements (audit_event_id, source_type, source_id, sku, kind, quantity_delta, reserved_delta, posted_at, actor_id)
                        SELECT opening, 'OPENING', 1, sku, 'OPENING', on_hand, reserved, now(), manager FROM items WHERE on_hand > 0 ORDER BY sku;
                END;
                $$;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "stock_movements");
            migrationBuilder.Sql("DELETE FROM audit_events WHERE entity_type = 'OPENING';");
        }
    }
}
