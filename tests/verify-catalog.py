"""Check BM01 item catalog and BM04 receipts against a running API on a fresh `--seed clean` database.

Usage: API_URL=http://127.0.0.1:5168 Demo__Password=... python tests/verify-catalog.py
"""
import json
import os
from urllib.error import HTTPError
from urllib.request import Request, urlopen

URL = os.environ.get("API_URL", "http://127.0.0.1:5168")
PASSWORD = os.environ["Demo__Password"]


def call(path, method="GET", token=None, body=None, status=200):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    data = json.dumps(body).encode() if body is not None else None
    try:
        response = urlopen(Request(URL + "/api" + path, data=data, headers=headers, method=method), timeout=10)
    except HTTPError as error:
        response = error
    with response:
        payload = response.read()
        assert response.status == status, f"{method} {path}: expected {status}, got {response.status} {payload[:300]!r}"
        return json.loads(payload) if payload else None


def login(username):
    return call("/auth/login", "POST", body={"username": username, "password": PASSWORD})["accessToken"]


def stock(token, sku):
    return next((i for i in call("/inventory", token=token) if i["sku"] == sku), None)


requester, clerk, manager = login("demo_yeucau"), login("demo_thukho"), login("demo_quanly")
categories = call("/categories", token=requester)
drinks = next(c["id"] for c in categories if c["name"] == "Đồ uống")
bottle = {"sku": "binh-nuoc", "name": "Bình nước HCMUE", "categoryId": drinks, "unit": "Cái", "minimumStock": 2}

# BM01: chỉ quản lý kho sửa danh mục; SKU chuẩn hóa chữ in hoa, không trùng, tồn ban đầu 0.
call("/items", "POST", clerk, bottle, status=403)
call("/items", "POST", manager, {**bottle, "sku": "-sai"}, status=400)
call("/items", "POST", manager, {**bottle, "categoryId": 999999}, status=400)
created = call("/items", "POST", manager, bottle, status=201)
assert (created["sku"], created["onHand"], created["isActive"], created["category"]) == ("BINH-NUOC", 0, True, "Đồ uống")
assert call("/items", "POST", manager, bottle, status=409)["code"] == "SKU_ALREADY_EXISTS"
updated = call("/items/BINH-NUOC", "PUT", manager, {**bottle, "name": "Bình giữ nhiệt", "specification": "500 ml"})
assert (updated["name"], updated["specification"], updated["onHand"]) == ("Bình giữ nhiệt", "500 ml", 0)
call("/items/KHONG-CO", "PUT", manager, bottle, status=404)

request = {"department": "CLB HCMUE", "receiver": "Nguyễn Minh Anh", "purpose": "Quà hội thảo",
           "neededOn": "2099-01-01", "lines": [{"sku": "BINH-NUOC", "quantity": 1}]}
assert call("/requests", "POST", requester, request, status=409)["code"] == "INSUFFICIENT_STOCK"

# BM04: thủ kho lập, có hàng lỗi phải ghi khu cách ly, thực nhận không vượt chứng từ.
line = {"sku": "BINH-NUOC", "documentQuantity": 10, "acceptedQuantity": 7, "damagedQuantity": 2}
receipt = {"supplierName": "Công ty Quà Việt", "deliveryNote": "PGH-001", "lines": [line]}
call("/receipts", "POST", manager, receipt, status=403)
call("/receipts", "POST", clerk, receipt, status=400)
call("/receipts", "POST", clerk, {**receipt, "isolationArea": "Kệ C", "lines": [{**line, "acceptedQuantity": 9}]}, status=400)
first = call("/receipts", "POST", clerk, {**receipt, "isolationArea": "Kệ C"}, status=201)
assert first["status"] == "PENDING" and first["lines"][0]["receivedQuantity"] == 9 and first["lines"][0]["shortQuantity"] == 1
assert stock(manager, "BINH-NUOC")["onHand"] == 0, "Chưa duyệt thì chưa cộng tồn"
call("/receipts", token=requester, status=403)
call(f"/receipts/{first['id']}/approve", "POST", clerk, status=403)
approved = call(f"/receipts/{first['id']}/approve", "POST", manager)
assert approved["status"] == "APPROVED" and approved["reviewedAt"]
item = stock(manager, "BINH-NUOC")
assert (item["onHand"], item["damaged"], item["available"]) == (7, 2, 7)
assert call(f"/receipts/{first['id']}/approve", "POST", manager, status=409)["code"] == "INVALID_STATE"

second = call("/receipts", "POST", clerk, {**receipt, "deliveryNote": "PGH-002", "lines": [{**line, "damagedQuantity": 0}]}, status=201)
call(f"/receipts/{second['id']}/reject", "POST", manager, {"reason": "  "}, status=400)
assert call(f"/receipts/{second['id']}/reject", "POST", manager, {"reason": "Sai chứng từ"})["status"] == "REJECTED"
assert stock(manager, "BINH-NUOC")["onHand"] == 7, "Từ chối không cộng tồn"
assert [r["code"] for r in call("/receipts", token=clerk)][:2] == [second["code"], first["code"]]

# Xóa: chưa dùng và không tồn thì xóa hẳn; đã có chứng từ thì ngưng áp dụng, chặn phiếu mới, mở lại được.
call("/items", "POST", manager, {**bottle, "sku": "TAM"}, status=201)
call("/items/TAM", "DELETE", manager, status=204)
assert stock(manager, "TAM") is None
call("/items/BINH-NUOC", "DELETE", clerk, status=403)
assert call("/items/BINH-NUOC", "DELETE", manager)["isActive"] is False
assert stock(manager, "BINH-NUOC")["onHand"] == 7, "Ngưng áp dụng giữ nguyên tồn"
assert "ngưng áp dụng" in call("/requests", "POST", requester, request, status=400)["title"]
call("/receipts", "POST", clerk, {**receipt, "isolationArea": "Kệ C"}, status=400)
assert call("/items/BINH-NUOC/reactivate", "POST", manager)["isActive"] is True
assert call("/requests", "POST", requester, request, status=201)["status"] == "PENDING"
print("verify-catalog: OK")
