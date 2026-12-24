import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deleteItem } from '../src/features/inventory/itemApi.js'
import { listIssues } from '../src/features/issues/issueApi.js'
import { loadIssueRows } from '../src/features/issues/issueRows.js'
import { listRequesters } from '../src/features/requests/requestApi.js'
import { requestProgress } from '../src/features/requests/requestFormat.js'
import { changedStock, countRows } from '../src/features/stocktake/countSheet.js'
import { buildEventAlerts, filterVisibleAlerts } from '../src/notifications.js'
import { getUser } from '../src/features/admin/adminApi.js'

function server(t, respond) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => 'ui-token' } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete globalThis.sessionStorage
  })
  return t.mock.method(globalThis, 'fetch', (path, options) => {
    assert.equal(options.headers.Authorization, 'Bearer ui-token')
    return respond(path, options)
  })
}

const item = { sku: 'LY', onHand: 12, reserved: 2, isActive: true, unit: 'Cái' }
const issue = { id: 5, requestId: 8, code: 'PX-0005', requestCode: 'DX-0008', status: 'NEEDS_INFO', lines: [] }

test('BM03 đọc danh sách một lần, giữ đề nghị chưa xuất và nối theo requestId', async t => {
  const fetch = server(t, path => Response.json(path === '/api/requests' ? [
    { id: 7, code: 'DX-0007', status: 'APPROVED', lines: [] },
    { id: 8, code: 'DX-0008', issueId: 5, status: 'APPROVED', lines: [] },
  ] : [issue]))
  const rows = await loadIssueRows()
  assert.equal(rows[0].issue, null)
  assert.deepEqual(rows[1].issue, issue)
  assert.deepEqual(fetch.mock.calls.map(c => c.arguments[0]), ['/api/requests', '/api/issues'])
  assert.deepEqual(await listIssues(undefined, 'NEEDS_INFO'), [issue])
  assert.equal(fetch.mock.calls.at(-1).arguments[0], '/api/issues?status=NEEDS_INFO')
})

test('BM01 phân biệt xóa mặt hàng chưa dùng với ngưng áp dụng để bảo toàn chứng từ', async t => {
  server(t, (path, options) => {
    assert.equal(options.method, 'DELETE')
    return path === '/api/items/LY' ? Response.json({ ...item, isActive: false }) : new Response(null, { status: 204 })
  })
  assert.equal((await deleteItem('LY')).isActive, false)
  assert.equal(await deleteItem('NEW'), null)
})

test('Danh sách người yêu cầu của thủ kho và hồ sơ quản trị dùng hai API khác nhau', async t => {
  const person = { id: 7, fullName: 'Nguyễn An', department: 'Khoa CNTT' }
  const fetch = server(t, path => Response.json(path === '/api/requesters' ? [person] : { ...person, role: 'REQUESTER' }))
  assert.deepEqual(await listRequesters(), [person])
  assert.equal((await getUser(7)).role, 'REQUESTER')
  assert.deepEqual(fetch.mock.calls.map(c => c.arguments[0]), ['/api/requesters', '/api/users/7'])
})

test('Người yêu cầu thấy tiến độ xuất và hàng vẫn giữ chỗ khi BM03 bị trả về', () => {
  const base = { status: 'APPROVED', issueId: 5, lines: [{ quantity: 3 }] }
  for (const [issueStatus, label] of Object.entries({ NEEDS_INFO: 'Chờ bổ sung', READY: 'Sẵn sàng bàn giao', REJECTED: 'Phiếu xuất bị từ chối' })) {
    const { steps, lines } = requestProgress({ ...base, issueStatus })
    assert.equal(steps.at(-1).label, label)
    assert.equal(lines[0].reserved, 3)
  }
})

test('Thông báo trả bổ sung hai lần không trùng khóa hay hiện cho vai trò không có quyền', () => {
  const events = [19, 21].map(id => ({ id, entityId: 5, entityType: 'STOCK_ISSUE', action: 'REQUEST_INFO', occurredAt: '2026-12-23T04:00:00Z' }))
  const alerts = buildEventAlerts(events, 'CLERK')
  assert.equal(new Set(alerts.map(a => a.key)).size, 2)
  assert.deepEqual(buildEventAlerts(events, 'REQUESTER'), [])
  assert.ok(!filterVisibleAlerts({ events: events.slice(1) }, { role: 'CLERK' })(alerts[0]))
})

test('BM05 không tự coi ô trống là khớp sổ, chấp nhận đếm bằng 0 và cảnh báo giữ chỗ', () => {
  const row = raw => countRows([item], { LY: raw })[0]
  assert.equal(row('').diff, null)
  assert.equal(row('0').diff, -12)
  assert.equal(row('0').belowReserved, true)
  assert.equal(row('12').diff, 0)
  for (const raw of ['-1', '0.1', '2147483648']) assert.equal(row(raw).invalid, true)
})

test('Mở lại bản nháp phát hiện thay đổi tồn, đơn vị, giữ chỗ hoặc phạm vi hàng', () => {
  assert.equal(changedStock([item], [{ ...item }]), false)
  for (const patch of [{ onHand: 13 }, { reserved: 1 }, { isActive: false }, { unit: 'Bộ' }]) {
    assert.equal(changedStock([item], [{ ...item, ...patch }]), true)
  }
})
