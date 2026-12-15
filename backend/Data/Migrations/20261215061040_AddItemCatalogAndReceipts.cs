using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace WarehouseManagement.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddItemCatalogAndReceipts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "is_active",
                table: "items",
                type: "boolean",
                nullable: false,
                // Mặt hàng đang có vẫn được áp dụng sau khi nâng cấp.
                defaultValue: true);

            migrationBuilder.CreateTable(
                name: "stock_receipts",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    supplier_name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    delivery_note = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    isolation_area = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                    notes = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    status = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false, defaultValue: "PENDING"),
                    created_by_id = table.Column<long>(type: "bigint", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    reviewed_by_id = table.Column<long>(type: "bigint", nullable: true),
                    reviewed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    rejection_reason = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_stock_receipts", x => x.id);
                    table.CheckConstraint("ck_stock_receipts_rejection_reason", "status <> 'REJECTED' OR coalesce(rejection_reason, '') ~ '[^[:space:]]'");
                    table.CheckConstraint("ck_stock_receipts_reviewer", "reviewed_by_id <> created_by_id");
                    table.CheckConstraint("ck_stock_receipts_status", "status IN ('PENDING', 'APPROVED', 'REJECTED')");
                    table.ForeignKey(
                        name: "FK_stock_receipts_users_created_by_id",
                        column: x => x.created_by_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_receipts_users_reviewed_by_id",
                        column: x => x.reviewed_by_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "stock_receipt_lines",
                columns: table => new
                {
                    receipt_id = table.Column<long>(type: "bigint", nullable: false),
                    sku = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    document_quantity = table.Column<int>(type: "integer", nullable: false),
                    received_quantity = table.Column<int>(type: "integer", nullable: false),
                    accepted_quantity = table.Column<int>(type: "integer", nullable: false),
                    damaged_quantity = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_stock_receipt_lines", x => new { x.receipt_id, x.sku });
                    table.CheckConstraint("ck_stock_receipt_lines_quantity", "document_quantity > 0 AND accepted_quantity >= 0 AND damaged_quantity >= 0 AND received_quantity = accepted_quantity + damaged_quantity AND received_quantity <= document_quantity");
                    table.ForeignKey(
                        name: "FK_stock_receipt_lines_items_sku",
                        column: x => x.sku,
                        principalTable: "items",
                        principalColumn: "sku",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_receipt_lines_stock_receipts_receipt_id",
                        column: x => x.receipt_id,
                        principalTable: "stock_receipts",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_stock_receipt_lines_sku",
                table: "stock_receipt_lines",
                column: "sku");

            migrationBuilder.CreateIndex(
                name: "IX_stock_receipts_created_by_id",
                table: "stock_receipts",
                column: "created_by_id");

            migrationBuilder.CreateIndex(
                name: "IX_stock_receipts_reviewed_by_id",
                table: "stock_receipts",
                column: "reviewed_by_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "stock_receipt_lines");

            migrationBuilder.DropTable(
                name: "stock_receipts");

            migrationBuilder.DropColumn(
                name: "is_active",
                table: "items");
        }
    }
}
