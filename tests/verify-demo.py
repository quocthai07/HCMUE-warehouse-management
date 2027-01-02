"""Verify the backend on a temporary local PostgreSQL cluster. Run after a Release build.

Every check has its own database, so they run side by side. Name some to run only those: verify-demo.py chain release
Run restore (T30) or load (T47) separately."""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Barrier
from urllib.error import URLError
from urllib.parse import quote
from urllib.request import Request
from uuid import uuid4

from release_checks import LoadHttpStats, measure_load, read_response, verify_exports

BACKEND = Path(__file__).resolve().parents[1] / "backend"
APP = ["dotnet", "bin/Release/net10.0/WarehouseManagement.dll"]
# Windows would otherwise decode psql's UTF-8 with the ANSI code page.
CAPTURE = {"capture_output": True, "encoding": "utf-8", "errors": "replace"}
# The plan's ledger check: no rows means every SKU's movements add up to its shelf and its held stock.
LEDGER = """WITH ledger AS (SELECT sku, SUM(quantity_delta) AS physical, SUM(reserved_delta) AS held FROM stock_movements GROUP BY sku)
    SELECT i.sku, i.on_hand, i.reserved, l.physical, l.held FROM items i LEFT JOIN ledger l USING (sku)
    WHERE i.on_hand <> COALESCE(l.physical, 0) OR i.reserved <> COALESCE(l.held, 0)
    UNION ALL SELECT m.sku, NULL, NULL, NULL, NULL FROM stock_movements m JOIN audit_events e ON e.id = m.audit_event_id
    WHERE (m.source_type, m.source_id::text, m.posted_at, m.actor_id) IS DISTINCT FROM (e.entity_type, e.entity_key, e.occurred_at, e.actor_id)"""
HOLDS = """SELECT i.sku FROM items i LEFT JOIN (
    SELECT l.sku, sum(l.quantity) AS expected FROM stock_request_lines l
    JOIN stock_requests r ON r.id = l.request_id WHERE r.status = 'APPROVED' GROUP BY l.sku) h USING (sku)
    WHERE i.reserved <> COALESCE(h.expected, 0)"""
MOVEMENTS = "SELECT source_type, source_id, sku, kind, quantity_delta, reserved_delta FROM stock_movements ORDER BY posted_at, sku"
CREATES = re.compile(r"/requests|/requests/\d+/issues|/receipts|/stocktakes")
DECIDES = re.compile(r"(/(?:requests|issues|receipts|stocktakes)/\d+)/(?:approve|reject|request-info|resubmit|complete|reconcile|submit|recount)")


def run(env, *args):
    result = subprocess.run(args, cwd=BACKEND, env=env, **CAPTURE)
    if result.returncode:
        raise RuntimeError(f"{args[0]} failed\n{result.stdout}\n{result.stderr}")
    return result.stdout.strip()


def sql(env, statement):
    return run(env, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-c", statement)


def rejected(env, statement, sqlstate):
    result = subprocess.run(["psql", "-XAtq", "-v", "VERBOSITY=verbose", "-c", statement],
                            env=env, **CAPTURE)
    assert result.returncode and sqlstate in result.stderr, result.stderr


def database(env, name, template="template1"):
    run(env, "createdb", "-T", template, name)
    return {**env, "PGDATABASE": name, "ConnectionStrings__DefaultConnection":
            f"Host={env['PGHOST']};Port={env['PGPORT']};Username={env['PGUSER']};Database={name}"}


def migrate(env, *target):
    run(env, "dotnet", "ef", "database", "update", *target, "--configuration", "Release", "--no-build")


def free_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return str(probe.getsockname()[1])


def find_postgres():
    """The Windows installer does not add PostgreSQL to PATH."""
    if os.name == "nt" and not shutil.which("initdb"):
        found = sorted(Path("C:/Program Files/PostgreSQL").glob("*/bin/initdb.exe"), key=lambda p: float(p.parts[-3]))
        if found:
            os.environ["PATH"] = f"{found[-1].parent}{os.pathsep}{os.environ['PATH']}"
    if not shutil.which("initdb"):
        raise SystemExit("initdb not found: install the PostgreSQL server or add its bin folder to PATH")


def exchange(url, path, method="GET", token=None, body=None, headers=None, *, stats=None):
    headers = {"Content-Type": "application/json", **(headers or {})}
    if token:
        headers["Authorization"] = "Bearer " + token
    data = json.dumps(body).encode() if body is not None else None
    request = Request(url + "/api" + path, data=data, headers=headers, method=method)
    status, payload, response_headers = read_response(request, stats)
    return status, json.loads(payload) if payload and status < 500 else None, response_headers


def as_client(url, path, method, token, body, *, stats=None):
    """What a well-behaved client adds by itself: a new creation key, or the version of the document it is looking at."""
    if method == "POST" and CREATES.fullmatch(path) and isinstance(body, dict):
        return {"clientRequestId": str(uuid4()), **body}, {}
    if method == "POST" and (decision := DECIDES.fullmatch(path)):
        etag = exchange(url, decision[1], token=token, stats=stats)[2]["ETag"]
        return body, {"If-Match": etag} if etag else {}
    return body, {}


def send(url, path, method="GET", token=None, body=None, headers=None, *, stats=None):
    if headers is None:
        body, headers = as_client(url, path, method, token, body, stats=stats)
    return exchange(url, path, method, token, body, headers, stats=stats)[:2]


def call(url, path, method="GET", token=None, body=None, status=200, headers=None, *, stats=None):
    actual, payload = send(url, path, method, token, body, headers, stats=stats)
    assert actual == status, f"{method} {path}: expected {status}, got {actual} {payload}"
    return payload


def race(url, *posts):
    """Send POSTs of (path, token, body) at the same moment, each knowing the version from before the race; replies keep the order."""
    start = Barrier(len(posts))

    def post(args):
        path, token, body = args
        body, headers = as_client(url, path, "POST", token, body)
        start.wait()
        return send(url, path, "POST", token, body, headers)

    with ThreadPoolExecutor(len(posts)) as pool:
        return list(pool.map(post, posts))


@contextmanager
def server(env, directory):
    url = f"http://127.0.0.1:{free_port()}"
    with (directory / "api.log").open("w") as log:
        app = subprocess.Popen(APP + ["--urls", url], cwd=BACKEND, env=env, stdout=log, stderr=log)
        try:
            for attempt in range(300):
                if app.poll() is not None:
                    raise RuntimeError("API stopped before accepting requests")
                try:
                    call(url, "/auth/me", status=401)
                    break
                except URLError:
                    time.sleep(0.1)
            else:
                raise RuntimeError("API startup timed out")
            yield url
        finally:
            app.terminate()
            app.wait(timeout=15)


def login(url, env, username, role):
    reply = call(url, "/auth/login", "POST", body={"username": username, "password": env["Demo__Password"]})
    token = reply["accessToken"]
    user = reply["user"]
    assert (reply["tokenType"], reply["expiresIn"]) == ("Bearer", 900)
    assert user["role"] == role and user["username"] == username
    assert call(url, "/auth/me", token=token) == user
    header, payload, _ = token.split(".")
    decode = lambda part: json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
    claims = decode(payload)
    assert decode(header)["alg"] == "HS256" and claims["sub"] == str(user["id"]) and claims["role"] == role
    assert claims["iss"] == env["Jwt__Issuer"] and claims["aud"] == env["Jwt__Audience"]
    assert claims["exp"] - claims["iat"] == 900 and claims["jti"] and isinstance(claims["ver"], int)
    return token


def check_stock(url, token, mugs, books):
    stock = call(url, "/inventory", token=token)
    assert [(i["sku"], i["onHand"], i["reserved"], i["available"], i["isLowStock"]) for i in stock] == [
        ("LY-SU", *mugs), ("SO-TAY", *books)]
    assert [(i["name"], i["category"], i["unit"], i["minimumStock"]) for i in stock] == [
        ("Ly sứ HCMUE", "Đồ uống", "Cái", 3), ("Sổ tay HCMUE", "Văn phòng phẩm", "Quyển", 1)]


def check_clean(env, folder):
    migrate(env)
    migrate(env, "0")
    migrate(env)
    run(env, *APP, "--seed", "clean")
    run(env, *APP, "--seed", "clean")
    assert sql(env, "SELECT count(*) FROM users") == "3"
    assert sql(env, "SELECT count(*) FROM stock_requests") == "0"
    backup = str(folder / "opening.dump")
    run(env, "pg_dump", "-Fc", "-f", backup)
    restored = database(env, "restored")
    run(restored, "pg_restore", "--exit-on-error", "--no-owner", "-d", "restored", backup)
    assert sql(restored, "SELECT sku,on_hand,reserved FROM items ORDER BY sku") == "LY-SU|10|0\nSO-TAY|5|0"

    with server(restored, folder) as url:
        for username, role in [("demo_thukho", "CLERK"), ("demo_quanly", "MANAGER"), ("demo_yeucau", "REQUESTER")]:
            token = login(url, env, username, role)
            check_stock(url, token, (10, 0, 10, False), (5, 0, 5, False))
        call(url, "/issues/1", token=token, status=403)
        other = login(url, env, username, role)
        call(url, "/auth/logout", "POST", token, status=204)
        for revoked in [token, other]:
            call(url, "/auth/me", token=revoked, status=401)
        token = login(url, env, username, role)
        sql(restored, "UPDATE users SET is_active=false WHERE username='demo_yeucau'")
        call(url, "/inventory", token=token, status=401)
        blocked = call(url, "/auth/login", "POST", body={"username": username, "password": env["Demo__Password"]}, status=401)
        wrong = call(url, "/auth/login", "POST", body={"username": "demo_thukho", "password": "wrong"}, status=401)
        assert blocked["title"] == wrong["title"]
        sql(restored, "UPDATE users SET is_active=true WHERE username='demo_yeucau'")
        call(url, "/auth/me", token=token, status=401)
        token = login(url, env, username, role)
        user_id = call(url, "/auth/me", token=token)["id"]
        assignments = [f"INSERT INTO warehouse_clerks VALUES ({user_id}, 'A', 'B')",
                       f"INSERT INTO warehouse_managers VALUES ({user_id}, 'A', 1)"]
        def assign(statement):
            return subprocess.run(["psql", "-Xq", "-v", "VERBOSITY=verbose", "-c", statement],
                                  env=restored, **CAPTURE)
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(assign, assignments))
        assert sum(r.returncode == 0 for r in results) == 1
        assert any("23514" in r.stderr for r in results)
        call(url, "/auth/me", token=token, status=401)
    rejected(env, "UPDATE users SET username='demo_yeucau' WHERE username='demo_thukho'", "23505")
    for assignment in ["reserved=11", "reserved=-1", "damaged=-1", "on_hand=-1", "minimum_stock=-1"]:
        rejected(env, "UPDATE items SET " + assignment + " WHERE sku='LY-SU'", "23514")
    run(env, "dotnet", "../tests/Reservations/bin/Release/net10.0/Reservations.dll")
    print("PASS  competing BM02 requests: only A holds 7 mugs, B reports 7 requested / 3 available and holds no books", flush=True)
    print("PASS  migration up/down/up, clean, restore, JWT, logout, role exclusion, unique and stock constraints", flush=True)


def ready_issue(url, clerk, manager, request_id, quantities):
    body = {"preparedInFull": True, "lines": [{"sku": sku, "preparedQuantity": q} for sku, q in quantities]}
    path = f"/requests/{request_id}/issues"
    issue = call(url, path, "POST", clerk, body, 201)
    assert issue["status"] == "PENDING" and all(l["issuedQuantity"] == 0 for l in issue["lines"])
    assert call(url, path, "POST", clerk, body, 409)["code"] == "ISSUE_ALREADY_EXISTS"
    path = f"/issues/{issue['id']}"
    ready = call(url, path + "/approve", "POST", manager)
    assert ready["status"] == "READY"
    return path, {"deliveredInFull": True, "signedReceipt": True, "conditionNote": "Hàng nguyên vẹn",
                  "leftAt": ready["approvedAt"],
                  "lines": [{"sku": sku, "issuedQuantity": q} for sku, q in quantities]}


def check_startup(env, folder):
    """Only the first Development startup, before tables exist, may auto-load JSON."""
    dev = {**env, "ASPNETCORE_ENVIRONMENT": "Development", "DOTNET_ENVIRONMENT": "Development"}
    dev.pop("SEED_MODE", None)
    prod = {**env, "ASPNETCORE_ENVIRONMENT": "Production", "DOTNET_ENVIRONMENT": "Production"}
    with server(prod, folder):
        assert sql(prod, "SELECT to_regclass('public.users') IS NULL") == "t"

    balance = "SELECT count(*), sum(on_hand), sum(reserved) FROM items"
    with server(dev, folder):
        assert sql(dev, balance) == "50|2915|59"
        assert sql(dev, HOLDS) == ""
    sql(dev, "UPDATE items SET minimum_stock=31 WHERE sku='LY-SU'")
    restart = {**dev, "Demo__Password": "", "SEED_MODE": "clean"}
    with server(restart, folder):
        assert sql(restart, balance) == "50|2915|59"
        assert sql(restart, "SELECT minimum_stock FROM items WHERE sku='LY-SU'") == "31"
        assert sql(restart, "SELECT count(*) FROM audit_events WHERE entity_type='OPENING'") == "1"

    # Compose uses the same initializer, even when it needs to apply subsequent migrations.
    existing = database(dev, "empty_tables", "migrated")
    run(existing, *APP, "--init-dev")
    with server(existing, folder):
        assert sql(existing, "SELECT count(*) FROM users") == "0"
        assert sql(existing, "SELECT count(*) FROM items") == "0"

    fresh = database({**dev, "SEED_MODE": "clean"}, "first_compose")
    run(fresh, *APP, "--init-dev")
    run({**fresh, "SEED_MODE": "demo"}, *APP, "--init-dev")
    assert sql(fresh, balance) == "2|15|0"
    assert sql(fresh, LEDGER) == ""
    print("PASS  startup: first Development run, restart, empty tables, Compose mode and Production", flush=True)


def demo_report_path(env):
    opened = sql(env, """SELECT (occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
        FROM audit_events WHERE entity_type='OPENING'""")
    today = datetime.now(timezone(timedelta(hours=7))).date()
    return f"/reports/stock?from={opened}&to={today}"


def check_demo(env, folder):
    """Demo history is reproducible, preserves pending work and reconciles with BM06."""
    tables = ("users", "categories", "items", "suppliers", "stock_requests", "stock_issues",
              "stock_receipts", "stocktakes", "audit_events", "stock_movements")
    counts = "SELECT " + ", ".join(f"(SELECT count(*) FROM {name})" for name in tables)
    run(env, *APP, "--seed", "demo")
    first = sql(env, counts)
    assert list(map(int, first.split("|"))) == [20, 10, 50, 12, 80, 76, 28, 16, 552, 455], first
    run(env, *APP, "--seed", "demo")
    assert sql(env, counts) == first
    assert sql(env, HOLDS) == ""
    assert sql(env, "SELECT count(*) FROM users WHERE NOT is_active") == "1"
    assert sql(env, "SELECT count(*) FROM audit_events WHERE occurred_at > now()") == "0"
    assert sql(env, """SELECT i.id FROM stock_issues i JOIN stock_issue_lines l ON l.issue_id=i.id
        WHERE l.issued_quantity <> CASE WHEN i.status='COMPLETED' THEN l.approved_quantity ELSE 0 END""") == ""
    assert sql(env, """SELECT s.id FROM stocktakes s JOIN stocktake_lines l ON s.id=l.stocktake_id
        WHERE l.counted_quantity <> l.book_quantity AND (l.all_locations_counted IS NOT TRUE OR l.reason IS NULL)""") == ""
    assert sql(env, """SELECT count(*) FROM audit_events WHERE entity_type='STOCKTAKE'
        AND action='SUBMIT' AND after_data->'lines' IS NOT NULL""") == "15"
    report_path = demo_report_path(env)
    with server(env, folder) as url:
        manager = login(url, env, "demo_quanly", "MANAGER")
        clerk = login(url, env, "demo_thukho", "CLERK")
        requester = login(url, env, "demo_yeucau", "REQUESTER")
        stock = {i["sku"]: i for i in call(url, "/inventory", token=clerk)}
        visible = {i["sku"] for i in call(url, "/inventory", token=requester)}
        assert len(stock) == 50 and visible == set(stock) - {"LICH-BAN-2025"}
        assert stock["GHIM-AO"]["onHand"] == stock["GHIM-AO"]["reserved"] == 5
        assert stock["TRANH-CS1"]["onHand"] == 0 and stock["LY-SU"]["damaged"] == 2
        report = call(url, report_path, token=manager)
        assert {l["sku"]: (l["closing"], l["currentReserved"]) for l in report["lines"]} == {
            sku: (i["onHand"], i["reserved"]) for sku, i in stock.items()}
        verify_exports(url, manager, report)

        # Thử tiếp tục một phiếu đang giữ toàn bộ GHIM-AO ngay sau khi nạp.
        issue_id = sql(env, """SELECT i.id FROM stock_issues i JOIN stock_issue_lines l ON l.issue_id=i.id
            WHERE i.status='READY' AND l.sku='GHIM-AO'""")
        issue = call(url, f"/issues/{issue_id}", token=clerk)
        body = {"deliveredInFull": True, "signedReceipt": True, "conditionNote": "Hàng nguyên vẹn",
                "leftAt": issue["approvedAt"],
                "lines": [{"sku": l["sku"], "issuedQuantity": l["approvedQuantity"]} for l in issue["lines"]]}
        done = call(url, f"/issues/{issue_id}/complete", "POST", clerk, body)
        assert done["status"] == "COMPLETED"
        assert sql(env, "SELECT on_hand,reserved FROM items WHERE sku='GHIM-AO'") == "0|0"
    print("PASS  demo: 50 SKUs, 200 documents, repeat seed, BM06 and handover", flush=True)


def check_fixture(env, folder):
    seed = run(env, *APP, "--seed", "issue-fixture")
    request_id = int(sql(env, "SELECT id FROM stock_requests WHERE status='APPROVED'"))
    assert f"requestId={request_id}" in seed
    assert sql(env, "SELECT count(*) FROM stock_issues") == "0"
    assert sql(env, "SELECT quantity,available_at_creation FROM stock_request_lines") == "7|10"
    with server(env, folder) as url:
        clerk = login(url, env, "demo_thukho", "CLERK")
        manager = login(url, env, "demo_quanly", "MANAGER")
        check_stock(url, clerk, (10, 7, 3, False), (5, 0, 5, False))
        path, body = ready_issue(url, clerk, manager, request_id, [("LY-SU", 7)])
        local_time = datetime.fromisoformat(body["leftAt"]).replace(tzinfo=None).isoformat()
        call(url, path + "/complete", "POST", clerk, {**body, "leftAt": local_time}, 400)
        for delta in [-1, 60]:
            at = datetime.fromisoformat(body["leftAt"]) + timedelta(seconds=delta)
            call(url, path + "/complete", "POST", clerk, {**body, "leftAt": at.isoformat()}, 400)
        sql(env, "UPDATE items SET reserved=8 WHERE sku='LY-SU'")
        assert call(url, path + "/complete", "POST", clerk, body, 409)["code"] == "INVALID_STATE"
        sql(env, "UPDATE items SET reserved=7 WHERE sku='LY-SU'")
        done = call(url, path + "/complete", "POST", clerk, body)
        assert done["status"] == "COMPLETED" and done["lines"][0]["issuedQuantity"] == 7
        assert call(url, path + "/complete", "POST", clerk, body) == done
        for mode in ["issue-fixture", "clean"]:
            run(env, *APP, "--seed", mode)
        assert sql(env, "SELECT status FROM stock_requests") == "COMPLETED"
        check_stock(url, clerk, (3, 0, 3, True), (5, 0, 5, False))
        print(f"PASS  fixture DX-{request_id:04d}, {done['code']}, balance 10/7/3 -> 3/0/3, replay and reseed", flush=True)

        # A separate approved BM02 with one mug and one notebook for fault injection.
        second = int(sql(env, """
            INSERT INTO stock_requests(requester_id,created_by_id,created_at,department,receiver,purpose,
                needed_on,status,reviewed_by_id,reviewed_at)
            SELECT requester_id,created_by_id,created_at,department,receiver,purpose,needed_on,
                'APPROVED',reviewed_by_id,reviewed_at FROM stock_requests RETURNING id"""))
        sql(env, f"""BEGIN;
            INSERT INTO stock_request_lines(request_id,sku,item_name,unit,quantity,available_at_creation) SELECT {second},sku,name,unit,1,on_hand FROM items;
            UPDATE items SET reserved=1;
            COMMIT""")
        path, body = ready_issue(url, clerk, manager, second, [("LY-SU", 1), ("SO-TAY", 1)])
        before = call(url, path, token=clerk)
        sql(env, """
            CREATE SEQUENCE test_update_number;
            CREATE FUNCTION fail_second_line() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                IF nextval('test_update_number') = 2 THEN RAISE EXCEPTION 'test rollback'; END IF;
                RETURN NEW;
            END $$;
            CREATE TRIGGER fail_handover BEFORE UPDATE OF on_hand ON items
                FOR EACH ROW EXECUTE FUNCTION fail_second_line();""")
        call(url, path + "/complete", "POST", clerk, body, 500)
        assert sql(env, "SELECT last_value FROM test_update_number") == "2"
        assert before == call(url, path, token=clerk)
        assert sql(env, f"SELECT status FROM stock_requests WHERE id={second}") == "APPROVED"
        check_stock(url, clerk, (3, 1, 2, True), (5, 1, 4, False))
        sql(env, "DROP TRIGGER fail_handover ON items")
        assert call(url, path + "/complete", "POST", clerk, body)["status"] == "COMPLETED"
        check_stock(url, clerk, (2, 0, 2, True), (4, 0, 4, False))
        print("PASS  second-line rollback preserves both documents, issued quantities and both stock balances", flush=True)

        # UC05 on BM03: return for more info, resubmit, then reject. Stock and BM02 must not move.
        third = int(sql(env, f"""
            INSERT INTO stock_requests(requester_id,created_by_id,created_at,department,receiver,purpose,
                needed_on,status,reviewed_by_id,reviewed_at)
            SELECT requester_id,created_by_id,created_at,department,receiver,purpose,needed_on,
                'APPROVED',reviewed_by_id,reviewed_at FROM stock_requests WHERE id={request_id} RETURNING id"""))
        sql(env, f"""BEGIN;
            INSERT INTO stock_request_lines(request_id,sku,item_name,unit,quantity,available_at_creation) SELECT {third},sku,name,unit,1,on_hand FROM items WHERE sku='LY-SU';
            UPDATE items SET reserved=1 WHERE sku='LY-SU';
            COMMIT""")
        prepared = {"preparedInFull": True, "lines": [{"sku": "LY-SU", "preparedQuantity": 1}]}
        issue = call(url, f"/requests/{third}/issues", "POST", clerk, prepared, 201)
        path = f"/issues/{issue['id']}"
        assert [i["id"] for i in call(url, "/issues?status=PENDING", token=manager)] == [issue["id"]]
        assert len(call(url, "/issues", token=clerk)) == 3
        call(url, path + "/request-info", "POST", manager, {"reason": "   "}, 400)
        call(url, path + "/request-info", "POST", clerk, {"reason": "Thiếu ảnh"}, 403)
        returned = call(url, path + "/request-info", "POST", manager, {"reason": " Bổ sung ảnh hàng "})
        assert (returned["status"], returned["rejectionReason"]) == ("NEEDS_INFO", "Bổ sung ảnh hàng")
        assert call(url, path + "/approve", "POST", manager, status=409)["code"] == "INVALID_STATE"
        call(url, path + "/resubmit", "POST", manager, prepared, 403)
        call(url, path + "/resubmit", "POST", clerk,
             {"preparedInFull": True, "lines": [{"sku": "LY-SU", "preparedQuantity": 2}]}, 400)
        again = call(url, path + "/resubmit", "POST", clerk, prepared)
        assert (again["status"], again["code"]) == ("PENDING", issue["code"])
        assert call(url, path + "/resubmit", "POST", clerk, prepared, 409)["code"] == "INVALID_STATE"
        rejected_issue = call(url, path + "/reject", "POST", manager, {"reason": "Sai người nhận"})
        assert (rejected_issue["status"], rejected_issue["rejectionReason"]) == ("REJECTED", "Sai người nhận")
        assert call(url, path + "/reject", "POST", manager, {"reason": "Lặp"}, 409)["code"] == "INVALID_STATE"
        assert call(url, f"/requests/{third}/issues", "POST", clerk, prepared, 409)["code"] == "ISSUE_ALREADY_EXISTS"
        assert sql(env, f"SELECT status FROM stock_requests WHERE id={third}") == "APPROVED"
        check_stock(url, clerk, (2, 1, 1, True), (4, 0, 4, False))
        rejected(env, f"UPDATE stock_issues SET rejection_reason=NULL WHERE id={issue['id']}", "23514")
        print(f"PASS  {issue['code']} NEEDS_INFO -> resubmit -> REJECTED, BM02 stays APPROVED holding 1 mug", flush=True)
        check_receipts(env, url, clerk, manager)
        check_catalog(env, url, clerk, manager)


def check_issues(env, folder):
    """BM03 on its own fixture: T15-T19, T32, T33 with D01 off, T34 handover races."""
    run(env, *APP, "--seed", "issue-fixture")
    first = int(sql(env, "SELECT id FROM stock_requests"))
    with server(env, folder) as url:
        requester = login(url, env, "demo_yeucau", "REQUESTER")
        clerk = login(url, env, "demo_thukho", "CLERK")
        manager = login(url, env, "demo_quanly", "MANAGER")
        clerk_id, manager_id = (call(url, "/auth/me", token=t)["id"] for t in (clerk, manager))
        needed = (datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=1)).isoformat()
        prepare = lambda lines: {"preparedInFull": True, "lines": [{"sku": s, "preparedQuantity": q} for s, q in lines]}
        issue_count = lambda: int(sql(env, "SELECT count(*) FROM stock_issues"))

        def request(lines, approve=True):
            body = {"department": "Phòng CTSV", "receiver": "Anh Minh", "purpose": "Quà", "neededOn": needed,
                    "lines": [{"sku": s, "quantity": q} for s, q in lines]}
            request_id = call(url, "/requests", "POST", requester, body, 201)["id"]
            if approve:
                call(url, f"/requests/{request_id}/approve", "POST", manager)
            return request_id

        # T16: nothing below may create a BM03 or move stock.
        pending = request([("LY-SU", 1)], approve=False)
        call(url, f"/requests/{pending}/issues", "POST", clerk, prepare([("LY-SU", 1)]), 404)
        path = f"/requests/{first}/issues"
        for lines in [[("SO-TAY", 7)], [("LY-SU", 6)], [("LY-SU", 8)], [("LY-SU", 7), ("SO-TAY", 1)], [("LY-SU", 7), ("LY-SU", 7)], []]:
            call(url, path, "POST", clerk, prepare(lines), 400)
        call(url, path, "POST", clerk, {**prepare([("LY-SU", 7)]), "preparedInFull": False}, 400)
        call(url, path, "POST", manager, prepare([("LY-SU", 7)]), 403)
        # Approved for 1 mug but never reserved: the 7 held mugs belong to the other BM02.
        foreign = int(sql(env, f"""
            INSERT INTO stock_requests(requester_id,created_by_id,created_at,department,receiver,purpose,
                needed_on,status,reviewed_by_id,reviewed_at)
            SELECT requester_id,created_by_id,created_at,department,receiver,purpose,needed_on,
                status,reviewed_by_id,reviewed_at FROM stock_requests WHERE id={first} RETURNING id"""))
        sql(env, f"INSERT INTO stock_request_lines(request_id,sku,item_name,unit,quantity,available_at_creation) SELECT {foreign},sku,name,unit,1,on_hand FROM items WHERE sku='LY-SU'")
        assert call(url, f"/requests/{foreign}/issues", "POST", clerk, prepare([("LY-SU", 1)]), 409)["code"] == "INVALID_STATE"
        sql(env, f"DELETE FROM stock_request_lines WHERE request_id={foreign}; DELETE FROM stock_requests WHERE id={foreign}")
        assert issue_count() == 0
        check_stock(url, clerk, (10, 7, 3, False), (5, 0, 5, False))
        print("PASS  T16 unapproved BM02, wrong lines and another request's reservation create no BM03", flush=True)

        # T15: only 3 mugs are available, yet the 7 held for this BM02 can be issued, once.
        replies = race(url, *[(path, clerk, prepare([("LY-SU", 7)]))] * 2)
        assert sorted(status for status, _ in replies) == [201, 409] and issue_count() == 1
        assert next(reply for status, reply in replies if status == 409)["code"] == "ISSUE_ALREADY_EXISTS"
        issue = next(reply for status, reply in replies if status == 201)
        path = f"/issues/{issue['id']}"
        assert issue["status"] == "PENDING"

        # T18 before approval, then T17 approval.
        body = {"deliveredInFull": True, "signedReceipt": True, "conditionNote": "Hàng nguyên vẹn",
                "leftAt": datetime.now(timezone.utc).isoformat(), "lines": [{"sku": "LY-SU", "issuedQuantity": 7}]}
        assert call(url, path + "/complete", "POST", clerk, body, 409)["code"] == "INVALID_STATE"
        call(url, path + "/approve", "POST", clerk, status=403)
        ready = call(url, path + "/approve", "POST", manager)
        assert ready["status"] == "READY"
        assert call(url, path + "/approve", "POST", manager, status=409)["code"] == "INVALID_STATE"
        assert call(url, path + "/reject", "POST", manager, {"reason": "Muộn"}, 409)["code"] == "INVALID_STATE"
        check_stock(url, clerk, (10, 7, 3, False), (5, 0, 5, False))
        print("PASS  T15 two clerks at once make one BM03 from 7 held mugs, T17 approval leaves 10/7/3", flush=True)

        body["leftAt"] = ready["approvedAt"]
        approved_at = datetime.fromisoformat(ready["approvedAt"])
        for bad in [{"signedReceipt": False}, {"deliveredInFull": False}, {"conditionNote": " "}, {"lines": []}, {"lines": None},
                    {"lines": [{"sku": "LY-SU", "issuedQuantity": 6}]}, {"lines": [{"sku": "SO-TAY", "issuedQuantity": 7}]},
                    {"leftAt": None}, {"leftAt": approved_at.replace(tzinfo=None).isoformat()},
                    {"leftAt": (approved_at - timedelta(seconds=1)).isoformat()},
                    {"leftAt": (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()}]:
            call(url, path + "/complete", "POST", clerk, {**body, **bad}, 400)
        call(url, path + "/complete", "POST", manager, body, 403)
        assert call(url, path, token=clerk) == ready
        check_stock(url, clerk, (10, 7, 3, False), (5, 0, 5, False))
        print("PASS  T18 every incomplete handover is refused and changes nothing", flush=True)

        # T19: the same handover sent twice at once is recorded once.
        replies = race(url, *[(path + "/complete", clerk, body)] * 2)
        assert [status for status, _ in replies] == [200, 200] and replies[0][1] == replies[1][1]
        assert replies[0][1]["status"] == "COMPLETED"
        assert sql(env, f"SELECT status FROM stock_requests WHERE id={first}") == "COMPLETED"
        check_stock(url, clerk, (3, 0, 3, True), (5, 0, 5, False))
        history = lambda issue_id: sql(env, "SELECT action,old_status,new_status,actor_id,reason FROM audit_events "
                                       f"WHERE entity_type='STOCK_ISSUE' AND entity_key='{issue_id}' ORDER BY id").splitlines()
        assert history(issue["id"]) == [f"CREATE||PENDING|{clerk_id}|", f"APPROVE|PENDING|READY|{manager_id}|",
                                        f"COMPLETE|READY|COMPLETED|{clerk_id}|"]

        # T34: two different BM03 over the same two SKUs, listed in opposite order, close at the same moment.
        handovers = []
        for lines in [[("LY-SU", 1), ("SO-TAY", 1)], [("SO-TAY", 1), ("LY-SU", 1)]]:
            issue_path, handover = ready_issue(url, clerk, manager, request(lines), lines)
            handovers.append((issue_path + "/complete", clerk, handover))
        check_stock(url, clerk, (3, 2, 1, True), (5, 2, 3, False))
        assert [(status, reply["status"]) for status, reply in race(url, *handovers)] == [(200, "COMPLETED")] * 2
        check_stock(url, clerk, (1, 0, 1, True), (3, 0, 3, False))
        print("PASS  T19/T34 a doubled handover counts once, two BM03 on the same SKUs close together", flush=True)

        # Approve and reject at the same moment: exactly one decision stands.
        contested = call(url, f"/requests/{request([('SO-TAY', 1)])}/issues", "POST", clerk, prepare([("SO-TAY", 1)]), 201)
        path = f"/issues/{contested['id']}"
        replies = race(url, (path + "/approve", manager, None), (path + "/reject", manager, {"reason": "Sai người nhận"}))
        assert sorted(status for status, _ in replies) == [200, 412]
        winner = next(reply for status, reply in replies if status == 200)
        assert call(url, path, token=manager)["status"] == winner["status"] and len(history(contested["id"])) == 2

        # T17/T32/T33: returned, resubmitted, rejected. BM02 keeps its mug, no second BM03, no cancel route.
        call(url, f"/requests/{pending}/approve", "POST", manager)
        before = call(url, "/inventory", token=clerk)
        issue = call(url, f"/requests/{pending}/issues", "POST", clerk, prepare([("LY-SU", 1)]), 201)
        path = f"/issues/{issue['id']}"
        call(url, path + "/request-info", "POST", manager, {"reason": "Thiếu ảnh"})
        assert call(url, path + "/resubmit", "POST", clerk, prepare([("LY-SU", 1)]))["id"] == issue["id"]
        call(url, path + "/reject", "POST", manager, {"reason": " "}, 400)
        call(url, path + "/reject", "POST", manager, {"reason": "Sai mẫu"})
        listed = [i for i in call(url, "/issues?status=REJECTED", token=manager) if i["id"] == issue["id"]]
        assert [i["rejectionReason"] for i in listed] == ["Sai mẫu"]
        assert history(issue["id"]) == [f"CREATE||PENDING|{clerk_id}|", f"REQUEST_INFO|PENDING|NEEDS_INFO|{manager_id}|Thiếu ảnh",
                                        f"RESUBMIT|NEEDS_INFO|PENDING|{clerk_id}|", f"REJECT|PENDING|REJECTED|{manager_id}|Sai mẫu"]
        again = call(url, f"/requests/{pending}/issues", "POST", clerk, prepare([("LY-SU", 1)]), 409)
        assert again["code"] == "ISSUE_ALREADY_EXISTS"
        call(url, f"/requests/{pending}/cancel", "POST", manager, {"reason": "Hủy"}, 404)
        assert sql(env, f"SELECT status FROM stock_requests WHERE id={pending}") == "APPROVED"
        assert call(url, "/inventory", token=clerk) == before
        print("PASS  T17/T32/T33 a rejected BM03 keeps the reservation, its history and blocks a second BM03", flush=True)


# Worked out by hand from the paper documents, never read back from the API: LY-SU on hand / reserved after each step.
# SO-TAY stays 5/0 throughout, even when the other request for both products cannot be fulfilled.
CHAIN = {1: (10, 0), 2: (10, 7), 3: (10, 7), 4: (3, 0), 5: (7, 0), 6: (6, 0), 7: (6, 0)}


def restore_copy(env, name, backup):
    """Restore only into a new database and retire the source API signing key."""
    restored = database(env, name)
    run(restored, "pg_restore", "--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges",
        "-d", name, str(backup))
    restored["Jwt__SigningKeyBase64"] = base64.b64encode(secrets.token_bytes(32)).decode()
    return restored


RESTORE_DOCUMENTS = ("stock_requests", "stock_issues", "stock_receipts", "stocktakes")
RESTORE_TABLES = (*RESTORE_DOCUMENTS, "stock_request_lines", "stock_issue_lines", "stock_receipt_lines",
                  "stock_receipt_reconciliations", "stocktake_lines", "items", "stock_movements", "audit_events")


def restore_snapshot(env):
    # No writers during either snapshot. Compare complete rows, including IDs and links, without printing them.
    records = {table: sql(env, f'SELECT to_jsonb(r)::text COLLATE "C" FROM {table} r ORDER BY 1').splitlines()
               for table in RESTORE_TABLES}
    balances = {}
    for row in sql(env, "SELECT sku, on_hand, reserved, on_hand-reserved, damaged FROM items ORDER BY sku").splitlines():
        sku, *values = row.split("|")
        balances[sku] = tuple(map(int, values))
    return records, balances


def show_restore_balances(source, before, target, after):
    print(f"\n{'CSDL thử':<20}{'SKU':>7}{'Tồn thực tế':>15}{'Giữ chỗ':>12}{'Khả dụng':>13}{'Hàng lỗi':>12}")
    for label, data in ((source, before), (target, after)):
        actual, held, available, damaged = map(sum, zip(*data.values())) if data else (0, 0, 0, 0)
        print(f"{label:<20}{len(data):>7}{actual:>15}{held:>12}{available:>13}{damaged:>12}")
    differences = sum(before.get(sku) != after.get(sku) for sku in before.keys() | after.keys())
    print(f"Số SKU lệch trước / sau: {differences}")
    print("\nSKU                 Trước (tồn / giữ / khả dụng)    Sau (tồn / giữ / khả dụng)")
    for sku in ("LY-SU", "SO-TAY", "GHIM-AO", "TRANH-CS1"):
        a, b = (" / ".join(map(str, rows[sku][:3])) if sku in rows else "Thiếu" for rows in (before, after))
        print(f"{sku:<20}{a:<32}{b}")
    assert differences == 0


def check_restore(env, folder):
    """T30: back up the full demo, then verify the independent copy before allowing the API to use it."""
    source = sql(env, "SELECT current_database()")
    assert source == "t30" and env["PGUSER"] == "demo_test"
    version = sql(env, "SHOW server_version")
    migrations = 'SELECT "MigrationId" FROM "__EFMigrationsHistory" ORDER BY 1'
    history = sql(env, migrations)
    print(f"T30 | PostgreSQL {version} | CSDL thử biệt lập | {datetime.now().astimezone().isoformat(timespec='seconds')}")
    print(f"Migration {history.splitlines()[-1]} | commit {git_revision()}", flush=True)
    run(env, *APP, "--seed", "demo")
    path = demo_report_path(env)
    with server(env, folder) as url:
        old = login(url, env, "demo_quanly", "MANAGER")
        report = call(url, path, token=old)

    verify_release(env)
    original, before = restore_snapshot(env)
    docs = [len(original[t]) for t in RESTORE_DOCUMENTS]
    assert len(before) == 50 and docs == [80, 76, 28, 16]
    assert sql(env, LEDGER) == sql(env, HOLDS) == ""
    backup = folder / "warehouse.dump"
    run(env, "pg_dump", "-Fc", "--no-owner", "-f", str(backup))
    digest = hashlib.sha256(backup.read_bytes()).digest()
    archive = folder / "restore.dump"
    shutil.copyfile(backup, archive)
    assert hashlib.sha256(archive.read_bytes()).digest() == digest
    assert "TABLE DATA" in run(env, "pg_restore", "--list", str(archive))
    print(f"pg_dump -Fc | {archive.stat().st_size:,} byte | pg_restore --list OK | SHA-256 OK", flush=True)

    started = time.monotonic()
    restored = restore_copy(env, "t30_restored", archive)
    elapsed = time.monotonic() - started
    target = sql(restored, "SELECT current_database()")
    assert target != source and sql(restored, migrations) == history
    print(f"PASS  createdb + pg_restore | {source} -> {target} | {elapsed:.3f} s", flush=True)
    recovered, after = restore_snapshot(restored)
    changed = [table for table in RESTORE_TABLES if original[table] != recovered[table]]
    if changed:
        print("Bảng không khớp:", ", ".join(changed))
    else:
        print(f"PASS  {len(recovered)} bảng khớp từng dòng | BM02 / BM03 / BM04 / BM05 = "
              + " / ".join(map(str, docs)) + f" | {sum(docs)} phiếu")
        print(f"      Nhật ký: {len(recovered['audit_events'])} | Biến động kho: {len(recovered['stock_movements'])}")
    show_restore_balances(source, before, target, after)
    ledger = len(sql(restored, LEDGER).splitlines())
    holds = len(sql(restored, HOLDS).splitlines())
    print(f"\nM7 | Dòng lệch sổ kho: {ledger} | Dòng lệch giữ chỗ với BM02 đã duyệt: {holds}", flush=True)
    assert not changed and ledger == holds == 0
    verify_release(restored)

    password = secrets.token_urlsafe(32)
    run({**restored, "APP_DB_PASSWORD": password}, "psql", "-Xq", "-v", "ON_ERROR_STOP=1",
        "-f", "../database/app-role.sql")
    app = {**restored, "ConnectionStrings__DefaultConnection":
           f"Host={restored['PGHOST']};Port={restored['PGPORT']};Database={target};Username=warehouse_app;Password={password}"}
    with server(app, folder) as url:
        old_status = exchange(url, "/auth/me", token=old)[0]
        assert old_status == 401
        fresh = login(url, app, "demo_quanly", "MANAGER")
        new_status = exchange(url, "/auth/me", token=fresh)[0]
        assert new_status == 200
        current = call(url, path, token=fresh)
        assert all(current[k] == report[k] for k in ("lines", "totals", "dataVersion"))
        assert {line["sku"]: (line["closing"], line["currentReserved"]) for line in current["lines"]} == {
            sku: values[:2] for sku, values in after.items()}
    print(f"PASS  Đã đổi khóa ký | JWT cũ: HTTP {old_status} | Đăng nhập lại: HTTP {new_status}")
    print(f"PASS  BM06 khớp {len(current['lines'])} SKU, tổng và phiên bản dữ liệu")
    print(f"Từ lúc tạo CSDL đích đến khi kiểm tra xong API: {time.monotonic() - started:.3f} s", flush=True)


def check_chain(env, folder):
    """The plan's cross-module chain (T27) from a clean opening, steps 1-7, with today's date edges in Vietnam time."""
    run(env, *APP, "--seed", "clean")
    vietnam = timezone(timedelta(hours=7))
    today = datetime.now(vietnam).date()
    with server(env, folder) as url:
        requester = login(url, env, "demo_yeucau", "REQUESTER")
        clerk = login(url, env, "demo_thukho", "CLERK")
        manager = login(url, env, "demo_quanly", "MANAGER")

        def after(step):
            on_hand, reserved = CHAIN[step]
            check_stock(url, clerk, (on_hand, reserved, on_hand - reserved, on_hand <= 3), (5, 0, 5, False))
            assert sql(env, HOLDS) == sql(env, LEDGER) == "", f"step {step}: stock does not reconcile"

        # 1. Both requests fit on their own. Needed today is the earliest date allowed, yesterday is refused.
        def request(lines, needed=today):
            return {"department": "Phòng CTSV", "receiver": "Anh Minh", "purpose": "Quà hội thảo",
                    "neededOn": needed.isoformat(), "lines": [{"sku": s, "quantity": q} for s, q in lines]}
        call(url, "/requests", "POST", requester, request([("LY-SU", 7)], today - timedelta(days=1)), 400)
        a = call(url, "/requests", "POST", requester, request([("LY-SU", 7)]), 201)
        b = call(url, "/requests", "POST", requester, request([("LY-SU", 4), ("SO-TAY", 1)]), 201)
        after(1)

        # 2. A holds 7. B no longer fits, keeps its snapshot of 10, holds nothing and is rejected with a reason.
        call(url, f"/requests/{a['id']}/approve", "POST", manager)
        path = f"/requests/{b['id']}"
        assert call(url, path + "/approve", "POST", manager, status=409)["code"] == "INSUFFICIENT_STOCK"
        waiting = call(url, path, token=manager)
        assert waiting["status"] == "PENDING"
        assert [(l["sku"], l["availableAtCreation"]) for l in waiting["lines"]] == [("LY-SU", 10), ("SO-TAY", 5)]
        assert call(url, path + "/reject", "POST", manager, {"reason": "Không đủ ly"})["status"] == "REJECTED"
        after(2)

        # 3-4. BM03 for A, handed over in Vietnam time, then sent again.
        path, handover = ready_issue(url, clerk, manager, a["id"], [("LY-SU", 7)])
        after(3)
        left_at = datetime.fromisoformat(handover["leftAt"])
        handover["leftAt"] = left_at.astimezone(vietnam).isoformat()
        issue = call(url, path + "/complete", "POST", clerk, handover)
        assert issue["status"] == "COMPLETED" and datetime.fromisoformat(issue["leftAt"]) == left_at
        assert call(url, path + "/complete", "POST", clerk, handover) == issue
        after(4)

        draft = call(url, "/stocktakes", "POST", clerk,
                     {"area": "Kho HCMUE", "participants": "Tổ kiểm kê", "skus": ["LY-SU"]}, 201)
        stale = f"/stocktakes/{draft['id']}"

        # 5. Paper says 6, 5 arrive, 4 are good and 1 is broken. Delivered today is the latest date allowed.
        supplier = call(url, "/suppliers", "POST", clerk, {"name": "Gốm sứ Minh An", "contactName": "Chị Lan"}, 201)
        body = {"supplierId": supplier["id"], "deliveredBy": "Anh Tú", "deliveredOn": today.isoformat(), "deliveryNote": "GN-01",
                "discrepancyReason": "Giao thiếu 1, nứt 1", "isolationArea": "Kệ A",
                "lines": [{"sku": "LY-SU", "documentQuantity": 6, "receivedQuantity": 5, "acceptedQuantity": 4, "damagedQuantity": 1}]}
        call(url, "/receipts", "POST", clerk, {**body, "deliveredOn": (today + timedelta(days=1)).isoformat()}, 400)
        receipt = call(url, "/receipts", "POST", clerk, body, 201)
        after(4)
        path = f"/receipts/{receipt['id']}/approve"
        assert call(url, path, "POST", manager)["status"] == "APPROVED"
        assert call(url, path, "POST", manager, status=409)["code"] == "INVALID_STATE"
        assert [(l["shortQuantity"], l["damagedQuantity"]) for l in receipt["lines"]] == [(1, 1)]
        assert sql(env, "SELECT damaged FROM items WHERE sku='LY-SU'") == "1"
        after(5)

        # Opening + accepted - issued, summed over the documents themselves, must give the balance on the shelf.
        received = [(r["code"], l["sku"], l["acceptedQuantity"]) for r in call(url, "/receipts", token=manager)
                    if r["status"] == "APPROVED" for l in r["lines"]]
        issued = [(i["code"], l["sku"], l["issuedQuantity"]) for i in call(url, "/issues", token=manager)
                  if i["status"] == "COMPLETED" for l in i["lines"]]
        assert received == [(receipt["code"], "LY-SU", 4)] and issued == [(issue["code"], "LY-SU", 7)]
        assert 10 + sum(q for _, _, q in received) - sum(q for _, _, q in issued) == CHAIN[5][0]
        print(f"PASS  T27 steps 1-5: {a['code']} approved, {b['code']} rejected, {issue['code']} -7, {receipt['code']} +4, "
              "LY-SU 10 -> 7, SO-TAY 5 -> 5", flush=True)
        for path, count in [("/requests", 2), ("/issues", 1), ("/receipts", 1)]:
            every = call(url, path, token=manager)
            assert len(every) == count, (path, every)
            for page in (1, 2, 3):
                assert call(url, f"{path}?page={page}&pageSize=1", token=manager) == {
                    "items": every[page - 1:page], "page": page, "pageSize": 1, "total": count}, (path, page)
            call(url, path + "?pageSize=101", token=manager, status=400)
        assert call(url, "/requests?page=1", token=clerk)["total"] == 1

        assert sql(env, MOVEMENTS).splitlines() == [
            "OPENING|1|LY-SU|OPENING|10|0", "OPENING|1|SO-TAY|OPENING|5|0", f"STOCK_REQUEST|{a['id']}|LY-SU|RESERVE|0|7",
            f"STOCK_ISSUE|{issue['id']}|LY-SU|ISSUE|-7|-7", f"STOCK_RECEIPT|{receipt['id']}|LY-SU|RECEIPT|4|0"]
        # 6. A draft on an older stock version must not overwrite a later receipt.
        stale_result = call(url, stale + "/submit", "POST", clerk,
                            {"lines": [{"sku": "LY-SU", "countedQuantity": 3}]}, 409)
        assert stale_result["code"] == "STOCKTAKE_STALE"

        filters = {"from": today.isoformat(), "to": today.isoformat(), "warehouse": "HCMUE"}
        report_path = f"/reports/stock?from={today}&to={today}&warehouse=HCMUE"
        before = call(url, report_path, token=manager)
        call(url, report_path, token=clerk, status=403)
        form = {"area": "Kho HCMUE", "participants": "Tổ kiểm kê", "clientRequestId": str(uuid4())}
        count = call(url, "/stocktakes", "POST", clerk, form, 201)
        assert call(url, "/stocktakes", "POST", clerk, form, 201)["id"] == count["id"]
        call(url, "/stocktakes", "POST", clerk, {**form, "area": "Khác"}, 409)
        kk = f"/stocktakes/{count['id']}"
        lines = [{"sku": "LY-SU", "countedQuantity": 6, "proposedQuantity": 6, "reason": "Vỡ 1 ly", "allLocationsCounted": True},
                 {"sku": "SO-TAY", "countedQuantity": 5}]
        body = {"proposedAction": "Điều chỉnh về số thực đếm", "lines": lines}
        call(url, kk + "/submit", "POST", clerk, body, 428, headers={})
        call(url, kk + "/submit", "POST", clerk, {"lines": [lines[0]]}, 400)
        call(url, kk + "/submit", "POST", clerk, {**body, "lines": [{**lines[0], "reason": " "}, lines[1]]}, 400)
        partial = {"sku": "LY-SU", "countedQuantity": 4, "proposedQuantity": 4, "reason": "Chỉ đếm kệ A, chưa đếm kệ B"}
        for line in [partial, {**partial, "allLocationsCounted": False}]:
            call(url, kk + "/submit", "POST", clerk, {"lines": [line, lines[1]]}, 400)
        assert call(url, kk, token=clerk) == count
        after(5)
        pending = call(url, kk + "/submit", "POST", clerk, body)
        assert pending["status"] == "PENDING"
        assert [l.get("allLocationsCounted") for l in pending["lines"]] == [True, None]
        call(url, kk + "/request-info", "POST", manager, {"reason": "Kiểm lại số ly"})
        second = call(url, kk + "/recount", "POST", clerk, {"reason": "Đếm vòng hai"})
        assert second["roundNumber"] == 2 and all(l.get("allLocationsCounted") is None for l in second["lines"])
        call(url, kk + "/submit", "POST", clerk, {"lines": [partial, lines[1]]}, 400)
        assert call(url, kk + "/submit", "POST", clerk, body)["status"] == "PENDING"
        assert sql(env, f"""SELECT after_data->>'roundNumber', after_data->'lines'->0->>'allLocationsCounted',
            actor_id, occurred_at IS NOT NULL FROM audit_events WHERE entity_type='STOCKTAKE'
            AND entity_key='{count["id"]}' AND action='SUBMIT' ORDER BY id""").splitlines() == ["1|true|2|t", "2|true|2|t"]
        print("PASS  D04 per-SKU confirmation required on both rounds, no partial writes, both snapshots retained", flush=True)
        events = call(url, "/notifications?page=1&pageSize=50", token=manager)["items"]
        assert any(e["entityType"] == "STOCKTAKE" and e["entityId"] == count["id"] and e["action"] == "SUBMIT"
                   for e in events)
        assert not any(e["entityType"] == "STOCKTAKE" for e in call(
            url, "/notifications?page=1&pageSize=50", token=requester)["items"])
        after(5)
        approved = call(url, kk + "/approve", "POST", manager)
        assert approved["status"] == "APPROVED"
        assert approved["createdById"] == call(url, "/auth/me", token=clerk)["id"]
        assert approved["reviewedById"] == approved["appliedById"] == call(url, "/auth/me", token=manager)["id"]
        mug = next(line for line in approved["lines"] if line["sku"] == "LY-SU")
        assert [mug[key] for key in ("bookQuantity", "countedQuantity", "difference", "proposedQuantity", "reason")] == [
            7, 6, -1, 6, "Vỡ 1 ly"]
        call(url, kk + "/approve", "POST", manager, status=409)
        after(6)
        assert sql(env, "SELECT sku,quantity_delta FROM stock_movements WHERE kind='ADJUSTMENT'") == "LY-SU|-1"

        # 7. Re-read the snapshot after a posting. A stale report must not be issued.
        export = {**filters, "format": "csv", "dataVersion": before["dataVersion"]}
        assert call(url, "/reports/stock/export", "POST", manager, export, 409)["code"] == "REPORT_CHANGED"
        report = call(url, report_path, token=manager)
        values = ("opening", "received", "issued", "adjustment", "closing")
        assert {row["sku"]: tuple(row[k] for k in values) for row in report["lines"]} == {
            "LY-SU": (10, 4, 7, -1, 6), "SO-TAY": (5, 0, 0, 0, 5)}
        moves = call(url, f"/reports/stock/movements?from={today}&to={today}&movementSku=LY-SU"
                          f"&dataVersion={report['dataVersion']}", token=manager)
        assert {m["sourceCode"] for m in moves if m["kind"] != "OPENING"} == {issue["code"], receipt["code"], count["code"]}
        verify_exports(url, manager, report)
        after(7)
        print(f"PASS  T24/T25/T27/T40/T48 {count['code']} round 2, LY-SU 10 + 4 - 7 - 1 = 6, SO-TAY 5", flush=True)

        backup = str(folder / "stocktake.dump")
        run(env, "pg_dump", "-Fc", "--no-owner", "-f", backup)

    # T30: exercise the multiround stocktake and report on an independently restored database.
    started = time.monotonic()
    restored = restore_copy(env, "chain_restored", backup)
    elapsed = time.monotonic() - started
    with server(restored, folder) as url:
        call(url, "/auth/me", token=manager, status=401)
        fresh = login(url, restored, "demo_quanly", "MANAGER")
        assert call(url, kk, token=fresh)["roundNumber"] == 2
        for query in ("SELECT * FROM stocktakes ORDER BY id", "SELECT * FROM stocktake_lines ORDER BY stocktake_id,sku",
                      "SELECT * FROM audit_events ORDER BY id", MOVEMENTS):
            assert sql(env, query) == sql(restored, query)
        verify_release(restored)
        assert sql(restored, LEDGER) == sql(restored, HOLDS) == ""
        result = call(url, report_path, token=fresh)
        assert all(report[k] == result[k] for k in ("lines", "totals", "dataVersion"))
        print(f"PASS  T30 {Path(backup).stat().st_size} bytes, create+restore {elapsed:.3f}s, "
              f"including BM05/BM06 checks {time.monotonic() - started:.3f}s", flush=True)


def check_ledger(env, opening):
    """Follow on-hand stock through the audit trail: every handover and receipt starts where the last one ended."""
    rows = sql(env, """
        SELECT s.sku, e.before_data->>s.sku, e.after_data->>s.sku FROM audit_events e, jsonb_object_keys(e.before_data) AS s(sku)
        WHERE (e.entity_type, e.action) IN (('STOCK_ISSUE', 'COMPLETE'), ('STOCK_RECEIPT', 'APPROVE')) ORDER BY e.id""")
    balance = dict(opening)
    for sku, before, after in (row.split("|") for row in rows.splitlines()):
        assert balance[sku] == int(before), f"{sku}: audit jumps from {balance[sku]} to {before}"
        balance[sku] = int(after)
    # Same rows as the plan's read-only diagnosis: shelf against the trail, held stock against approved BM02.
    shelf = sql(env, """
        SELECT i.sku, i.on_hand, i.reserved = COALESCE((SELECT sum(l.quantity) FROM stock_request_lines l
            JOIN stock_requests r ON r.id = l.request_id WHERE r.status = 'APPROVED' AND l.sku = i.sku), 0)
            AND i.reserved BETWEEN 0 AND i.on_hand AND i.damaged >= 0 FROM items i ORDER BY i.sku""")
    assert shelf.splitlines() == [f"{sku}|{on_hand}|t" for sku, on_hand in sorted(balance.items())]
    assert sql(env, """SELECT entity_type, entity_key FROM audit_events WHERE action IN ('COMPLETE', 'APPROVE', 'REJECT')
        AND entity_type <> 'ITEM' GROUP BY 1, 2, action HAVING count(*) > 1""") == "", "a decision was recorded twice"
    return balance


def check_release(env, folder):
    """W6: many clients on the same SKUs, doubled sends, then the same work resumed on a restored copy (T21, T30, T34)."""
    run(env, *APP, "--seed", "clean")
    opening = {"LY-SU": 10, "SO-TAY": 5}
    today = datetime.now(timezone(timedelta(hours=7))).date().isoformat()

    def request(url, token, sku, quantity):
        body = {"department": "Phòng CTSV", "receiver": "Anh Minh", "purpose": "Quà", "neededOn": today,
                "lines": [{"sku": sku, "quantity": quantity}]}
        return call(url, "/requests", "POST", token, body, 201)["id"]

    def receipt_body(supplier, *lines):
        return {"supplierId": supplier, "deliveredBy": "Anh Tú", "deliveredOn": today, "deliveryNote": "GN-01",
                "discrepancyReason": "Có hàng lỗi", "isolationArea": "Kệ A",
                "lines": [{"sku": sku, "documentQuantity": good + bad, "receivedQuantity": good + bad,
                           "acceptedQuantity": good, "damagedQuantity": bad} for sku, good, bad in lines]}

    def documents(url, token):
        return {path: call(url, path, token=token) for path in ("/requests", "/issues", "/receipts", "/suppliers", "/inventory")}

    history = lambda env, receipt_id: sql(env, "SELECT action, old_status, new_status, reason FROM audit_events "
                                          f"WHERE entity_type='STOCK_RECEIPT' AND entity_key='{receipt_id}' ORDER BY id").splitlines()

    with server(env, folder) as url:
        requester = login(url, env, "demo_yeucau", "REQUESTER")
        clerk = login(url, env, "demo_thukho", "CLERK")
        manager = login(url, env, "demo_quanly", "MANAGER")
        supplier = call(url, "/suppliers", "POST", clerk, {"name": "Gốm sứ Minh An", "contactName": "Chị Lan"}, 201)["id"]
        receipt = lambda *lines: call(url, "/receipts", "POST", clerk, receipt_body(supplier, *lines), 201)["id"]

        # Eight approvals of 2 mugs at once against 10 mugs: exactly five fit.
        wanted = [request(url, requester, "LY-SU", 2) for _ in range(8)]
        replies = race(url, *[(f"/requests/{r}/approve", manager, None) for r in wanted])
        assert sorted(status for status, _ in replies) == [200] * 5 + [409] * 3
        assert {reply["code"] for status, reply in replies if status == 409} == {"INSUFFICIENT_STOCK"}
        check_stock(url, clerk, (10, 10, 0, False), (5, 0, 5, False))
        print("PASS  W6 eight approvals at once over 10 mugs: five hold 2 each, three are refused", flush=True)

        # Five handovers and three receipts, every one sent twice, all at the same moment.
        handovers = [ready_issue(url, clerk, manager, r, [("LY-SU", 2)])
                     for r, (status, _) in zip(wanted, replies) if status == 200]
        incoming = [receipt(("LY-SU", 4, 1)), receipt(("SO-TAY", 2, 0), ("LY-SU", 3, 0)), receipt(("LY-SU", 0, 2))]
        posts = [(path + "/complete", clerk, body) for path, body in handovers]
        posts += [(f"/receipts/{r}/approve", manager, None) for r in incoming]
        replies = race(url, *posts, *posts)
        for (path, _, _), first, second in zip(posts, replies, replies[len(posts):]):
            if path.startswith("/issues"):
                assert first == second and first[0] == 200 and first[1]["status"] == "COMPLETED", path
            else:
                assert sorted([first[0], second[0]]) == [200, 412], path
        assert check_ledger(env, opening) == {"LY-SU": 10 - 5 * 2 + 4 + 3, "SO-TAY": 5 + 2}
        assert sql(env, "SELECT damaged FROM items ORDER BY sku").split() == ["3", "0"]
        print("PASS  W6 five handovers and three receipts, each sent twice at once: every one counts once, no stale balance", flush=True)

        # Two decisions on one receipt, then two resubmissions of one returned receipt.
        contested = f"/receipts/{receipt(('SO-TAY', 1, 0))}"
        replies = race(url, (contested + "/approve", manager, None), (contested + "/reject", manager, {"reason": "Sai chứng từ"}))
        assert sorted(status for status, _ in replies) == [200, 412]
        books = 7 + (replies[0][0] == 200)
        returned = receipt(("SO-TAY", 9, 0))
        call(url, f"/receipts/{returned}/request-info", "POST", manager, {"reason": "Đếm lại"})
        fixed = receipt_body(supplier, ("LY-SU", 1, 0))
        replies = race(url, *[(f"/receipts/{returned}/resubmit", clerk, fixed)] * 2)
        assert sorted(status for status, _ in replies) == [200, 412]
        assert history(env, returned) == ["CREATE||PENDING|", "REQUEST_INFO|PENDING|NEEDS_INFO|Đếm lại", "RESUBMIT|NEEDS_INFO|PENDING|"]
        # The version the manager sent back is still readable after the clerk replaced its lines.
        assert sql(env, """SELECT before_data->'lines'->0->>'sku', before_data->'lines'->0->>'acceptedQuantity',
            after_data->'lines'->0->>'sku', after_data->'lines'->0->>'acceptedQuantity', jsonb_array_length(after_data->'lines')
            FROM audit_events WHERE entity_type='STOCK_RECEIPT' AND action='RESUBMIT'""") == "SO-TAY|9|LY-SU|1|1"
        assert check_ledger(env, opening) == {"LY-SU": 7, "SO-TAY": books}
        print("PASS  W6 one decision and one resubmission win each race, the returned version stays in the history", flush=True)

        # Back up with work in progress: a BM03 ready to leave, a BM02 with no BM03 and a BM04 waiting.
        ready_request, open_request = request(url, requester, "SO-TAY", 2), request(url, requester, "LY-SU", 1)
        for r in (ready_request, open_request):
            call(url, f"/requests/{r}/approve", "POST", manager)
        ready_path, ready_body = ready_issue(url, clerk, manager, ready_request, [("SO-TAY", 2)])
        before = documents(url, manager)
        trail = sql(env, "SELECT * FROM audit_events ORDER BY id")
        backup = str(folder / "release.dump")
        run(env, "pg_dump", "-Fc", "--no-owner", "-f", backup)

    restored = restore_copy(env, "release_restored", backup)
    with server(restored, folder) as url:
        for old in (requester, clerk, manager):
            call(url, "/auth/me", token=old, status=401)
        clerk = login(url, restored, "demo_thukho", "CLERK")
        manager = login(url, restored, "demo_quanly", "MANAGER")
        assert documents(url, manager) == before
        assert sql(restored, "SELECT * FROM audit_events ORDER BY id") == trail
        # Clients resend what they had already finished before the backup.
        path, body = handovers[0]
        assert call(url, path + "/complete", "POST", clerk, body)["status"] == "COMPLETED"
        assert call(url, f"/receipts/{incoming[0]}/approve", "POST", manager, status=409)["code"] == "INVALID_STATE"
        assert documents(url, manager) == before
        # The unfinished work carries on, new documents take fresh codes.
        replies = race(url, *[(ready_path + "/complete", clerk, ready_body)] * 2)
        assert [status for status, _ in replies] == [200, 200]
        call(url, f"/receipts/{returned}/approve", "POST", manager)
        path, body = ready_issue(url, clerk, manager, open_request, [("LY-SU", 1)])
        call(url, path + "/complete", "POST", clerk, body)
        assert path not in {f"/issues/{issue['id']}" for issue in before["/issues"]}
        assert check_ledger(restored, opening) == {"LY-SU": 7 + 1 - 1, "SO-TAY": books - 2}
    assert check_ledger(env, opening) == {"LY-SU": 7, "SO-TAY": books}, "the original database changed"
    print("PASS  W6/T30 restored copy matches document by document, refuses old tokens, repeats nothing and finishes the open work", flush=True)


def check_versions(env, folder):
    """Shared rules of BM02-BM04: T42 creation key, T45 If-Match, T41 names kept on BM02, its decision history and stock_version."""
    run(env, *APP, "--seed", "clean")
    today = datetime.now(timezone(timedelta(hours=7))).date().isoformat()
    count = lambda table: int(sql(env, f"SELECT count(*) FROM {table}"))
    stock_versions = lambda: dict(row.split("|") for row in sql(env, "SELECT sku, stock_version FROM items").splitlines())
    history = lambda key: sql(env, "SELECT action,old_status,new_status,actor_id,reason FROM audit_events "
                              f"WHERE entity_type='STOCK_REQUEST' AND entity_key='{key}' ORDER BY id").splitlines()
    with server(env, folder) as url:
        requester = login(url, env, "demo_yeucau", "REQUESTER")
        clerk = login(url, env, "demo_thukho", "CLERK")
        manager = login(url, env, "demo_quanly", "MANAGER")
        requester_id, clerk_id, manager_id = (call(url, "/auth/me", token=t)["id"] for t in (requester, clerk, manager))
        supplier = call(url, "/suppliers", "POST", clerk, {"name": "Gốm sứ Minh An", "contactName": "Chị Lan"}, 201)["id"]
        request = {"department": "Phòng CTSV", "receiver": "Anh Minh", "purpose": "Quà", "neededOn": today,
                   "lines": [{"sku": "LY-SU", "quantity": 2}]}
        receipt = {"supplierId": supplier, "deliveredBy": "Anh Tú", "deliveredOn": today, "deliveryNote": "GN-01",
                   "lines": [{"sku": "LY-SU", "documentQuantity": 1, "receivedQuantity": 1, "acceptedQuantity": 1, "damagedQuantity": 0}]}

        # T42: three identical sends at once make one document; the key keeps answering after the document has moved on.
        for path, table, token, body in [("/requests", "stock_requests", requester, request), ("/receipts", "stock_receipts", clerk, receipt)]:
            for bad in [None, "", "khong-phai-uuid", "00000000-0000-0000-0000-000000000000"]:
                call(url, path, "POST", token, {**body, "clientRequestId": bad}, 400)
            keyed = {**body, "clientRequestId": str(uuid4())}
            replies = race(url, *[(path, token, keyed)] * 3)
            assert [status for status, _ in replies] == [201] * 3 and replies[0][1] == replies[1][1] == replies[2][1], path
            document = replies[0][1]
            assert count(table) == 1 and document["version"] == 1
            call(url, f"{path}/{document['id']}/reject", "POST", manager, {"reason": "Sai mẫu"})
            again = call(url, path, "POST", token, keyed, 201)
            assert (again["id"], again["status"], again["version"]) == (document["id"], "REJECTED", 2)
            changed = {**keyed, "lines": [{**body["lines"][0], "sku": "SO-TAY"}]}
            assert call(url, path, "POST", token, changed, 409)["code"] == "REQUEST_KEY_REUSED"
            assert count(table) == 1
        assert history(1) == [f"CREATE||PENDING|{requester_id}|", f"REJECT|PENDING|REJECTED|{manager_id}|Sai mẫu"]

        first, second = (call(url, "/requests", "POST", requester, request, 201)["id"] for _ in range(2))

        # T45: no version, an old version, then the right version while the shelf has changed underneath.
        path = f"/requests/{first}"
        status, seen, headers = exchange(url, path, token=manager)
        assert (status, headers["ETag"], seen["version"]) == (200, '"1"', 1)
        assert call(url, path + "/approve", "POST", manager, status=428, headers={})["code"] == "PRECONDITION_REQUIRED"
        for stale in ['"0"', '"2"', "1", "*", 'W/"1"']:
            assert call(url, path + "/approve", "POST", manager, status=412, headers={"If-Match": stale})["code"] == "VERSION_CONFLICT"
        call(url, path + "/approve", "POST", clerk, status=403, headers={})
        sql(env, "UPDATE items SET on_hand=1 WHERE sku='LY-SU'")
        assert call(url, path + "/approve", "POST", manager, status=409, headers={"If-Match": '"1"'})["code"] == "INSUFFICIENT_STOCK"
        sql(env, "UPDATE items SET on_hand=10 WHERE sku='LY-SU'")
        assert call(url, path, token=manager) == seen
        before = stock_versions()
        status, approved, headers = exchange(url, path + "/approve", "POST", manager, headers={"If-Match": '"1"'})
        assert (status, headers["ETag"], approved["version"], approved["status"]) == (200, '"2"', 2, "APPROVED")
        assert call(url, path + "/approve", "POST", manager, status=412, headers={"If-Match": '"1"'})["code"] == "VERSION_CONFLICT"
        assert call(url, path + "/approve", "POST", manager, status=409, headers={"If-Match": '"2"'})["code"] == "INVALID_STATE"
        assert int(stock_versions()["LY-SU"]) == int(before["LY-SU"]) + 1 and stock_versions()["SO-TAY"] == before["SO-TAY"]

        # BM03 follows the same rules; one key cannot serve two requests, a new key cannot make a second BM03.
        call(url, f"/requests/{second}/approve", "POST", manager)
        prepared = {"preparedInFull": True, "lines": [{"sku": "LY-SU", "preparedQuantity": 2}], "clientRequestId": str(uuid4())}
        replies = race(url, *[(path + "/issues", clerk, prepared)] * 3)
        assert [status for status, _ in replies] == [201] * 3 and replies[0][1] == replies[1][1] == replies[2][1]
        assert call(url, f"/requests/{second}/issues", "POST", clerk, prepared, 409)["code"] == "REQUEST_KEY_REUSED"
        assert call(url, path + "/issues", "POST", clerk, {**prepared, "clientRequestId": str(uuid4())}, 409)["code"] == "ISSUE_ALREADY_EXISTS"
        call(url, path + "/issues", "POST", clerk, {**prepared, "clientRequestId": None}, 400)
        assert count("stock_issues") == 1
        issue = f"/issues/{replies[0][1]['id']}"
        incoming = f"/receipts/{call(url, '/receipts', 'POST', clerk, receipt, 201)['id']}"
        reason = {"reason": "Thiếu ảnh"}
        note = {"contactName": "Chị Lan", "occurredAt": datetime.now(timezone.utc).isoformat(), "outcome": "Đủ", "actionTaken": "Không"}
        handover = {"deliveredInFull": True, "signedReceipt": True, "conditionNote": "Tốt", "lines": [{"sku": "LY-SU", "issuedQuantity": 2}]}
        version = 1
        for document, command, token, body in [
                (issue, "request-info", manager, reason), (issue, "resubmit", clerk, prepared), (issue, "approve", manager, None),
                (issue, "complete", clerk, handover), (incoming, "reconcile", clerk, note), (incoming, "request-info", manager, reason),
                (incoming, "resubmit", clerk, receipt), (incoming, "approve", manager, None)]:
            version = 1 if (document, command) == (incoming, "reconcile") else version
            if command == "complete":
                body["leftAt"] = datetime.now(timezone.utc).isoformat()
            target = f"{document}/{command}"
            assert call(url, target, "POST", token, body, 428, headers={})["code"] == "PRECONDITION_REQUIRED", target
            assert call(url, target, "POST", token, body, 412, headers={"If-Match": f'"{version + 1}"'})["code"] == "VERSION_CONFLICT", target
            status, reply, headers = exchange(url, target, "POST", token, body, {"If-Match": f'"{version}"'})
            version += 1
            assert (status, reply["version"], headers["ETag"]) == (200, version, f'"{version}"'), target
        for document in (issue, incoming):
            assert call(url, document + "/reject", "POST", manager, reason, 428, headers={})["code"] == "PRECONDITION_REQUIRED"
        # A handover repeated with the version from before it was recorded is answered, not refused.
        assert call(url, issue + "/complete", "POST", clerk, handover, headers={"If-Match": '"4"'})["status"] == "COMPLETED"
        assert call(url, path, token=manager)["version"] == 3
        assert history(first) == [f"CREATE||PENDING|{requester_id}|", f"APPROVE|PENDING|APPROVED|{manager_id}|",
                                  f"COMPLETE|APPROVED|COMPLETED|{clerk_id}|"]
        # Two approvals, one handover and one receipt moved the mugs; a rename does not count.
        assert int(stock_versions()["LY-SU"]) == int(before["LY-SU"]) + 4
        old = call(url, path, token=requester)["lines"]
        item = call(url, "/inventory?query=LY-SU", token=clerk)[0]
        call(url, "/items/LY-SU", "PUT", clerk, {"name": "Ly sứ mới", "categoryId": item["categoryId"], "unit": "Hộp",
                                               "minimumStock": 3, "reason": "Đổi tên"})
        assert old == call(url, path, token=requester)["lines"] and (old[0]["name"], old[0]["unit"]) == ("Ly sứ HCMUE", "Cái")
        assert int(stock_versions()["LY-SU"]) == int(before["LY-SU"]) + 4
    rejected(env, f"UPDATE stock_requests SET client_request_id=(SELECT client_request_id FROM stock_requests WHERE id=1) WHERE id={first}", "23505")
    rejected(env, "UPDATE stock_requests SET status='NEEDS_INFO', rejection_reason=' ' WHERE id=1", "23514")
    rejected(env, "UPDATE stock_requests SET status='CANCELLED' WHERE id=1", "23514")
    sql(env, "UPDATE stock_requests SET status='NEEDS_INFO', rejection_reason='Bổ sung' WHERE id=1")
    print("PASS  T42 one key makes one BM02, BM03 or BM04 even when sent three times at once, reuse with other content is refused", flush=True)
    print("PASS  T45 every decision needs the current version, stock is checked again under lock, BM02 keeps its history and item names", flush=True)


def check_upgrade(env, folder):
    """T30: a database from before these migrations keeps every document and carries on from where it stood."""
    run(env, *APP, "--seed", "issue-fixture")
    migrate(env, "AddItemCatalogAndReceipts")
    sql(env, """BEGIN;
        INSERT INTO stock_requests(requester_id,created_by_id,created_at,department,receiver,purpose,needed_on)
            SELECT requester_id,created_by_id,created_at,department,receiver,'Phiếu cũ',needed_on FROM stock_requests;
        INSERT INTO stock_request_lines SELECT 2, sku, 1, 3 FROM items;
        INSERT INTO stock_issues(request_id,created_by_id,created_at,status,approved_by_id,approved_at)
            SELECT 1, 2, created_at, 'READY', 3, created_at FROM stock_requests WHERE id=1;
        INSERT INTO stock_issue_lines SELECT 1, sku, 7, 0 FROM items WHERE sku='LY-SU';
        INSERT INTO stock_receipts(supplier_name,delivery_note,created_by_id,created_at) VALUES ('NCC cũ', 'GN-00', 2, now());
        INSERT INTO stock_receipt_lines(receipt_id,sku,document_quantity,received_quantity,accepted_quantity,damaged_quantity)
            SELECT 1, sku, 2, 2, 2, 0 FROM items WHERE sku='SO-TAY';
        COMMIT""")
    tables = ["users", "warehouse_clerks", "warehouse_managers", "categories", "items", "stock_requests", "stock_request_lines",
              "stock_issues", "stock_issue_lines", "stock_receipts", "stock_receipt_lines"]
    columns = {t: sql(env, f"SELECT string_agg(quote_ident(attname), ',' ORDER BY attnum) FROM pg_attribute "
                           f"WHERE attrelid='{t}'::regclass AND attnum > 0 AND NOT attisdropped") for t in tables}
    rows = lambda: {t: sql(env, f"SELECT {columns[t]} FROM {t} ORDER BY 1, 2") for t in tables}
    before = rows()
    sql(env, "UPDATE items SET reserved=1 WHERE sku='SO-TAY'")
    try:
        migrate(env)
    except RuntimeError as error:
        assert "SO-TAY" in str(error), error
    else:
        raise AssertionError("the books were opened on held stock that has no request")
    sql(env, "UPDATE items SET reserved=0 WHERE sku='SO-TAY'")
    migrate(env, "AddStockMovements")
    # D04: a real pre-upgrade row cannot be counted as having confirmed all locations.
    sql(env, """INSERT INTO stocktakes(created_at,created_by_id,area,counted_at,participants,status)
                VALUES (now(),2,'Kệ A',now(),'Tổ kiểm kê','PENDING');
                INSERT INTO stocktake_lines(stocktake_id,sku,item_name,unit,book_quantity,stock_version,
                                            counted_quantity,proposed_quantity,reason)
                SELECT 1,sku,name,unit,on_hand,stock_version,4,4,'Thiếu một' FROM items WHERE sku='SO-TAY'""")
    migrate(env)
    assert sql(env, MOVEMENTS).splitlines() == ["OPENING|1|LY-SU|OPENING|10|7", "OPENING|1|SO-TAY|OPENING|5|0"]
    assert sql(env, LEDGER) == ""
    assert rows() == before, "the upgrade changed an old document"
    assert sql(env, "SELECT request_id,sku,item_name,unit FROM stock_request_lines ORDER BY 1,2").splitlines() == [
        "1|LY-SU|Ly sứ HCMUE|Cái", "2|LY-SU|Ly sứ HCMUE|Cái", "2|SO-TAY|Sổ tay HCMUE|Quyển"]
    assert sql(env, """SELECT version, client_request_id FROM stock_requests UNION ALL SELECT version, client_request_id FROM stock_issues
        UNION ALL SELECT version, client_request_id FROM stock_receipts""").splitlines() == ["1|"] * 4
    with server(env, folder) as url:
        clerk = login(url, env, "demo_thukho", "CLERK")
        manager = login(url, env, "demo_quanly", "MANAGER")
        legacy = call(url, "/stocktakes/1", token=manager)
        assert legacy["status"] == "PENDING" and legacy["lines"][0].get("allLocationsCounted") is None
        assert re.search(r"pending_stocktakes_to_recount\s+-+\s+1\b", verify_release(env))
        assert call(url, "/stocktakes/1/approve", "POST", manager, status=409)["code"] == "INVALID_STATE"
        assert call(url, "/stocktakes/1", token=manager) == legacy
        assert sql(env, "SELECT count(*) FROM stock_movements WHERE kind='ADJUSTMENT'") == "0"
        call(url, "/stocktakes/1/request-info", "POST", manager, {"reason": "Cần đếm đủ các vị trí"})
        call(url, "/stocktakes/1/recount", "POST", clerk, {"reason": "Đếm cả kho"})
        matched = call(url, "/stocktakes/1/submit", "POST", clerk, {"lines": [{"sku": "SO-TAY", "countedQuantity": 5}]})
        assert matched["status"] == "CLOSED" and matched["roundNumber"] == 2
        assert re.search(r"pending_stocktakes_to_recount\s+-+\s+0\b", verify_release(env))
        print("PASS  D04 legacy pending blocked, returned for recount, matched count closed", flush=True)
        handover = {"deliveredInFull": True, "signedReceipt": True, "conditionNote": "Tốt", "lines": [{"sku": "LY-SU", "issuedQuantity": 7}],
                    "leftAt": call(url, "/issues/1", token=clerk)["approvedAt"]}
        assert call(url, "/issues/1/complete", "POST", clerk, handover)["status"] == "COMPLETED"
        assert call(url, "/receipts/1/approve", "POST", manager)["status"] == "APPROVED"
        assert call(url, "/requests/2/approve", "POST", manager)["status"] == "APPROVED"
        check_stock(url, clerk, (3, 1, 2, True), (7, 1, 6, False))
    print("PASS  T30 an older database upgrades without losing a document, its open BM02, BM03 and BM04 can be finished", flush=True)


def check_history(env, folder):
    """M5 and M6 tables refuse impossible rows, T48 audit trail for managers and notifications by current rights."""
    run(env, *APP, "--seed", "clean")
    key = uuid4()
    stocktake = f"INSERT INTO stocktakes(created_at,created_by_id,area,counted_at,participants,client_request_id) VALUES (now(),2,'Kho qua',now(),'To 1','{key}')"
    line = "INSERT INTO stocktake_lines(stocktake_id,sku,item_name,unit,book_quantity,stock_version,counted_quantity) VALUES "
    sql(env, stocktake)
    sql(env, line + "(1,'LY-SU','Ly','Cai',10,0,0), (1,'SO-TAY','So tay','Quyen',5,0,NULL)")
    assert sql(env, "SELECT status, version, round_number FROM stocktakes") == "COUNTING|1|1"
    assert sql(env, "SELECT sku, counted_quantity, difference FROM stocktake_lines ORDER BY sku").splitlines() == ["LY-SU|0|-10", "SO-TAY||"]
    rejected(env, stocktake, "23505")
    rejected(env, line + "(1,'LY-SU','Ly','Cai',10,0,0)", "23505")
    rejected(env, line + "(1,'KHONG-CO','La','Cai',10,0,0)", "23503")
    for change in ["book_quantity=-1", "counted_quantity=-1", "proposed_quantity=-1"]:
        rejected(env, f"UPDATE stocktake_lines SET {change} WHERE sku='LY-SU'", "23514")
    rejected(env, "UPDATE stocktake_lines SET difference=0", "428C9")
    for change in ["status='OPEN'", "reviewed_by_id=2", "round_number=0", "status='NEEDS_INFO', rejection_reason=' '", "status='REJECTED'"]:
        rejected(env, "UPDATE stocktakes SET " + change, "23514")
    sql(env, "UPDATE stocktakes SET status='CLOSED'")

    movement = """INSERT INTO stock_movements(audit_event_id,source_type,source_id,sku,kind,quantity_delta,reserved_delta,posted_at,actor_id)
        SELECT id,'{}',{},'LY-SU',{},occurred_at,actor_id FROM audit_events WHERE action='OPENING'"""
    for values in ["'RESERVE',1,1", "'RESERVE',0,-1", "'RELEASE',0,1", "'ISSUE',-2,-1", "'ISSUE',2,2", "'RECEIPT',0,0", "'RECEIPT',1,1",
                   "'ADJUSTMENT',0,0", "'ADJUSTMENT',1,1", "'OPENING',1,2", "'OPENING',-1,0", "'TRANSFER',1,0"]:
        rejected(env, movement.format("STOCK_RECEIPT", 99, values), "23514")
    rejected(env, movement.format("OPENING", 1, "'OPENING',10,0"), "23505")
    print("PASS  M5/M6 stocktake keeps 0 apart from not counted, movements refuse wrong signs and a second posting", flush=True)

    with server(env, folder) as url:
        requester = login(url, env, "demo_yeucau", "REQUESTER")
        clerk = login(url, env, "demo_thukho", "CLERK")
        manager = login(url, env, "demo_quanly", "MANAGER")
        category = call(url, "/categories", token=clerk)[0]["id"]
        call(url, "/items", "POST", clerk, {"sku": "MOI", "name": "Mới", "categoryId": category, "unit": "Cái", "minimumStock": 0, "reason": "Mẫu mới"}, 201)
        sql(env, line + "(1,'MOI','Moi','Cai',0,0,0)")
        assert call(url, "/items/MOI", "DELETE", manager)["isActive"] is False

        other = {"username": "ban.khac", "fullName": "Bạn khác", "department": "Đoàn trường", "role": "REQUESTER", "initialPassword": secrets.token_urlsafe(12)}
        call(url, "/users", "POST", manager, other, 201)
        other_token = call(url, "/auth/login", "POST", body={"username": "ban.khac", "password": other["initialPassword"]})["accessToken"]
        tomorrow = (datetime.now(timezone(timedelta(hours=7))) + timedelta(days=1)).date().isoformat()
        ask = lambda token: call(url, "/requests", "POST", token, {"department": "CTSV", "receiver": "Anh Minh", "purpose": "Quà", "neededOn": tomorrow,
                                                                   "lines": [{"sku": "LY-SU", "quantity": 1}]}, 201)["id"]
        refused, granted, foreign = ask(requester), ask(requester), ask(other_token)
        call(url, f"/requests/{refused}/reject", "POST", manager, {"reason": "Thiếu danh sách khách"})
        call(url, f"/requests/{granted}/approve", "POST", manager)
        call(url, f"/requests/{granted}/issues", "POST", clerk, {"preparedInFull": True, "lines": [{"sku": "LY-SU", "preparedQuantity": 1}]}, 201)

        news = lambda token, query="": [(n["entityType"], n["entityId"], n["action"], n["status"]) for n in call(url, "/notifications" + query, token=token)["items"]]
        BM02, BM03 = "STOCK_REQUEST", "STOCK_ISSUE"
        mine = [(BM02, granted, "APPROVE", "APPROVED"), (BM02, refused, "REJECT", "REJECTED")]
        assert news(requester) == mine and news(other_token) == []
        assert news(clerk) == [(BM02, granted, "APPROVE", "APPROVED"), (BM02, granted, "CREATE", "PENDING")]
        assert news(manager) == [(BM03, 1, "CREATE", "PENDING")] + [(BM02, i, "CREATE", "PENDING") for i in (foreign, granted, refused)]
        first = call(url, "/notifications?pageSize=1", token=requester)
        assert (first["page"], first["pageSize"], first["total"]) == (1, 1, 2)
        assert set(first["items"][0]) == {"id", "entityType", "entityId", "action", "status", "reason", "occurredAt"}
        assert news(requester, "?page=2&pageSize=1") == mine[1:]
        assert news(requester, "?since=" + quote(first["items"][0]["occurredAt"])) == []
        rejection = call(url, "/notifications?page=2&pageSize=1", token=requester)["items"][0]
        assert rejection["reason"] == "Thiếu danh sách khách" and news(requester, "?since=" + quote(rejection["occurredAt"])) == mine[:1]

        # T48: the same person as a clerk no longer sees the refused request, neither here nor through its link.
        me = call(url, "/auth/me", token=requester)["id"]
        call(url, f"/users/{me}", "PUT", manager, {"username": "demo_yeucau", "fullName": "Người yêu cầu", "department": "Kho", "role": "CLERK",
                                                   "roleProfile": {"area": "Kho quà", "shift": "Ngày"}})
        call(url, "/notifications", token=requester, status=401)
        requester = login(url, env, "demo_yeucau", "CLERK")
        assert news(requester) == [(BM03, 1, "CREATE", "PENDING"), (BM02, granted, "APPROVE", "APPROVED")]
        call(url, f"/requests/{refused}", token=requester, status=404)

        for token in (requester, clerk, other_token):
            call(url, "/audit-events", token=token, status=403)
        trail = lambda query: call(url, "/audit-events" + query, token=manager)
        events = trail(f"?entityType=STOCK_REQUEST&entityKey={refused}")["items"]
        assert [(e["action"], e["oldStatus"], e["newStatus"], e["reason"], e["actorName"]) for e in events] == [
            ("REJECT", "PENDING", "REJECTED", "Thiếu danh sách khách", "Quản lý"), ("CREATE", None, "PENDING", None, "Người yêu cầu")]
        assert set(events[0]) == {"id", "entityType", "entityKey", "action", "actorId", "actorName", "occurredAt", "oldStatus", "newStatus", "reason", "before", "after"}
        role = trail(f"?entityType=USER&entityKey={me}")["items"][0]
        assert (role["before"]["role"], role["after"]["role"]) == ("REQUESTER", "CLERK")
        assert [e["entityKey"] for e in trail("?action=OPENING")["items"]] == ["1"]
        everything = trail("?pageSize=100")
        assert everything["total"] == len(everything["items"]) == int(sql(env, "SELECT count(*) FROM audit_events"))
        assert "fingerprint" not in json.dumps(everything) and "assword" not in json.dumps(everything)
        # Days start at midnight in Vietnam, 17:00 UTC the day before.
        sql(env, f"UPDATE audit_events SET occurred_at='2026-01-01T16:59:59Z' WHERE id={events[1]['id']}; UPDATE audit_events SET occurred_at='2026-01-01T17:00:00Z' WHERE id={events[0]['id']}")
        assert [e["action"] for e in trail("?from=2026-01-02&to=2026-01-02")["items"]] == ["REJECT"]
        assert [e["action"] for e in trail("?to=2026-01-01")["items"]] == ["CREATE"]
        assert trail("?from=" + tomorrow)["items"] == []
        call(url, "/audit-events?from=2026-01-02&to=2026-01-01", token=manager, status=400)
    print("PASS  T48 each role is told only about documents it may open now, the audit trail is for managers and hides nothing secret", flush=True)


def check_deploy(env, folder):
    """A production database: reviewed SQL script, one-time first manager, and an app role that cannot rewrite history."""
    script = str(folder / "migration.sql")
    run(env, "dotnet", "ef", "migrations", "script", "--idempotent", "--output", script, "--configuration", "Release", "--no-build")
    for _ in range(2):
        run(env, "psql", "-Xq", "-v", "ON_ERROR_STOP=1", "-f", script)
    assert sql(env, "SELECT count(*) FROM users") == "0"

    password, app_password = secrets.token_urlsafe(12), secrets.token_urlsafe(24)
    first = {**{k: v for k, v in env.items() if k != "Demo__Password"}, "Bootstrap__Username": "truong.kho", "Bootstrap__FullName": "Truong Kho",
             "Bootstrap__Password": password}
    bootstrap = lambda env: subprocess.run(APP + ["--bootstrap-manager"], cwd=BACKEND, env=env, timeout=60, **CAPTURE)
    for missing in ["Bootstrap__Username", "Bootstrap__FullName", "Bootstrap__Password"]:
        assert bootstrap({**first, missing: ""}).returncode != 0, missing
    assert sql(env, "SELECT count(*) FROM users") == "0"
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(bootstrap, [first, {**first, "Bootstrap__Username": "nguoi.khac"}]))
    assert sorted(r.returncode != 0 for r in results) == [False, True], [r.stderr for r in results]
    assert all(password not in r.stdout + r.stderr for r in results)
    name = sql(env, "SELECT username FROM users JOIN warehouse_managers USING (id)")
    assert sql(env, "SELECT entity_type, action, actor_id = (SELECT id FROM users) FROM audit_events ORDER BY id").splitlines() == [
        "USER|BOOTSTRAP|t", "OPENING|OPENING|t"]
    assert bootstrap({**first, "Bootstrap__Username": "lan.hai"}).returncode != 0 and sql(env, "SELECT count(*) FROM users") == "1"

    grants = ["psql", "-Xq", "-v", "ON_ERROR_STOP=1", "-f", "../database/app-role.sql"]
    for _ in range(2):
        run({**env, "APP_DB_PASSWORD": app_password}, *grants)
    app = {**env, "PGUSER": "warehouse_app"}
    app["ConnectionStrings__DefaultConnection"] = env["ConnectionStrings__DefaultConnection"].replace(f"Username={env['PGUSER']}", "Username=warehouse_app")
    for forbidden in ["UPDATE audit_events SET reason='x'", "DELETE FROM audit_events", "UPDATE stock_movements SET quantity_delta=1", "DELETE FROM stock_movements",
                      "TRUNCATE items", "CREATE TABLE extra(id int)", 'SELECT * FROM "__EFMigrationsHistory"']:
        rejected(app, forbidden, "42501")

    # From an empty warehouse to a handover, every table written through that role.
    with server(app, folder) as url:
        sign_in = lambda user, secret: call(url, "/auth/login", "POST", body={"username": user, "password": secret})["accessToken"]
        manager = sign_in(name, password)
        # A new empty warehouse has a real opening date, even with no OPENING movement.
        day = datetime.now(timezone(timedelta(hours=7))).date()
        report = f"/reports/stock?from={day}&to={day}"
        assert call(url, report, token=manager)["lines"] == []
        # A missing or ambiguous audit marker must not silently become an empty opening.
        sql(env, "UPDATE audit_events SET entity_key='2' WHERE entity_type='OPENING'")
        assert call(url, report, token=manager, status=409)["code"] == "INVALID_STATE"
        sql(env, "UPDATE audit_events SET entity_key='1' WHERE entity_type='OPENING'")
        duplicate = int(sql(env, """INSERT INTO audit_events (entity_type, entity_key, action, actor_id, occurred_at)
            SELECT entity_type, entity_key, action, actor_id, occurred_at FROM audit_events
            WHERE entity_type='OPENING' RETURNING id"""))
        assert call(url, report, token=manager, status=409)["code"] == "INVALID_STATE"
        try:
            verify_release(env)
        except RuntimeError as error:
            assert "Expected one warehouse opening event" in str(error)
        else:
            raise AssertionError("Release check accepted two opening events")
        sql(env, f"DELETE FROM audit_events WHERE id={duplicate}")
        call(url, f"/reports/stock?from={day - timedelta(days=1)}&to={day}", token=manager, status=400)
        people = {}
        for user, role, profile in [("tu.clerk", "REQUESTER", None), ("minh.req", "REQUESTER", None)]:
            people[user] = call(url, "/users", "POST", manager, {"username": user, "fullName": user, "department": "Kho", "role": role, "initialPassword": password}, 201)
        call(url, f"/users/{people['tu.clerk']['id']}", "PUT", manager, {**people["tu.clerk"], "role": "CLERK", "roleProfile": {"area": "Kho", "shift": "Ngày"}})
        clerk, requester = sign_in("tu.clerk", password), sign_in("minh.req", password)
        category = call(url, "/categories", "POST", clerk, {"name": "Đồ uống"}, 201)["id"]
        for sku in ["LY", "THUA"]:
            call(url, "/items", "POST", clerk, {"sku": sku, "name": "Ly", "categoryId": category, "unit": "Cái", "minimumStock": 0, "reason": "Mở kho"}, 201)
        call(url, "/items/THUA", "DELETE", manager, status=204)
        supplier = call(url, "/suppliers", "POST", clerk, {"name": "Gốm sứ", "contactName": "Chị Lan"}, 201)["id"]
        today = datetime.now(timezone(timedelta(hours=7))).date().isoformat()
        delivery = {"supplierId": supplier, "deliveredBy": "Anh Tú", "deliveredOn": today, "deliveryNote": "GN-01",
                    "lines": [{"sku": "LY", "documentQuantity": 5, "receivedQuantity": 5, "acceptedQuantity": 5, "damagedQuantity": 0}]}
        receipt = f"/receipts/{call(url, '/receipts', 'POST', clerk, delivery, 201)['id']}"
        call(url, receipt + "/request-info", "POST", manager, {"reason": "Thiếu ảnh"})
        call(url, receipt + "/resubmit", "POST", clerk, delivery)
        call(url, receipt + "/approve", "POST", manager)
        request = call(url, "/requests", "POST", requester, {"department": "CTSV", "receiver": "Minh", "purpose": "Quà", "neededOn": today,
                                                             "lines": [{"sku": "LY", "quantity": 2}]}, 201)["id"]
        call(url, f"/requests/{request}/approve", "POST", manager)
        path, handover = ready_issue(url, clerk, manager, request, [("LY", 2)])
        call(url, path + "/complete", "POST", clerk, handover)
        call(url, "/auth/change-password", "POST", clerk, {"currentPassword": password, "newPassword": app_password}, 204)
        assert [(i["sku"], i["onHand"], i["reserved"]) for i in call(url, "/inventory", token=manager)] == [("LY", 3, 0)]
        line, = call(url, report, token=manager)["lines"]
        assert [line[key] for key in ("sku", "opening", "received", "issued", "adjustment", "closing")] == ["LY", 0, 5, 2, 0, 3]
        assert sql(env, "SELECT count(*) FROM stock_movements WHERE kind='OPENING'") == "0"
        print("PASS  T46 empty opening, then +5 -2 = 3 on a production bootstrap", flush=True)
    print("PASS  production start: idempotent script, one first manager from two attempts, history is read-only for the app role", flush=True)


def verify_release(env):
    return run(env, "psql", "-Xq", "-v", "ON_ERROR_STOP=1", "-f", "../database/verify-release.sql")


def verify(check, env, folder):
    check(env, folder)
    if check in (check_upgrade, check_deploy, check_release, check_chain, check_load, check_demo, check_startup):
        verify_release(env)
    if check is not check_fixture:  # it writes held stock with SQL, behind the ledger's back
        assert sql(env, LEDGER) == "", f"{check.__name__}: the ledger does not add up"


def forge(env, claims, header=None, key=None):
    """A JWT with whatever claims an attacker likes; signed with the real key unless told otherwise."""
    encode = lambda part: base64.urlsafe_b64encode(json.dumps(part).encode()).rstrip(b"=")
    body = encode(header or {"alg": "HS256", "typ": "JWT"}) + b"." + encode(claims)
    signature = hmac.new(key or base64.b64decode(env["Jwt__SigningKeyBase64"]), body, hashlib.sha256).digest()
    return (body + b"." + base64.urlsafe_b64encode(signature).rstrip(b"=")).decode()


def check_accounts(env, folder):
    """UC01: T02 and T03 accounts with one role profile each, T43 passwords and the last manager, T44 refused logins and tokens."""
    run(env, *APP, "--seed", "clean")
    password, changed = secrets.token_urlsafe(12), secrets.token_urlsafe(12)
    users = lambda: int(sql(env, "SELECT count(*) FROM users"))
    profiles = lambda user: sql(env, f"SELECT (SELECT count(*) FROM warehouse_clerks WHERE id={user}), (SELECT count(*) FROM warehouse_managers WHERE id={user})")
    sign_in = lambda name, secret, status=200, **headers: exchange(url, "/auth/login", "POST", None, {"username": name, "password": secret}, headers)
    with server({**env, "ASPNETCORE_FORWARDEDHEADERS_ENABLED": "true"}, folder) as url:
        requester = login(url, env, "demo_yeucau", "REQUESTER")
        clerk = login(url, env, "demo_thukho", "CLERK")
        manager = login(url, env, "demo_quanly", "MANAGER")
        manager_id = call(url, "/auth/me", token=manager)["id"]
        requesters = call(url, "/requesters", token=clerk)
        assert requesters == [{"id": call(url, "/auth/me", token=requester)["id"], "fullName": "Người yêu cầu", "department": "CLB HCMUE"}]
        assert call(url, "/requesters?query=clb", token=clerk) == requesters and call(url, "/requesters?query=zzz", token=clerk) == []
        for token in (requester, manager):
            call(url, "/requesters", token=token, status=403)

        # T02: only a manager writes accounts, bad input saves nothing.
        lan = {"username": "lan.nt", "fullName": " Nguyễn Thị Lan ", "department": "Kho", "phone": "0901234567", "role": "CLERK",
               "roleProfile": {"area": "Kho quà", "shift": "Ngày"}, "initialPassword": password}
        for token in (requester, clerk):
            for path, method, body in [("/users", "GET", None), ("/users/1", "GET", None), ("/users", "POST", lan), ("/users/1", "PUT", lan),
                                       ("/users/1/status", "PATCH", {"isActive": False, "reason": "x"})]:
                call(url, path, method, token, body, 403)
        for bad in [{"username": " "}, {"username": "a b"}, {"username": "x" * 51}, {"fullName": None}, {"department": ""}, {"role": "BOSS"},
                    {"role": "1"}, {"role": None}, {"phone": "0" * 21}, {"roleProfile": None}, {"roleProfile": {"area": "Kho quà"}},
                    {"initialPassword": None}, {"initialPassword": "1234567"}, {"initialPassword": " " * 9},
                    {"role": "MANAGER"}, {"role": "MANAGER", "roleProfile": {"approvalLevel": "Quản lý", "approvalLimit": -1}}]:
            assert call(url, "/users", "POST", manager, {**lan, **bad}, 400)["code"] == "VALIDATION_ERROR", bad
        assert users() == 3
        created = call(url, "/users", "POST", manager, lan, 201)
        path = f"/users/{created['id']}"
        assert created == {"id": created["id"], "username": "lan.nt", "fullName": "Nguyễn Thị Lan", "role": "CLERK", "department": "Kho",
                           "phone": "0901234567", "isActive": True,
                           "roleProfile": {"area": "Kho quà", "shift": "Ngày", "approvalLevel": None, "approvalLimit": None}}
        assert call(url, path, token=manager) == created
        assert call(url, "/users", "POST", manager, lan, 409)["code"] == "USERNAME_ALREADY_EXISTS"
        assert call(url, path, "PUT", manager, {**lan, "username": "demo_yeucau"}, 409)["code"] == "USERNAME_ALREADY_EXISTS"
        call(url, "/users/999999", "PUT", manager, lan, 404)
        call(url, "/users/999999", token=manager, status=404)
        names = lambda query: [u["username"] for u in call(url, "/users" + query, token=manager)["items"]]
        assert names("") == ["demo_quanly", "demo_thukho", "demo_yeucau", "lan.nt"]
        assert names("?query=LAN") == names("?query=" + quote("thị")) == ["lan.nt"] and names("?role=CLERK") == ["demo_thukho", "lan.nt"]
        assert names("?role=REQUESTER&isActive=true") == ["demo_yeucau"] and names("?isActive=false") == []
        call(url, "/users?role=BOSS", token=manager, status=400)

        # New lists come in pages. /inventory stays a plain array until the client asks for one.
        pages = [call(url, f"/users?page={page}&pageSize=3", token=manager) for page in (1, 2, 3)]
        assert [[u["username"] for u in p["items"]] for p in pages] == [["demo_quanly", "demo_thukho", "demo_yeucau"], ["lan.nt"], []]
        assert [(p["page"], p["pageSize"], p["total"]) for p in pages] == [(1, 3, 4), (2, 3, 4), (3, 3, 4)]
        assert call(url, "/users", token=manager)["pageSize"] == 20 and isinstance(call(url, "/inventory", token=clerk), list)
        only = call(url, "/inventory?pageSize=1&page=2", token=requester)
        assert ([i["sku"] for i in only["items"]], only["total"]) == (["SO-TAY"], 2)
        assert call(url, "/inventory?page=1", token=clerk)["pageSize"] == 20
        for bad in ["page=0", "pageSize=0", "pageSize=101", "page=2147483647&pageSize=100"]:
            call(url, "/users?" + bad, token=manager, status=400)
            call(url, "/inventory?" + bad, token=clerk, status=400)

        # T03: Lan writes a BM04 as a clerk, becomes a manager and still may not approve it.
        signed_in = lambda secret=password: sign_in("lan.nt", secret)[1]["accessToken"]
        lan_token = signed_in()
        supplier = call(url, "/suppliers", "POST", lan_token, {"name": "Gốm sứ Minh An", "contactName": "Chị Lan"}, 201)["id"]
        receipt = call(url, "/receipts", "POST", lan_token, {
            "supplierId": supplier, "deliveredBy": "Anh Tú", "deliveryNote": "GN-01",
            "deliveredOn": datetime.now(timezone(timedelta(hours=7))).date().isoformat(),
            "lines": [{"sku": "LY-SU", "documentQuantity": 1, "receivedQuantity": 1, "acceptedQuantity": 1, "damagedQuantity": 0}]}, 201)
        renamed = call(url, path, "PUT", manager, {**lan, "fullName": "Trần Thị Lan", "roleProfile": {"area": "Kệ B", "shift": "Đêm"}})
        assert (renamed["fullName"], renamed["roleProfile"]["area"]) == ("Trần Thị Lan", "Kệ B")
        call(url, "/auth/me", token=lan_token)
        lead = {**lan, "role": "MANAGER", "roleProfile": {"approvalLevel": "Trưởng kho", "approvalLimit": 5}}
        assert call(url, path, "PUT", manager, lead)["role"] == "MANAGER" and profiles(created["id"]) == "0|1"
        call(url, "/auth/me", token=lan_token, status=401)
        lan_token = signed_in()
        assert call(url, "/auth/me", token=lan_token)["role"] == "MANAGER"
        call(url, f"/receipts/{receipt['id']}/approve", "POST", lan_token, status=403)
        assert sql(env, f"SELECT created_by_id FROM stock_receipts WHERE id={receipt['id']}") == str(created["id"])
        bodies = [{**lan, "role": "REQUESTER", "roleProfile": None}, lan, lead] * 3
        with ThreadPoolExecutor(len(bodies)) as pool:
            replies = list(pool.map(lambda body: send(url, path, "PUT", manager, body), bodies))
        assert [status for status, _ in replies] == [200] * len(bodies)
        final = call(url, path, token=manager)["role"]
        assert profiles(created["id"]) == {"REQUESTER": "0|0", "CLERK": "1|0", "MANAGER": "0|1"}[final]
        print("PASS  T02/T03 accounts: input checked, one role profile through nine competing edits, no self-approval after a role change", flush=True)

        # T43: the last active manager cannot be locked or demoted, not even when two managers lock each other at once.
        call(url, path, "PUT", manager, lan)
        own = f"/users/{manager_id}"
        boss = {"username": "demo_quanly", "fullName": "Quản lý", "department": "Kho", "role": "MANAGER",
                "roleProfile": {"approvalLevel": "Quản lý", "approvalLimit": 0}}
        lock = {"isActive": False, "reason": "Nghỉ việc"}
        assert call(url, own + "/status", "PATCH", manager, lock, 409)["code"] == "LAST_MANAGER"
        assert call(url, own, "PUT", manager, {**boss, "role": "REQUESTER"}, 409)["code"] == "LAST_MANAGER"
        assert call(url, own, "PUT", manager, boss)["role"] == "MANAGER" and call(url, "/auth/me", token=manager)
        call(url, path, "PUT", manager, lead)
        lan_token = signed_in()
        hold = subprocess.Popen(["psql", "-Xq", "-c", "BEGIN; SELECT id FROM users FOR UPDATE; SELECT pg_sleep(3); COMMIT"], env=env, stdout=subprocess.DEVNULL)
        while sql(env, "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event='PgSleep'") == "0":
            time.sleep(0.05)
        with ThreadPoolExecutor(2) as pool:
            replies = list(pool.map(lambda post: send(url, post[0], "PATCH", post[1], lock), [(path + "/status", manager), (own + "/status", lan_token)]))
        assert hold.wait(10) == 0
        assert sorted(status for status, _ in replies) in ([200, 409], [200, 401]), replies
        assert sql(env, "SELECT count(*) FROM users JOIN warehouse_managers USING (id) WHERE is_active") == "1"
        if replies[1][0] == 200:
            manager, lan_token = lan_token, manager
            call(url, own + "/status", "PATCH", manager, {"isActive": True, "reason": "Mở lại"})
            manager = login(url, env, "demo_quanly", "MANAGER")
        else:
            call(url, path + "/status", "PATCH", manager, {"isActive": True, "reason": "Mở lại"})

        # Locking needs a reason, closes every session and answers a login like a wrong password would.
        call(url, path, "PUT", manager, lan)
        lan_token = signed_in()
        for bad in [{"isActive": False}, {"isActive": False, "reason": " "}, {"reason": "Nghỉ việc"}]:
            call(url, path + "/status", "PATCH", manager, bad, 400)
        off = call(url, path + "/status", "PATCH", manager, lock)
        assert off["isActive"] is False and call(url, path + "/status", "PATCH", manager, lock) == off
        call(url, "/auth/me", token=lan_token, status=401)
        assert sign_in("lan.nt", password)[:2] == sign_in("lan.nt", "sai-mat-khau")[:2] and sign_in("lan.nt", password)[0] == 401
        assert call(url, path + "/status", "PATCH", manager, {"isActive": True, "reason": "Đi làm lại"})["isActive"] is True
        call(url, "/auth/me", token=lan_token, status=401)

        # T43: a new password ends every old session.
        sessions = [signed_in(), signed_in()]
        change = lambda current, new, status: call(url, "/auth/change-password", "POST", sessions[0], {"currentPassword": current, "newPassword": new}, status)
        for current, new in [("sai-mat-khau", changed), (password, "1234567"), (password, password), (None, changed), (password, None)]:
            change(current, new, 400)
        call(url, "/auth/me", token=sessions[0])
        change(password, changed, 204)
        for token in sessions:
            call(url, "/auth/me", token=token, status=401)
        assert sign_in("lan.nt", password)[0] == 401
        call(url, "/auth/me", token=signed_in(changed))
        call(url, "/auth/change-password", "POST", body={"currentPassword": changed, "newPassword": password}, status=401)
        actions = sql(env, f"SELECT action, old_status, new_status, reason FROM audit_events WHERE entity_type='USER' AND entity_key='{created['id']}' ORDER BY id").splitlines()
        assert actions[0] == "CREATE||ACTIVE|" and actions[-3:] == ["LOCK|ACTIVE|LOCKED|Nghỉ việc", "UNLOCK|LOCKED|ACTIVE|Đi làm lại", "CHANGE_PASSWORD|ACTIVE|ACTIVE|"]
        assert sql(env, f"""SELECT before_data->>'role', after_data->>'role' FROM audit_events WHERE entity_type='USER' AND action='UPDATE'
            AND entity_key='{created['id']}' ORDER BY id LIMIT 2""").splitlines() == ["CLERK|CLERK", "CLERK|MANAGER"]
        print("PASS  T43 last manager kept, lock and new password end old sessions, account history has reasons", flush=True)

        # T44: tokens that are not ours, then too many guesses from one address behind the proxy.
        me = call(url, "/auth/me", token=manager)
        now = int(time.time())
        claims = {"sub": str(me["id"]), "role": "MANAGER", "ver": int(sql(env, f"SELECT auth_version FROM users WHERE id={me['id']}")), "jti": "x",
                  "iss": env["Jwt__Issuer"], "aud": env["Jwt__Audience"], "iat": now, "nbf": now, "exp": now + 600}
        assert call(url, "/auth/me", token=forge(env, claims)) == me
        head, payload, _ = forge(env, claims).split(".")
        for bad in [forge(env, claims, key=b"k" * 32), forge(env, {**claims, "aud": "other"}), forge(env, {**claims, "iss": "other"}),
                    forge(env, {**claims, "iat": now - 900, "nbf": now - 900, "exp": now - 1}), forge(env, {**claims, "ver": claims["ver"] - 1}),
                    forge(env, {**claims, "sub": str(created["id"])}), forge(env, claims, {"alg": "none"}), f"{head}.{payload}."]:
            call(url, f"/receipts/{receipt['id']}/approve", "POST", bad, status=401, headers={"If-Match": '"1"'})
        assert sql(env, f"SELECT status, version FROM stock_receipts WHERE id={receipt['id']}") == "PENDING|1"
        guesses = 0
        while (reply := sign_in("demo_thukho", f"doan-{guesses}", **{"X-Forwarded-For": "203.0.113.7"}))[0] == 401:
            guesses += 1
            assert guesses < 60, "nothing limits the guesses"
        assert reply[0] == 429 and guesses >= 20 and 1 <= int(reply[2]["Retry-After"]) <= 60 and reply[2]["Retry-After"] in reply[1]["title"]
        assert sign_in("demo_thukho", env["Demo__Password"], **{"X-Forwarded-For": "203.0.113.7"})[0] == 429
        assert sign_in("demo_thukho", env["Demo__Password"], **{"X-Forwarded-For": "203.0.113.8"})[0] == 200
        assert sign_in("demo_thukho", env["Demo__Password"], **{"X-Forwarded-For": "203.0.113.9, 203.0.113.7"})[0] == 429
        call(url, "/auth/me", token=clerk)
    written = (folder / "api.log").read_text("utf-8", "replace") + sql(env, "SELECT * FROM audit_events")
    for secret in [password, changed, env["Demo__Password"], env["Jwt__SigningKeyBase64"], clerk, "doan-0", "AQAAAA"]:
        assert secret not in written, "a secret reached the log or the audit trail"
    print(f"PASS  T44 forged tokens change nothing, address blocked after {guesses} guesses while others sign in, no secret in log or audit", flush=True)


def check_receipts(env, url, clerk, manager):
    """BM04 with suppliers: T20 validation, T21 short/damaged, T35 return-reconcile-resubmit, T22 excess/all damaged/rejected."""
    supplier = call(url, "/suppliers", "POST", clerk, {"name": "Gốm sứ Minh An", "contactName": "Chị Lan"}, 201)
    call(url, "/suppliers", "POST", clerk, {"name": " ", "contactName": "X"}, 400)
    updated = call(url, f"/suppliers/{supplier['id']}", "PUT", manager,
                   {"name": "Gốm sứ Minh An", "contactName": "Chị Lan", "phone": "0909"})
    assert updated["phone"] == "0909" and updated["isActive"]
    assert [s["id"] for s in call(url, "/suppliers?query=minh", token=clerk)] == [supplier["id"]]
    stopped = call(url, "/suppliers", "POST", manager, {"name": "Ngưng", "contactName": "Y", "isActive": False}, 201)

    today = datetime.now(timezone(timedelta(hours=7))).date()
    def receipt(lines, **extra):
        return {"supplierId": supplier["id"], "deliveredBy": "Anh Tú", "deliveredOn": today.isoformat(),
                "deliveryNote": "GN-01", "discrepancyReason": "Giao thiếu 1, nứt 1", "isolationArea": "Kệ A",
                "lines": [dict(zip(["sku", "documentQuantity", "receivedQuantity", "acceptedQuantity", "damagedQuantity"], l))
                          for l in lines], **extra}
    damaged_before = sql(env, "SELECT string_agg(damaged::text, ',' ORDER BY sku) FROM items")
    short = receipt([("LY-SU", 6, 5, 4, 1)])
    for bad in [{**short, "supplierId": None}, {**short, "supplierId": stopped["id"]}, {**short, "isolationArea": None},
                {**short, "discrepancyReason": None}, {**short, "deliveredOn": (today + timedelta(days=1)).isoformat()},
                receipt([("LY-SU", 6, 5, 4, 2)]), receipt([("LY-SU", 6, 5, 4, 1), ("LY-SU", 1, 1, 1, 0)])]:
        call(url, "/receipts", "POST", clerk, bad, 400)

    created = call(url, "/receipts", "POST", clerk, short, 201)
    path = f"/receipts/{created['id']}"
    line = created["lines"][0]
    assert (created["supplierName"], created["deliveredOn"]) == ("Gốm sứ Minh An", today.isoformat())
    assert (line["shortQuantity"], line["excessQuantity"], line["damagedQuantity"]) == (1, 0, 1)
    call(url, path + "/request-info", "POST", manager, {"reason": ""}, 400)
    returned = call(url, path + "/request-info", "POST", manager, {"reason": "Chưa rõ chênh lệch"})
    assert (returned["status"], returned["rejectionReason"]) == ("NEEDS_INFO", "Chưa rõ chênh lệch")
    assert call(url, path + "/approve", "POST", manager, status=409)["code"] == "INVALID_STATE"
    occurred = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    reconcile = {"contactName": "Đại diện giao hàng", "occurredAt": occurred,
                 "outcome": "Hai bên xác nhận thiếu 1, lỗi 1", "actionTaken": "Cách ly, hẹn bổ sung chứng từ"}
    call(url, path + "/reconcile", "POST", clerk, {**reconcile, "occurredAt": occurred[:19]}, 400)
    call(url, path + "/reconcile", "POST", manager, reconcile, 403)
    noted = call(url, path + "/reconcile", "POST", clerk, reconcile)
    assert [r["contactName"] for r in noted["reconciliations"]] == ["Đại diện giao hàng"]
    call(url, path + "/resubmit", "POST", manager, short, 403)
    again = call(url, path + "/resubmit", "POST", clerk, {**short, "notes": "Đã đối soát với NCC"})
    assert (again["status"], again["code"], again["notes"]) == ("PENDING", created["code"], "Đã đối soát với NCC")
    check_stock(url, clerk, (2, 1, 1, True), (4, 0, 4, False))
    assert call(url, path + "/approve", "POST", manager)["status"] == "APPROVED"
    assert call(url, path + "/approve", "POST", manager, status=409)["code"] == "INVALID_STATE"
    assert call(url, path + "/reconcile", "POST", clerk, reconcile, 409)["code"] == "INVALID_STATE"
    check_stock(url, clerk, (6, 1, 5, False), (4, 0, 4, False))
    print(f"PASS  {created['code']} 6/5/4/1: short 1 apart from damaged 1, returned, reconciled, resubmitted, +4 once", flush=True)

    excess = call(url, "/receipts", "POST", clerk, receipt([("SO-TAY", 6, 7, 7, 0)], discrepancyReason="Giao thừa 1"), 201)
    assert excess["lines"][0]["excessQuantity"] == 1
    broken = call(url, "/receipts", "POST", clerk, receipt([("LY-SU", 2, 2, 0, 2)], discrepancyReason="Vỡ hết"), 201)
    refused = call(url, "/receipts", "POST", clerk, receipt([("SO-TAY", 3, 3, 3, 0)]), 201)
    for item in [excess, broken]:
        assert call(url, f"/receipts/{item['id']}/approve", "POST", manager)["status"] == "APPROVED"
    refused_path = f"/receipts/{refused['id']}"
    for lines in [[("LY-SU", 3, 3, 3, 0)], [("LY-SU", 3, 3, 3, 0), ("SO-TAY", 1, 1, 1, 0)]]:
        call(url, refused_path + "/request-info", "POST", manager, {"reason": "Sửa dòng"})
        edited = call(url, refused_path + "/resubmit", "POST", clerk, receipt(lines))
        assert [l["sku"] for l in edited["lines"]] == [l[0] for l in lines]
    assert call(url, refused_path + "/reject", "POST", manager, {"reason": "Sai chứng từ"})["status"] == "REJECTED"
    check_stock(url, clerk, (6, 1, 5, False), (11, 0, 11, False))
    before = [int(n) for n in damaged_before.split(",")]
    assert sql(env, "SELECT string_agg(damaged::text, ',' ORDER BY sku) FROM items") == f"{before[0] + 3},{before[1]}"
    rejected(env, f"UPDATE stock_receipt_lines SET received_quantity=9 WHERE receipt_id={excess['id']}", "23514")
    print("PASS  BM04 excess 6/7 adds 7, all-damaged adds 0 good, rejected adds nothing, damaged kept apart", flush=True)


def check_catalog(env, url, clerk, manager):
    """BM01: T04 create/edit with reason and actor, T05 deactivate keeps history and blocks new BM02, T06 filters and scope,
    T41 old BM03/BM04 lines keep the item name and unit they were created with."""
    requester = login(url, env, "demo_yeucau", "REQUESTER")
    group = call(url, "/categories", "POST", clerk, {"name": "Quà tặng", "description": "Quà hội nghị"}, 201)
    call(url, "/categories", "POST", requester, {"name": "X"}, 403)
    call(url, f"/categories/{group['id']}", "PUT", manager, {"name": " "}, 400)
    assert call(url, f"/categories/{group['id']}", "PUT", manager,
                {"name": "Quà tặng", "description": "Quà khách mời"})["description"] == "Quà khách mời"
    assert any(c["id"] == group["id"] for c in call(url, "/categories", token=requester))

    item = {"sku": "mu-01", "name": "Mũ HCMUE", "categoryId": group["id"], "unit": "Cái", "minimumStock": 2,
            "reason": " Hàng mới "}
    assert call(url, "/items", "POST", clerk, item, 201)["sku"] == "MU-01"
    call(url, "/items", "POST", requester, item, 403)
    assert call(url, "/items", "POST", manager, item, 409)["code"] == "SKU_ALREADY_EXISTS"
    for bad in [{**item, "sku": "MU-02", "minimumStock": -1}, {**item, "sku": "MU-02", "categoryId": 999999},
                {**item, "sku": "MU-02", "reason": "  "}]:
        call(url, "/items", "POST", clerk, bad, 400)
    assert call(url, "/items/MU-01", "PUT", manager, {**item, "name": "Mũ lưỡi trai"})["name"] == "Mũ lưỡi trai"
    call(url, "/items/MU-01", "PUT", manager, {**item, "reason": None}, 400)
    call(url, "/items/MU-01", "DELETE", clerk, status=403)
    call(url, "/items", "POST", manager, {**item, "sku": "TAM"}, 201)
    call(url, "/items/TAM", "DELETE", manager, status=204)
    clerk_id, manager_id = (call(url, "/auth/me", token=t)["id"] for t in (clerk, manager))
    history = lambda key: sql(env, "SELECT action,actor_id,reason,before_data->>'name',after_data->>'name' "
                              f"FROM audit_events WHERE entity_type='ITEM' AND entity_key='{key}' ORDER BY id").splitlines()
    assert history("MU-01") == [f"CREATE|{clerk_id}|Hàng mới||Mũ HCMUE", f"UPDATE|{manager_id}|Hàng mới|Mũ HCMUE|Mũ lưỡi trai"]
    assert history("TAM") == [f"CREATE|{manager_id}|Hàng mới||Mũ HCMUE", f"DELETE|{manager_id}||Mũ HCMUE|"]
    assert history("MU-02") == []

    sku = lambda rows: [r["sku"] for r in rows]
    assert sku(call(url, "/inventory?query=mu-0", token=clerk)) == ["MU-01"]
    assert sku(call(url, f"/inventory?categoryId={group['id']}", token=manager)) == ["MU-01"]
    assert call(url, "/inventory?query=zzz", token=clerk) == []
    assert sku(call(url, "/inventory?status=low", token=clerk)) == ["MU-01"]
    call(url, "/inventory?status=bad", token=clerk, status=400)
    call(url, "/inventory?status=low", token=requester, status=403)
    assert call(url, "/inventory?query=MU-01", token=requester)[0]["isLowStock"] is False

    receipt_id = int(sql(env, "SELECT min(receipt_id) FROM stock_receipt_lines WHERE sku='LY-SU'"))
    before = call(url, "/inventory?query=LY-SU", token=clerk)[0]
    documents = [call(url, p, token=manager)["lines"] for p in (f"/receipts/{receipt_id}", "/issues/1")]
    call(url, "/items/LY-SU", "PUT", manager, {"name": "Ly sứ mới", "categoryId": before["categoryId"], "unit": "Hộp",
         "minimumStock": before["minimumStock"], "reason": "Đổi tên"})
    assert documents == [call(url, p, token=manager)["lines"] for p in (f"/receipts/{receipt_id}", "/issues/1")]
    assert all(l["name"] == "Ly sứ HCMUE" and l["unit"] == "Cái" for lines in documents for l in lines if l["sku"] == "LY-SU")
    call(url, "/items/LY-SU/deactivate", "POST", clerk, {"reason": " "}, 400)
    off = call(url, "/items/LY-SU/deactivate", "POST", clerk, {"reason": "Hết mẫu"})
    assert call(url, "/items/LY-SU/deactivate", "POST", clerk, {"reason": "Lặp"}) == off
    assert off["isActive"] is False and (off["onHand"], off["reserved"]) == (before["onHand"], before["reserved"])
    assert "LY-SU" not in sku(call(url, "/inventory", token=requester))
    assert sku(call(url, "/inventory?isActive=false", token=manager)) == ["LY-SU"]
    assert call(url, f"/receipts/{receipt_id}", token=manager)["lines"][0]["sku"] == "LY-SU"
    needed = (datetime.now(timezone(timedelta(hours=7))).date() + timedelta(days=1)).isoformat()
    call(url, "/requests", "POST", requester, {"department": "Phòng CTSV", "receiver": "Anh Minh", "purpose": "Quà",
         "neededOn": needed, "lines": [{"sku": "LY-SU", "quantity": 1}]}, 400)
    assert call(url, "/items/LY-SU/reactivate", "POST", manager, {"reason": "Có mẫu mới"}) == {**off, "isActive": True}
    assert sql(env, "SELECT action,old_status,new_status,actor_id,reason FROM audit_events WHERE entity_key='LY-SU' ORDER BY id").splitlines() == [
        f"UPDATE|ACTIVE|ACTIVE|{manager_id}|Đổi tên", f"DEACTIVATE|ACTIVE|INACTIVE|{clerk_id}|Hết mẫu",
        f"REACTIVATE|INACTIVE|ACTIVE|{manager_id}|Có mẫu mới"]
    print("PASS  BM01 C/M write with reason and audit, R blocked, filters and R scope, deactivate keeps history, blocks BM02", flush=True)
    print("PASS  T41 renamed item keeps its old name and unit on existing BM03 and BM04", flush=True)


def check_contention(env, folder):
    """N01: 50 independent 7 vs 7 approvals against 10. Reconcile both ledgers after every race."""
    run(env, *APP, "--seed", "clean")
    day = datetime.now(timezone(timedelta(hours=7))).date().isoformat()
    with server(env, folder) as url:
        clerk = login(url, env, "demo_thukho", "CLERK")
        requester = login(url, env, "demo_yeucau", "REQUESTER")
        managers = [login(url, env, "demo_quanly", "MANAGER") for _ in range(2)]
        assert managers[0] != managers[1]
        supplier = call(url, "/suppliers", "POST", clerk, {"name": "Nguồn thử", "contactName": "An"}, 201)
        category = call(url, "/categories", "POST", clerk, {"name": "Hàng thử"}, 201)
        skus = [f"RACE-{i:02d}" for i in range(1, 51)]
        for sku in skus:
            call(url, "/items", "POST", clerk, {"sku": sku, "categoryId": category["id"], "name": sku,
                 "unit": "Cái", "minimumStock": 3, "reason": "Tạo dữ liệu thử"}, 201)
        delivery = {"supplierId": supplier["id"], "deliveredBy": "An", "deliveredOn": day, "deliveryNote": "GN-01",
                    "lines": [{"sku": s, "documentQuantity": 10, "receivedQuantity": 10, "acceptedQuantity": 10,
                               "damagedQuantity": 0} for s in skus]}
        receipt = call(url, "/receipts", "POST", clerk, delivery, 201)
        call(url, f"/receipts/{receipt['id']}/approve", "POST", managers[0])
        for sku in skus:
            body = {"department": "Khoa", "purpose": "Hội thảo", "receiver": "Minh", "neededOn": day,
                    "lines": [{"sku": sku, "quantity": 7}]}
            ids = [call(url, "/requests", "POST", requester, body, 201)["id"] for _ in managers]
            results = race(url, *((f"/requests/{key}/approve", token, None) for key, token in zip(ids, managers)))
            assert sorted(status for status, _ in results) == [200, 409], results
            assert next(reply for status, reply in results if status == 409)["code"] == "INSUFFICIENT_STOCK"
            assert sql(env, LEDGER) == sql(env, HOLDS) == "", sku
            assert sql(env, f"""SELECT on_hand, reserved,
                (SELECT count(*) FROM stock_movements WHERE sku='{sku}' AND kind='RESERVE')
                FROM items WHERE sku='{sku}'""") == "10|7|1"
        print("PASS  N01: 50 pairs, each 200/409, 10/7/3, one RESERVE, both reconciliations clean", flush=True)


def git_revision():
    if shutil.which("git"):
        revision = subprocess.run(["git", "describe", "--always", "--dirty", "--exclude=*"], cwd=BACKEND, **CAPTURE)
        if revision.returncode == 0:
            return revision.stdout.strip()
    return "unknown"


def check_load(env, folder):
    env = {**env, "DOTNET_PROCESSOR_COUNT": env.get("DOTNET_PROCESSOR_COUNT", "2")}
    print(f"T47 | {datetime.now().astimezone().isoformat(timespec='seconds')} | commit {git_revision()} "
          f"| DOTNET_PROCESSOR_COUNT={env['DOTNET_PROCESSOR_COUNT']}", flush=True)
    print(f"T47 | tests/verify-demo.py load | PostgreSQL {sql(env, 'SHOW server_version')}", flush=True)
    run(env, *APP, "--seed", "clean")
    run(env, "psql", "-Xq", "-v", "ON_ERROR_STOP=1", "-f", "../tests/load-fixture.sql")
    with server(env, folder) as url:
        tokens = [login(url, env, "demo_quanly", "MANAGER") for _ in range(20)]
        assert len(set(tokens)) == len(tokens)
        # Exclude startup probes (including the expected 401) and sign-ins.
        stats = LoadHttpStats()
        try:
            measure_load(url, tokens, call, stats)
        finally:
            stats.report()
    assert sql(env, LEDGER) == sql(env, HOLDS) == ""
    print("PASS  T47 no HTTP errors, ledger and approved requests match inventory", flush=True)


CHECKS = [check_contention, check_clean, check_demo, check_startup, check_fixture, check_issues, check_chain, check_release, check_versions, check_upgrade, check_accounts, check_history, check_deploy]


def main():
    if "restore" in sys.argv[1:]:
        if sys.argv[1:] != ["restore"]:
            raise SystemExit("Run restore separately from other tests")
        if not __debug__:
            raise SystemExit("T30 requires Python assertions. Disable -O and PYTHONOPTIMIZE.")
        # Never expose raw API bodies, subprocess errors or credentials in the screenshot.
        try:
            run_checks([check_restore])
        except Exception as error:
            frames = traceback.extract_tb(error.__traceback__)
            step = next((frame for frame in reversed(frames) if frame.filename == __file__), frames[0])
            raise SystemExit(f"FAIL  T30 | {type(error).__name__} | {step.name}, dòng {step.lineno}") from None
        print("PASS  T30 | Phục hồi thành công, số dư khớp. Đã đóng cụm PostgreSQL tạm.")
        return
    checks = [c for c in CHECKS if len(sys.argv) == 1 or c.__name__.removeprefix("check_") in sys.argv[1:]]
    if "load" in sys.argv[1:]:
        if len(sys.argv) != 2:
            raise SystemExit("Run load separately from other tests")
        checks = [check_load]
    if not checks or set(sys.argv[1:]) - {c.__name__.removeprefix("check_") for c in checks}:
        raise SystemExit("Unknown check. Choose restore, load or: " + " ".join(c.__name__[6:] for c in CHECKS))
    run_checks(checks)


def run_checks(checks):
    find_postgres()
    with tempfile.TemporaryDirectory(prefix="warehouse-test-") as tmp:
        folder = Path(tmp)
        env = {**os.environ, "PGHOST": "127.0.0.1", "PGPORT": free_port(), "PGUSER": "demo_test",
               "PGDATABASE": "postgres", "PGCLIENTENCODING": "UTF8",
               "Jwt__Issuer": "demo-test", "Jwt__Audience": "demo-client", "Demo__Password": secrets.token_urlsafe(24),
               "Jwt__SigningKeyBase64": base64.b64encode(secrets.token_bytes(32)).decode()}
        data = str(folder / "pgdata")
        run(env, "initdb", "--no-sync", "-D", data, "-U", env["PGUSER"], "-A", "trust", "--no-locale", "-E", "UTF8")
        fsync = "on" if check_load in checks or check_restore in checks else "off"
        # No pipes here: on Windows the server inherits them and the call would never return.
        subprocess.run(["pg_ctl", "-D", data, "-l", str(folder / "postgres.log"), "-w", "start", "-o",
                        f"-c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync={fsync} -c max_connections=300 -p {env['PGPORT']}"],
                       env=env, check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            migrate(database(env, "migrated"))
            with ThreadPoolExecutor(4) as pool:
                running = []
                for check in checks:
                    name = "t30" if check is check_restore else check.__name__.removeprefix("check_")
                    (folder / name).mkdir()
                    running.append(pool.submit(verify, check, database(env, name, "template1" if check in (check_clean, check_deploy, check_startup) else "migrated"), folder / name))
                for check in running:
                    check.result()
        finally:
            run(env, "pg_ctl", "-D", data, "-m", "fast", "-w", "stop")


if __name__ == "__main__":
    main()
