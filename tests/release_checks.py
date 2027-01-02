"""Shared checks for BM06 exports and T47. Only run via verify-demo.py on its isolated database."""
import csv
import io
import math
import time
import xml.etree.ElementTree as ET
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from http.client import HTTPException
from threading import Lock
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zipfile import ZipFile


class LoadHttpStats:
    """One counter per load test, shared by the client threads and report downloads."""
    def __init__(self):
        self.statuses = Counter()
        self.network_errors = 0
        self.lock = Lock()

    def record(self, status):
        with self.lock:
            self.statuses[status] += 1

    def record_network_error(self):
        with self.lock:
            self.network_errors += 1

    def report(self):
        errors = sum(n for status, n in self.statuses.items() if 400 <= status < 600)
        print(f"T47 HTTP errors (4xx/5xx) = {errors} | network errors = {self.network_errors}", flush=True)
        print(f"T47 HTTP responses (including warmup, reports and exports) = "
              f"{sum(self.statuses.values())} {dict(sorted(self.statuses.items()))}", flush=True)


def read_response(request, stats=None):
    """Read JSON and file responses alike. HTTPError carries a response, unlike a connection failure."""
    try:
        try:
            response = urlopen(request, timeout=30)
        except HTTPError as error:
            response = error
        with response:
            if stats is not None:
                stats.record(response.status)
            return response.status, response.read(), response.headers
    except (OSError, HTTPException):
        if stats is not None:
            stats.record_network_error()
        raise


def verify_exports(url, token, report, max_seconds=None, *, stats=None):
    """Read the actual CSV and XLSX cells, including quantities with a sign. Compare every SKU."""
    import json
    expected = {line["sku"]: [str(line[k]) for k in ("opening", "received", "issued", "adjustment", "closing", "currentReserved")]
                for line in report["lines"]}
    for fmt in ("csv", "xlsx"):
        body = {**report["filters"], "dataVersion": report["dataVersion"], "format": fmt, "remarks": "Đối chiếu\ncuối kỳ"}
        req = Request(url + "/api/reports/stock/export", data=json.dumps(body).encode(),
                      headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
        started = time.monotonic()
        status, data, headers = read_response(req, stats)
        seconds = time.monotonic() - started
        assert status == 200, f"BM06 {fmt}: HTTP {status}"
        assert headers["X-Report-Data-Version"] == report["dataVersion"]
        number = headers["X-Report-Number"]
        if fmt == "csv":
            rows = list(csv.reader(io.StringIO(data.decode("utf-8-sig"))))
        else:
            with ZipFile(io.BytesIO(data)) as book:
                sheet = ET.fromstring(book.read("xl/worksheets/sheet1.xml"))
                rows = [["".join(cell.itertext()).strip() for cell in row] for row in sheet.findall(".//{*}row")]
        assert number and any(number in row for row in rows)
        first = next(i for i, row in enumerate(rows) if row and row[0] == "Mã SKU") + 1
        last = next(i for i, row in enumerate(rows) if row and row[0] == "TỔNG CỘNG")
        assert last - first == len(expected)
        assert {row[0]: row[3:9] for row in rows[first:last]} == expected
        assert rows[last][3:8] == [str(sum(int(row[i]) for row in expected.values())) for i in range(5)]
        print(f"PASS  BM06 {fmt} {number}: {len(expected)} SKUs, {seconds:.3f}s", flush=True)
        if max_seconds is not None:
            assert seconds <= max_seconds, f"{fmt} export took {seconds:.3f}s"


def measure_load(url, tokens, call, stats):
    """20 independent sessions, one inventory lookup and approval per second per session."""
    warmup, duration = 60, 300
    today = datetime.now(timezone(timedelta(hours=7))).date()
    path = f"/reports/stock?from={today - timedelta(days=364)}&to={today}"
    start = time.monotonic() + 1
    measure_from = start + warmup
    finish = measure_from + duration

    def session(index):
        reads, approvals = [], []
        token = tokens[index]
        # The fixture gives each session a separate sequence of requests and SKUs.
        for step in range(warmup + duration):
            time.sleep(max(0, start + step + index / len(tokens) - time.monotonic()))
            tick = time.monotonic()
            if tick >= finish:
                break
            page = call(url, f"/inventory?query=LOAD-&page={index + 1}&pageSize=25", token=token, stats=stats)
            mid = time.monotonic()
            assert page["total"] == 998 and len(page["items"]) == 25
            request_id = 1 + step * len(tokens) + index
            approved = call(url, f"/requests/{request_id}/approve", "POST", token, headers={"If-Match": '"1"'}, stats=stats)
            end = time.monotonic()
            assert approved["status"] == "APPROVED"
            if tick >= measure_from:
                reads.append(mid - tick)
            if measure_from <= mid < finish:
                approvals.append(end - mid)
        return reads, approvals

    def snapshot():
        report = call(url, path, token=tokens[0], stats=stats)
        totals = report["totals"]
        assert [totals[k] for k in ("itemCount", "opening", "received", "issued", "adjustment", "closing")] == [
            1000, 15, 99800, 0, 0, 99815]
        return report

    print(f"T47 {path}, {len(tokens)} sessions, warmup {warmup}s, measurement {duration}s", flush=True)
    with ThreadPoolExecutor(len(tokens)) as pool:
        workers = [pool.submit(session, i) for i in range(len(tokens))]
        for offset in range(0, duration, 30):
            time.sleep(max(0, measure_from + offset - time.monotonic()))
            for worker in workers:
                if worker.done():
                    worker.result()
            snapshot()
            print(f"T47 verified concurrent report at +{offset}s", flush=True)
        results = [worker.result() for worker in workers]
    for label, samples, limit in (("inventory", [x for r, _ in results for x in r], 1),
                                  ("approval", [x for _, a in results for x in a], 2)):
        assert samples
        p95 = sorted(samples)[math.ceil(len(samples) * .95) - 1]
        print(f"T47 {label}: n={len(samples)}, p95={p95 * 1000:.1f}ms, max={max(samples) * 1000:.1f}ms", flush=True)
        assert p95 <= limit
    verify_exports(url, tokens[0], snapshot(), max_seconds=10, stats=stats)
