using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace WarehouseManagement.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddDocumentVersions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_stock_requests_created_by_id",
                table: "stock_requests");

            migrationBuilder.DropIndex(
                name: "IX_stock_requests_requester_id",
                table: "stock_requests");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_requests_rejection_reason",
                table: "stock_requests");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_requests_status",
                table: "stock_requests");

            migrationBuilder.DropIndex(
                name: "IX_stock_receipts_created_by_id",
                table: "stock_receipts");

            migrationBuilder.DropIndex(
                name: "IX_stock_issues_created_by_id",
                table: "stock_issues");

            migrationBuilder.AddColumn<Guid>(
                name: "client_request_id",
                table: "stock_requests",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "version",
                table: "stock_requests",
                type: "bigint",
                nullable: false,
                defaultValue: 1L);

            migrationBuilder.AddColumn<string>(
                name: "item_name",
                table: "stock_request_lines",
                type: "character varying(120)",
                maxLength: 120,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "unit",
                table: "stock_request_lines",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            // Old lines have no recorded name, so they take the current one from the catalog.
            migrationBuilder.Sql("UPDATE stock_request_lines AS l SET item_name = i.name, unit = i.unit FROM items AS i WHERE i.sku = l.sku;");

            migrationBuilder.AlterColumn<string>(
                name: "item_name",
                table: "stock_request_lines",
                type: "character varying(120)",
                maxLength: 120,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(120)",
                oldMaxLength: 120,
                oldNullable: true);

            migrationBuilder.AlterColumn<string>(
                name: "unit",
                table: "stock_request_lines",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(20)",
                oldMaxLength: 20,
                oldNullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "client_request_id",
                table: "stock_receipts",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "version",
                table: "stock_receipts",
                type: "bigint",
                nullable: false,
                defaultValue: 1L);

            migrationBuilder.AddColumn<Guid>(
                name: "client_request_id",
                table: "stock_issues",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "version",
                table: "stock_issues",
                type: "bigint",
                nullable: false,
                defaultValue: 1L);

            migrationBuilder.AddColumn<long>(
                name: "stock_version",
                table: "items",
                type: "bigint",
                nullable: false,
                defaultValue: 0L);

            migrationBuilder.CreateIndex(
                name: "IX_stock_requests_created_by_id_client_request_id",
                table: "stock_requests",
                columns: new[] { "created_by_id", "client_request_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_stock_requests_requester_id_created_at",
                table: "stock_requests",
                columns: new[] { "requester_id", "created_at" });

            migrationBuilder.CreateIndex(
                name: "IX_stock_requests_status_created_at",
                table: "stock_requests",
                columns: new[] { "status", "created_at" });

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_requests_rejection_reason",
                table: "stock_requests",
                sql: "status NOT IN ('REJECTED', 'NEEDS_INFO') OR coalesce(rejection_reason, '') ~ '[^[:space:]]'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_requests_status",
                table: "stock_requests",
                sql: "status IN ('PENDING', 'NEEDS_INFO', 'APPROVED', 'REJECTED', 'COMPLETED')");

            migrationBuilder.CreateIndex(
                name: "IX_stock_receipts_created_by_id_client_request_id",
                table: "stock_receipts",
                columns: new[] { "created_by_id", "client_request_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_stock_receipts_status_created_at",
                table: "stock_receipts",
                columns: new[] { "status", "created_at" });

            migrationBuilder.CreateIndex(
                name: "IX_stock_issues_created_by_id_client_request_id",
                table: "stock_issues",
                columns: new[] { "created_by_id", "client_request_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_stock_issues_status_created_at",
                table: "stock_issues",
                columns: new[] { "status", "created_at" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_stock_requests_created_by_id_client_request_id",
                table: "stock_requests");

            migrationBuilder.DropIndex(
                name: "IX_stock_requests_requester_id_created_at",
                table: "stock_requests");

            migrationBuilder.DropIndex(
                name: "IX_stock_requests_status_created_at",
                table: "stock_requests");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_requests_rejection_reason",
                table: "stock_requests");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_requests_status",
                table: "stock_requests");

            migrationBuilder.DropIndex(
                name: "IX_stock_receipts_created_by_id_client_request_id",
                table: "stock_receipts");

            migrationBuilder.DropIndex(
                name: "IX_stock_receipts_status_created_at",
                table: "stock_receipts");

            migrationBuilder.DropIndex(
                name: "IX_stock_issues_created_by_id_client_request_id",
                table: "stock_issues");

            migrationBuilder.DropIndex(
                name: "IX_stock_issues_status_created_at",
                table: "stock_issues");

            migrationBuilder.DropColumn(
                name: "client_request_id",
                table: "stock_requests");

            migrationBuilder.DropColumn(
                name: "version",
                table: "stock_requests");

            migrationBuilder.DropColumn(
                name: "item_name",
                table: "stock_request_lines");

            migrationBuilder.DropColumn(
                name: "unit",
                table: "stock_request_lines");

            migrationBuilder.DropColumn(
                name: "client_request_id",
                table: "stock_receipts");

            migrationBuilder.DropColumn(
                name: "version",
                table: "stock_receipts");

            migrationBuilder.DropColumn(
                name: "client_request_id",
                table: "stock_issues");

            migrationBuilder.DropColumn(
                name: "version",
                table: "stock_issues");

            migrationBuilder.DropColumn(
                name: "stock_version",
                table: "items");

            migrationBuilder.CreateIndex(
                name: "IX_stock_requests_created_by_id",
                table: "stock_requests",
                column: "created_by_id");

            migrationBuilder.CreateIndex(
                name: "IX_stock_requests_requester_id",
                table: "stock_requests",
                column: "requester_id");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_requests_rejection_reason",
                table: "stock_requests",
                sql: "status <> 'REJECTED' OR coalesce(rejection_reason, '') ~ '[^[:space:]]'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_requests_status",
                table: "stock_requests",
                sql: "status IN ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED')");

            migrationBuilder.CreateIndex(
                name: "IX_stock_receipts_created_by_id",
                table: "stock_receipts",
                column: "created_by_id");

            migrationBuilder.CreateIndex(
                name: "IX_stock_issues_created_by_id",
                table: "stock_issues",
                column: "created_by_id");
        }
    }
}
