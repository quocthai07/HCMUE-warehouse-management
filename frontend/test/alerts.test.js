import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alertKeys, countUnseen, listNotifications, markSeen, notificationText, pickAlerts } from '../src/alerts.js'

const event = (id, entityType, entityId, action, status, reason = null) =>
  ({ id, entityType, entityId, action, status, reason, occurredAt: '2026-01-02T03:04:05Z' })
const data = {
  items: [{ sku: 'LY-SU', isLowStock: true }, { sku: 'SO-TAY', isLowStock: false }],
  notifications: [event(9, 'STOCK_ISSUE', 4, 'APPROVE', 'READY'), event(8, 'STOCK_REQUEST', 12, 'REJECT', 'REJECTED', 'Sai mục đích')],
}

test('Cảnh báo tồn thấp chỉ dành cho thủ kho và quản lý; thông báo phiếu theo máy chủ', () => {
  for (const role of ['CLERK', 'MANAGER']) assert.deepEqual(pickAlerts(data, role).items.map(item => item.sku), ['LY-SU'])
  assert.deepEqual(pickAlerts(data, 'REQUESTER').items, [])
  assert.deepEqual(pickAlerts(data, 'REQUESTER').notifications, data.notifications)
})

test('Thông báo kiểm kê dẫn đến biên bản KK, bỏ qua loại chưa hỗ trợ', () => {
  const stocktake = event(10, 'STOCKTAKE', 1, 'APPROVE', 'APPROVED')
  assert.deepEqual(pickAlerts({ items: [], notifications: [stocktake, event(11, 'UNKNOWN', 3)] }, 'MANAGER').notifications, [stocktake])
  assert.equal(notificationText(stocktake).page, 'stocktake')
  assert.equal(notificationText(stocktake).code, 'KK-0001')
})

test('Thông báo dẫn đúng phiếu, viết bằng lời và kèm lý do', () => {
  assert.deepEqual(notificationText(data.notifications[1]), {
    page: 'requests', mode: '12', code: 'DX-0012', title: 'Đề nghị DX-0012 bị từ chối', reason: 'Sai mục đích',
  })
  assert.equal(notificationText(data.notifications[0]).title, 'Phiếu xuất PX-0004 đã được duyệt')
  const receipt = notificationText(event(11, 'STOCK_RECEIPT', 3, 'THAO_TAC_MOI', 'PENDING'))
  assert.deepEqual([receipt.page, receipt.mode, receipt.title], ['receipts', '3', 'Phiếu nhập PN-0003 có cập nhật'])
})

test('Đọc thông báo từ /notifications', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => 'jwt-1' } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete globalThis.sessionStorage
  })
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ items: data.notifications, page: 1, pageSize: 50, total: 2 }))
  assert.deepEqual(await listNotifications(), data.notifications)
  assert.equal(fetch.mock.calls[0].arguments[0], '/api/notifications?page=1&pageSize=50')
})

test('Chấm đỏ: chỉ đếm mục chưa xem, báo lại khi có sự kiện mới', t => {
  const store = new Map()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })

  const before = alertKeys(pickAlerts(data, 'CLERK'))
  assert.equal(countUnseen(before, 1), 3)
  markSeen(before, 1)
  assert.equal(countUnseen(before, 1), 0)
  assert.equal(countUnseen(before, 2), 3, 'mỗi tài khoản có danh sách đã xem riêng')

  const later = { ...data, notifications: [event(12, 'STOCK_ISSUE', 4, 'COMPLETE', 'COMPLETED'), ...data.notifications] }
  assert.equal(countUnseen(alertKeys(pickAlerts(later, 'CLERK')), 1), 1)
})
