import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alertKeys, countUnseen, markSeen, pickAlerts } from '../src/alerts.js'

const data = {
  items: [{ sku: 'LY-SU', isLowStock: true }, { sku: 'SO-TAY', isLowStock: false }],
  requests: [
    { code: 'DX-0001', status: 'PENDING', requesterId: 1, issueId: null },
    { code: 'DX-0002', status: 'APPROVED', requesterId: 9, issueId: null },
    { code: 'DX-0003', status: 'APPROVED', requesterId: 1, issueId: 4 },
  ],
}
const codes = alerts => alerts.requests.map(request => request.code)

test('Thông báo theo vai trò; người yêu cầu thấy cả đề xuất vừa lập', () => {
  assert.deepEqual(codes(pickAlerts(data, 'MANAGER', 3)), ['DX-0001'])
  assert.deepEqual(codes(pickAlerts(data, 'CLERK', 2)), ['DX-0002'])
  assert.deepEqual(codes(pickAlerts(data, 'REQUESTER', 1)), ['DX-0001', 'DX-0003'])
  assert.deepEqual(pickAlerts(data, 'REQUESTER', 1).items, [], 'người yêu cầu không nhận cảnh báo tồn thấp')
  assert.deepEqual(pickAlerts(data, 'MANAGER', 3).items.map(item => item.sku), ['LY-SU'])
})

test('Chấm đỏ: chỉ đếm mục chưa xem, báo lại khi trạng thái đổi', t => {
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

  const before = alertKeys(pickAlerts(data, 'REQUESTER', 1))
  assert.equal(countUnseen(before, 1), 2)
  markSeen(before, 1)
  assert.equal(countUnseen(before, 1), 0)
  assert.equal(countUnseen(before, 2), 2, 'mỗi tài khoản có danh sách đã xem riêng')

  const approved = { ...data, requests: data.requests.map(r => (r.code === 'DX-0001' ? { ...r, status: 'APPROVED' } : r)) }
  assert.equal(countUnseen(alertKeys(pickAlerts(approved, 'REQUESTER', 1)), 1), 1)
})
