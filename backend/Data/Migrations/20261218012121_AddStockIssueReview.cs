using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace WarehouseManagement.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddStockIssueReview : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_issues_status",
                table: "stock_issues");

            migrationBuilder.AddColumn<string>(
                name: "rejection_reason",
                table: "stock_issues",
                type: "character varying(250)",
                maxLength: 250,
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_issues_rejection_reason",
                table: "stock_issues",
                sql: "status NOT IN ('REJECTED', 'NEEDS_INFO') OR coalesce(rejection_reason, '') ~ '[^[:space:]]'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_issues_status",
                table: "stock_issues",
                sql: "status IN ('PENDING', 'NEEDS_INFO', 'REJECTED', 'READY', 'COMPLETED')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_issues_rejection_reason",
                table: "stock_issues");

            migrationBuilder.DropCheckConstraint(
                name: "ck_stock_issues_status",
                table: "stock_issues");

            migrationBuilder.DropColumn(
                name: "rejection_reason",
                table: "stock_issues");

            migrationBuilder.AddCheckConstraint(
                name: "ck_stock_issues_status",
                table: "stock_issues",
                sql: "status IN ('PENDING', 'READY', 'COMPLETED')");
        }
    }
}
