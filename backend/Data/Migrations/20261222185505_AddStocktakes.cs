using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace WarehouseManagement.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddStocktakes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "stocktakes",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    area = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    counted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    participants = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: false),
                    round_number = table.Column<int>(type: "integer", nullable: false, defaultValue: 1),
                    proposed_action = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: true),
                    status = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false, defaultValue: "COUNTING"),
                    created_by_id = table.Column<long>(type: "bigint", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    reviewed_by_id = table.Column<long>(type: "bigint", nullable: true),
                    reviewed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    rejection_reason = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: true),
                    applied_by_id = table.Column<long>(type: "bigint", nullable: true),
                    applied_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    version = table.Column<long>(type: "bigint", nullable: false, defaultValue: 1L),
                    client_request_id = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_stocktakes", x => x.id);
                    table.CheckConstraint("ck_stocktakes_rejection_reason", "status NOT IN ('REJECTED', 'NEEDS_INFO') OR coalesce(rejection_reason, '') ~ '[^[:space:]]'");
                    table.CheckConstraint("ck_stocktakes_reviewer", "reviewed_by_id <> created_by_id");
                    table.CheckConstraint("ck_stocktakes_round_number", "round_number > 0");
                    table.CheckConstraint("ck_stocktakes_status", "status IN ('COUNTING', 'PENDING', 'NEEDS_INFO', 'APPROVED', 'REJECTED', 'CLOSED')");
                    table.ForeignKey(
                        name: "FK_stocktakes_users_applied_by_id",
                        column: x => x.applied_by_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stocktakes_users_created_by_id",
                        column: x => x.created_by_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stocktakes_users_reviewed_by_id",
                        column: x => x.reviewed_by_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "stocktake_lines",
                columns: table => new
                {
                    stocktake_id = table.Column<long>(type: "bigint", nullable: false),
                    sku = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    item_name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    unit = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    book_quantity = table.Column<int>(type: "integer", nullable: false),
                    stock_version = table.Column<long>(type: "bigint", nullable: false),
                    counted_quantity = table.Column<int>(type: "integer", nullable: true),
                    difference = table.Column<int>(type: "integer", nullable: true, computedColumnSql: "counted_quantity - book_quantity", stored: true),
                    proposed_quantity = table.Column<int>(type: "integer", nullable: true),
                    reason = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_stocktake_lines", x => new { x.stocktake_id, x.sku });
                    table.CheckConstraint("ck_stocktake_lines_quantity", "book_quantity >= 0 AND coalesce(counted_quantity, 0) >= 0 AND coalesce(proposed_quantity, 0) >= 0");
                    table.ForeignKey(
                        name: "FK_stocktake_lines_items_sku",
                        column: x => x.sku,
                        principalTable: "items",
                        principalColumn: "sku",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stocktake_lines_stocktakes_stocktake_id",
                        column: x => x.stocktake_id,
                        principalTable: "stocktakes",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_stocktake_lines_sku",
                table: "stocktake_lines",
                column: "sku");

            migrationBuilder.CreateIndex(
                name: "IX_stocktakes_applied_by_id",
                table: "stocktakes",
                column: "applied_by_id");

            migrationBuilder.CreateIndex(
                name: "IX_stocktakes_created_by_id_client_request_id",
                table: "stocktakes",
                columns: new[] { "created_by_id", "client_request_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_stocktakes_reviewed_by_id",
                table: "stocktakes",
                column: "reviewed_by_id");

            migrationBuilder.CreateIndex(
                name: "IX_stocktakes_status_created_at",
                table: "stocktakes",
                columns: new[] { "status", "created_at" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "stocktake_lines");

            migrationBuilder.DropTable(
                name: "stocktakes");
        }
    }
}
