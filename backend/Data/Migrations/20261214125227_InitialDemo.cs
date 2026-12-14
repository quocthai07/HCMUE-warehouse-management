using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace WarehouseManagement.Data.Migrations
{
    /// <inheritdoc />
    public partial class InitialDemo : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "categories",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    description = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_categories", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "users",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    username = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    password_hash = table.Column<string>(type: "text", nullable: false),
                    full_name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    department = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    phone = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: true),
                    is_active = table.Column<bool>(type: "boolean", nullable: false, defaultValue: true),
                    auth_version = table.Column<int>(type: "integer", nullable: false, defaultValue: 0)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_users", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "items",
                columns: table => new
                {
                    sku = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    category_id = table.Column<long>(type: "bigint", nullable: false),
                    name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    unit = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    specification = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: true),
                    on_hand = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    reserved = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    damaged = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    minimum_stock = table.Column<int>(type: "integer", nullable: false, defaultValue: 0)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_items", x => x.sku);
                    table.CheckConstraint("ck_items_damaged", "damaged >= 0");
                    table.CheckConstraint("ck_items_minimum_stock", "minimum_stock >= 0");
                    table.CheckConstraint("ck_items_on_hand", "on_hand >= 0");
                    table.CheckConstraint("ck_items_reserved", "reserved >= 0 AND reserved <= on_hand");
                    table.ForeignKey(
                        name: "FK_items_categories_category_id",
                        column: x => x.category_id,
                        principalTable: "categories",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "stock_requests",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    requester_id = table.Column<long>(type: "bigint", nullable: false),
                    created_by_id = table.Column<long>(type: "bigint", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    department = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    receiver = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    purpose = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: false),
                    needed_on = table.Column<DateOnly>(type: "date", nullable: false),
                    status = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false, defaultValue: "PENDING"),
                    reviewed_by_id = table.Column<long>(type: "bigint", nullable: true),
                    reviewed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    rejection_reason = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_stock_requests", x => x.id);
                    table.CheckConstraint("ck_stock_requests_needed_on", "needed_on >= (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date");
                    table.CheckConstraint("ck_stock_requests_rejection_reason", "status <> 'REJECTED' OR coalesce(rejection_reason, '') ~ '[^[:space:]]'");
                    table.CheckConstraint("ck_stock_requests_reviewer", "reviewed_by_id <> created_by_id");
                    table.CheckConstraint("ck_stock_requests_status", "status IN ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED')");
                    table.ForeignKey(
                        name: "FK_stock_requests_users_created_by_id",
                        column: x => x.created_by_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_requests_users_requester_id",
                        column: x => x.requester_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_requests_users_reviewed_by_id",
                        column: x => x.reviewed_by_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "warehouse_clerks",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false),
                    area = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    shift = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_warehouse_clerks", x => x.id);
                    table.ForeignKey(
                        name: "FK_warehouse_clerks_users_id",
                        column: x => x.id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "warehouse_managers",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false),
                    approval_level = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    approval_limit = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_warehouse_managers", x => x.id);
                    table.CheckConstraint("ck_warehouse_managers_approval_limit", "approval_limit >= 0");
                    table.ForeignKey(
                        name: "FK_warehouse_managers_users_id",
                        column: x => x.id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "stock_issues",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    request_id = table.Column<long>(type: "bigint", nullable: false),
                    created_by_id = table.Column<long>(type: "bigint", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    status = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false, defaultValue: "PENDING"),
                    approved_by_id = table.Column<long>(type: "bigint", nullable: true),
                    approved_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    signed_receipt = table.Column<bool>(type: "boolean", nullable: false, defaultValue: false),
                    condition_note = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    notes = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    left_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    handed_over_by_id = table.Column<long>(type: "bigint", nullable: true),
                    completed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_stock_issues", x => x.id);
                    table.CheckConstraint("ck_stock_issues_approver", "approved_by_id <> created_by_id");
                    table.CheckConstraint("ck_stock_issues_handover", "status <> 'COMPLETED' OR (signed_receipt AND coalesce(condition_note, '') ~ '[^[:space:]]'\nAND handed_over_by_id IS NOT NULL AND approved_at IS NOT NULL AND left_at IS NOT NULL\nAND completed_at IS NOT NULL AND left_at BETWEEN approved_at AND completed_at)");
                    table.CheckConstraint("ck_stock_issues_status", "status IN ('PENDING', 'READY', 'COMPLETED')");
                    table.ForeignKey(
                        name: "FK_stock_issues_stock_requests_request_id",
                        column: x => x.request_id,
                        principalTable: "stock_requests",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_issues_users_approved_by_id",
                        column: x => x.approved_by_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_issues_users_created_by_id",
                        column: x => x.created_by_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_issues_users_handed_over_by_id",
                        column: x => x.handed_over_by_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "stock_request_lines",
                columns: table => new
                {
                    request_id = table.Column<long>(type: "bigint", nullable: false),
                    sku = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    quantity = table.Column<int>(type: "integer", nullable: false),
                    available_at_creation = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_stock_request_lines", x => new { x.request_id, x.sku });
                    table.CheckConstraint("ck_stock_request_lines_quantity", "quantity > 0 AND quantity <= available_at_creation");
                    table.ForeignKey(
                        name: "FK_stock_request_lines_items_sku",
                        column: x => x.sku,
                        principalTable: "items",
                        principalColumn: "sku",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_request_lines_stock_requests_request_id",
                        column: x => x.request_id,
                        principalTable: "stock_requests",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "stock_issue_lines",
                columns: table => new
                {
                    issue_id = table.Column<long>(type: "bigint", nullable: false),
                    sku = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    approved_quantity = table.Column<int>(type: "integer", nullable: false),
                    issued_quantity = table.Column<int>(type: "integer", nullable: false, defaultValue: 0)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_stock_issue_lines", x => new { x.issue_id, x.sku });
                    table.CheckConstraint("ck_stock_issue_lines_approved", "approved_quantity > 0");
                    table.CheckConstraint("ck_stock_issue_lines_issued", "issued_quantity >= 0 AND issued_quantity <= approved_quantity");
                    table.ForeignKey(
                        name: "FK_stock_issue_lines_items_sku",
                        column: x => x.sku,
                        principalTable: "items",
                        principalColumn: "sku",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_issue_lines_stock_issues_issue_id",
                        column: x => x.issue_id,
                        principalTable: "stock_issues",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_items_category_id",
                table: "items",
                column: "category_id");

            migrationBuilder.CreateIndex(
                name: "IX_stock_issue_lines_sku",
                table: "stock_issue_lines",
                column: "sku");

            migrationBuilder.CreateIndex(
                name: "IX_stock_issues_approved_by_id",
                table: "stock_issues",
                column: "approved_by_id");

            migrationBuilder.CreateIndex(
                name: "IX_stock_issues_created_by_id",
                table: "stock_issues",
                column: "created_by_id");

            migrationBuilder.CreateIndex(
                name: "IX_stock_issues_handed_over_by_id",
                table: "stock_issues",
                column: "handed_over_by_id");

            migrationBuilder.CreateIndex(
                name: "IX_stock_issues_request_id",
                table: "stock_issues",
                column: "request_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_stock_request_lines_sku",
                table: "stock_request_lines",
                column: "sku");

            migrationBuilder.CreateIndex(
                name: "IX_stock_requests_created_by_id",
                table: "stock_requests",
                column: "created_by_id");

            migrationBuilder.CreateIndex(
                name: "IX_stock_requests_requester_id",
                table: "stock_requests",
                column: "requester_id");

            migrationBuilder.CreateIndex(
                name: "IX_stock_requests_reviewed_by_id",
                table: "stock_requests",
                column: "reviewed_by_id");

            migrationBuilder.CreateIndex(
                name: "IX_users_username",
                table: "users",
                column: "username",
                unique: true);

            migrationBuilder.Sql("""
                CREATE FUNCTION check_warehouse_profile() RETURNS trigger LANGUAGE plpgsql AS $$
                DECLARE
                    previous_user bigint;
                    next_user bigint;
                BEGIN
                    IF TG_OP <> 'INSERT' THEN previous_user := OLD.id; END IF;
                    IF TG_OP <> 'DELETE' THEN next_user := NEW.id; END IF;
                    IF previous_user = next_user THEN RETURN NEW; END IF;

                    PERFORM id FROM users WHERE id IN (previous_user, next_user) ORDER BY id FOR UPDATE;
                    IF (TG_TABLE_NAME = 'warehouse_clerks' AND EXISTS
                            (SELECT FROM warehouse_managers WHERE id = next_user))
                        OR (TG_TABLE_NAME = 'warehouse_managers' AND EXISTS
                            (SELECT FROM warehouse_clerks WHERE id = next_user)) THEN
                        RAISE EXCEPTION 'Tài khoản đã có hồ sơ vai trò khác.' USING ERRCODE = '23514';
                    END IF;
                    UPDATE users SET auth_version = auth_version + 1 WHERE id IN (previous_user, next_user);
                    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
                    RETURN NEW;
                END;
                $$;

                CREATE TRIGGER check_clerk_profile BEFORE INSERT OR DELETE OR UPDATE OF id ON warehouse_clerks
                    FOR EACH ROW EXECUTE FUNCTION check_warehouse_profile();
                CREATE TRIGGER check_manager_profile BEFORE INSERT OR DELETE OR UPDATE OF id ON warehouse_managers
                    FOR EACH ROW EXECUTE FUNCTION check_warehouse_profile();

                CREATE FUNCTION revoke_on_active_change() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN
                    NEW.auth_version := OLD.auth_version + 1;
                    RETURN NEW;
                END;
                $$;
                CREATE TRIGGER revoke_on_active_change BEFORE UPDATE OF is_active ON users
                    FOR EACH ROW WHEN (OLD.is_active IS DISTINCT FROM NEW.is_active)
                    EXECUTE FUNCTION revoke_on_active_change();
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "stock_issue_lines");

            migrationBuilder.DropTable(
                name: "stock_request_lines");

            migrationBuilder.DropTable(
                name: "warehouse_clerks");

            migrationBuilder.DropTable(
                name: "warehouse_managers");

            migrationBuilder.DropTable(
                name: "stock_issues");

            migrationBuilder.DropTable(
                name: "items");

            migrationBuilder.DropTable(
                name: "stock_requests");

            migrationBuilder.DropTable(
                name: "categories");

            migrationBuilder.DropTable(
                name: "users");

            migrationBuilder.Sql("DROP FUNCTION check_warehouse_profile(); DROP FUNCTION revoke_on_active_change();");
        }
    }
}
