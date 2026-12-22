"""Verify Sơn's demo on a temporary local PostgreSQL cluster. Run after a Release build."""
import base64
import json
import os
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Barrier
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

BACKEND = Path(__file__).resolve().parents[1] / "backend"
APP = ["dotnet", "bin/Release/net10.0/WarehouseManagement.dll"]
# Windows would otherwise decode psql's UTF-8 with the ANSI code page.
CAPTURE = {"capture_output": True, "encoding": "utf-8", "errors": "replace"}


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


def database(env, name):
    run(env, "createdb", name)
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


def send(url, path, method="GET", token=None, body=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    data = json.dumps(body).encode() if body is not None else None
    try:
        response = urlopen(Request(url + "/api" + path, data=data, headers=headers, method=method), timeout=10)
    except HTTPError as error:
        response = error
    with response:
        payload = response.read()
        return response.status, json.loads(payload) if payload and response.status < 500 else None


def call(url, path, method="GET", token=None, body=None, status=200):
    actual, payload = send(url, path, method, token, body)
    assert actual == status, f"{method} {path}: expected {status}, got {actual}"
    return payload


def race(url, *posts):
    """Send POSTs of (path, token, body) at the same moment; replies come back in the same order."""
    start = Barrier(len(posts))

    def post(args):
        path, token, body = args
        start.wait()
        return send(url, path, "POST", token, body)

    with ThreadPoolExecutor(len(posts)) as pool:
        return list(pool.map(post, posts))


@contextmanager
def server(env, directory):
    url = f"http://127.0.0.1:{free_port()}"
    with (directory / "api.log").open("w") as log:
        app = subprocess.Popen(APP + ["--urls", url], cwd=BACKEND, env=env, stdout=log, stderr=log)
        try:
            for attempt in range(100):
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


def check_fixture(env, folder):
    migrate(env)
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
            INSERT INTO stock_request_lines SELECT {second}, sku, 1, on_hand FROM items;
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
            INSERT INTO stock_request_lines SELECT {third}, sku, 1, on_hand FROM items WHERE sku='LY-SU';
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
    migrate(env)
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
        sql(env, f"INSERT INTO stock_request_lines SELECT {foreign}, sku, 1, on_hand FROM items WHERE sku='LY-SU'")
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
        assert sorted(status for status, _ in replies) == [200, 409]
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
# SO-TAY stays 5/0 throughout. Steps 6 (BM05 counts 6 against 7) and 7 (BM06) have no API yet and are not run:
# they must end at LY-SU 10 + 4 - 7 - 1 = 6 and SO-TAY 5 + 0 - 0 + 0 = 5.
CHAIN = {1: (10, 0), 2: (10, 7), 3: (10, 7), 4: (3, 0), 5: (7, 0)}


def check_chain(env, folder):
    """The plan's cross-module chain (T27) from a clean opening, steps 1-5, with today's date edges in Vietnam time."""
    migrate(env)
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
            assert sql(env, """
                SELECT i.sku FROM items i LEFT JOIN (
                    SELECT l.sku, sum(l.quantity) AS expected FROM stock_request_lines l
                    JOIN stock_requests r ON r.id = l.request_id WHERE r.status = 'APPROVED' GROUP BY l.sku) h USING (sku)
                WHERE i.reserved <> COALESCE(h.expected, 0)""") == "", f"step {step}: reserved stock has no source"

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
        print("TODO  T27 steps 6-7: BM05 (-1) and BM06 have no API yet, expected end LY-SU 6, SO-TAY 5", flush=True)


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


def main():
    find_postgres()
    with tempfile.TemporaryDirectory(prefix="warehouse-test-") as tmp:
        folder = Path(tmp)
        env = {**os.environ, "PGHOST": "127.0.0.1", "PGPORT": free_port(), "PGUSER": "demo_test",
               "PGDATABASE": "postgres", "PGCLIENTENCODING": "UTF8",
               "Jwt__Issuer": "demo-test", "Jwt__Audience": "demo-client", "Demo__Password": secrets.token_urlsafe(24),
               "Jwt__SigningKeyBase64": base64.b64encode(secrets.token_bytes(32)).decode()}
        data = str(folder / "pgdata")
        run(env, "initdb", "-D", data, "-U", env["PGUSER"], "-A", "trust", "--no-locale", "-E", "UTF8")
        # No pipes here: on Windows the server inherits them and the call would never return.
        subprocess.run(["pg_ctl", "-D", data, "-l", str(folder / "postgres.log"), "-w", "start", "-o",
                        f"-c listen_addresses=127.0.0.1 -c unix_socket_directories= -p {env['PGPORT']}"],
                       env=env, check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            check_clean(database(env, "opening"), folder)
            check_fixture(database(env, "fixture"), folder)
            check_issues(database(env, "issues"), folder)
            check_chain(database(env, "chain"), folder)
        finally:
            run(env, "pg_ctl", "-D", data, "-m", "fast", "-w", "stop")


if __name__ == "__main__":
    main()
