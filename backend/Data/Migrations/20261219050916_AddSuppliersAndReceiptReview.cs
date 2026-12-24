using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace WarehouseManagement.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddSuppliersAndReceiptReview : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_receipts_rejection_reason",
                table: "stock_receipts");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_receipts_status",
                table: "stock_receipts");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_receipt_lines_quantity",
                table: "stock_receipt_lines");

            migrationBuilder.AddColumn<string>(
                name: "delivered_by",
                table: "stock_receipts",
                type: "character varying(120)",
                maxLength: 120,
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "delivered_on",
                table: "stock_receipts",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "discrepancy_reason",
                table: "stock_receipts",
                type: "character varying(250)",
                maxLength: 250,
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "supplier_id",
                table: "stock_receipts",
                type: "bigint",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "stock_receipt_reconciliations",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    receipt_id = table.Column<long>(type: "bigint", nullable: false),
                    contact_name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    occurred_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    outcome = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    action_taken = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    recorded_by_id = table.Column<long>(type: "bigint", nullable: false),
                    recorded_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_stock_receipt_reconciliations", x => x.id);
                    table.ForeignKey(
                        name: "FK_stock_receipt_reconciliations_stock_receipts_receipt_id",
                        column: x => x.receipt_id,
                        principalTable: "stock_receipts",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_receipt_reconciliations_users_recorded_by_id",
                        column: x => x.recorded_by_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "suppliers",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    contact_name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    phone = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: true),
                    address = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: true),
                    is_active = table.Column<bool>(type: "boolean", nullable: false, defaultValue: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_suppliers", x => x.id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_stock_receipts_supplier_id",
                table: "stock_receipts",
                column: "supplier_id");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_receipts_rejection_reason",
                table: "stock_receipts",
                sql: "status NOT IN ('REJECTED', 'NEEDS_INFO') OR coalesce(rejection_reason, '') ~ '[^[:space:]]'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_receipts_status",
                table: "stock_receipts",
                sql: "status IN ('PENDING', 'NEEDS_INFO', 'APPROVED', 'REJECTED')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_receipt_lines_quantity",
                table: "stock_receipt_lines",
                sql: "document_quantity > 0 AND accepted_quantity >= 0 AND damaged_quantity >= 0 AND received_quantity = accepted_quantity + damaged_quantity");

            migrationBuilder.CreateIndex(
                name: "IX_stock_receipt_reconciliations_receipt_id_recorded_at",
                table: "stock_receipt_reconciliations",
                columns: new[] { "receipt_id", "recorded_at" });

            migrationBuilder.CreateIndex(
                name: "IX_stock_receipt_reconciliations_recorded_by_id",
                table: "stock_receipt_reconciliations",
                column: "recorded_by_id");

            migrationBuilder.AddForeignKey(
                name: "FK_stock_receipts_suppliers_supplier_id",
                table: "stock_receipts",
                column: "supplier_id",
                principalTable: "suppliers",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_stock_receipts_suppliers_supplier_id",
                table: "stock_receipts");

            migrationBuilder.DropTable(
                name: "stock_receipt_reconciliations");

            migrationBuilder.DropTable(
                name: "suppliers");

            migrationBuilder.DropIndex(
                name: "IX_stock_receipts_supplier_id",
                table: "stock_receipts");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_receipts_rejection_reason",
                table: "stock_receipts");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_receipts_status",
                table: "stock_receipts");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_receipt_lines_quantity",
                table: "stock_receipt_lines");

            migrationBuilder.DropColumn(
                name: "delivered_by",
                table: "stock_receipts");

            migrationBuilder.DropColumn(
                name: "delivered_on",
                table: "stock_receipts");

            migrationBuilder.DropColumn(
                name: "discrepancy_reason",
                table: "stock_receipts");

            migrationBuilder.DropColumn(
                name: "supplier_id",
                table: "stock_receipts");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_receipts_rejection_reason",
                table: "stock_receipts",
                sql: "status <> 'REJECTED' OR coalesce(rejection_reason, '') ~ '[^[:space:]]'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_receipts_status",
                table: "stock_receipts",
                sql: "status IN ('PENDING', 'APPROVED', 'REJECTED')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_receipt_lines_quantity",
                table: "stock_receipt_lines",
                sql: "document_quantity > 0 AND accepted_quantity >= 0 AND damaged_quantity >= 0 AND received_quantity = accepted_quantity + damaged_quantity AND received_quantity <= document_quantity");
        }
    }
}
