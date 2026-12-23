import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildNotifications,
  buildReadHistory,
  fetchNotifications,
  filterVisibleAlerts,
  mergeAlertHistory,
  mergeUnreadCache,
  pruneSeenKeys,
  saveSeenKeys,
  updateLowStockEpisodes,
} from '../src/notifications.js'

function fakeBrowser(t) {
  const local = new Map()
  const session = new Map([['accessToken', 'jwt-test']])
  const saved = ['localStorage', 'sessionStorage', 'window'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  const storageObj = map => ({
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
  })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storageObj(local) })
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storageObj(session) })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: Object.assign(new EventTarget(), { localStorage: storageObj(local) }),
  })
  t.after(() => {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  return { local, session }
}

const sampleItems = [
  { sku: 'GIFT-01', name: 'Ly sứ HCMUE', unit: 'Cái', onHand: 5, minimumStock: 10, isLowStock: true },
  { sku: 'GIFT-02', name: 'Sổ tay', unit: 'Quyển', onHand: 50, minimumStock: 10, isLowStock: false },
]

const sampleRequests = [
  { id: 1, code: 'DX-0001', status: 'PENDING', requesterId: 10, purpose: 'Hội nghị khoa học', receiver: 'Khoa CNTT', createdAt: '2026-12-16T08:00:00Z', issueId: null },
  { id: 2, code: 'DX-0002', status: 'APPROVED', requesterId: 10, purpose: 'Đón đoàn khách', receiver: 'Phòng HTQT', createdAt: '2026-12-16T07:00:00Z', reviewedAt: '2026-12-16T09:00:00Z', issueId: null },
  {
    id: 3, code: 'DX-0003', status: 'APPROVED', requesterId: 10, purpose: 'Lễ tốt nghiệp', receiver: 'Phòng Đào tạo',
    createdAt: '2026-12-16T06:00:00Z', reviewedAt: '2026-12-16T09:30:00Z',
    issueId: 21, issueStatus: 'PENDING', issueCreatedAt: '2026-12-16T10:00:00Z',
  },
  { id: 4, code: 'DX-0004', status: 'REJECTED', requesterId: 10, purpose: 'Quà sự kiện', receiver: 'Đoàn trường', createdAt: '2026-12-16T05:00:00Z', reviewedAt: '2026-12-16T08:30:00Z', rejectionReason: 'Thiếu kế hoạch', issueId: null },
  {
    id: 5, code: 'DX-0005', status: 'COMPLETED', requesterId: 10, purpose: 'Hội thảo', receiver: 'Khoa Toán',
    createdAt: '2026-12-16T04:00:00Z', reviewedAt: '2026-12-16T09:00:00Z',
    issueId: 22, issueStatus: 'COMPLETED', issueCreatedAt: '2026-12-16T10:00:00Z', issueApprovedAt: '2026-12-16T11:00:00Z', issueCompletedAt: '2026-12-16T15:00:00Z',
  },
  { id: 6, code: 'DX-0006', status: 'APPROVED', requesterId: 99, purpose: 'Của người khác', receiver: 'Khoa Lý', createdAt: '2026-12-16T04:00:00Z', issueId: null },
  {
    id: 7, code: 'DX-0007', status: 'APPROVED', requesterId: 99, purpose: 'Xuất sẵn sàng', receiver: 'Khoa Hóa',
    createdAt: '2026-12-16T04:00:00Z', reviewedAt: '2026-12-16T08:00:00Z',
    issueId: 23, issueStatus: 'READY', issueCreatedAt: '2026-12-16T09:00:00Z', issueApprovedAt: '2026-12-16T10:20:00Z',
  },
]

const sampleReceipts = [
  { id: 31, code: 'PN-0031', status: 'PENDING', supplier: 'NCC Minh Long', deliveryDocNo: 'HD-01', createdAt: '2026-12-16T10:05:00Z', lines: [{}] },
  { id: 32, code: 'PN-0032', status: 'APPROVED', supplier: 'NCC Thiên Long', deliveryDocNo: 'HD-02', reviewedAt: '2026-12-16T10:10:00Z', lines: [{}] },
  { id: 33, code: 'PN-0033', status: 'REJECTED', supplier: 'NCC ABC', deliveryDocNo: 'HD-03', reviewedAt: '2026-12-16T10:12:00Z', rejectionReason: 'Sai số lượng', lines: [{}] },
]

test('MANAGER nhận thông báo BM02/BM03/BM04/tồn thấp và đúng mốc thời gian hoàn tất BM03', () => {
  const alerts = buildNotifications({
    role: 'MANAGER',
    userId: 3,
    items: sampleItems,
    requests: sampleRequests,
    receipts: sampleReceipts,
    lowStockEpisodes: { 'GIFT-01': 1 },
  })
  const keys = alerts.map(a => a.key)
  assert.ok(keys.some(k => k.startsWith('req-1-PENDING-')))
  assert.ok(keys.some(k => k.startsWith('issue-21-PENDING-')))
  assert.ok(keys.some(k => k.startsWith('issue-22-COMPLETED-')))
  assert.ok(keys.some(k => k.startsWith('receipt-31-PENDING-')))
  assert.ok(keys.includes('low-GIFT-01-ep1'))
  assert.ok(!keys.some(k => k.startsWith('issue-23-READY-')))
  assert.ok(!keys.some(k => k.startsWith('receipt-32-APPROVED-')))

  // Mục 2.5: BM03 COMPLETED phải dùng issueCompletedAt (15:00), không dùng reviewedAt (09:00).
  const completedIssue = alerts.find(a => a.key.startsWith('issue-22-COMPLETED-'))
  assert.equal(completedIssue.at, Date.parse('2026-12-16T15:00:00Z'))
})

test('CLERK nhận thông báo BM02 chờ lập phiếu, BM03 READY (đúng approvedAt), BM04 đã duyệt/từ chối và tồn thấp', () => {
  const alerts = buildNotifications({
    role: 'CLERK',
    userId: 2,
    items: sampleItems,
    requests: sampleRequests,
    receipts: sampleReceipts,
    lowStockEpisodes: { 'GIFT-01': 1 },
  })
  const keys = alerts.map(a => a.key)
  assert.ok(keys.some(k => k.startsWith('req-2-APPROVED-')))
  assert.ok(keys.some(k => k.startsWith('req-6-APPROVED-')))
  assert.ok(keys.some(k => k.startsWith('issue-23-READY-')))
  assert.ok(keys.some(k => k.startsWith('receipt-32-APPROVED-')))
  assert.ok(keys.some(k => k.startsWith('receipt-33-REJECTED-')))
  assert.ok(keys.includes('low-GIFT-01-ep1'))
  assert.ok(!keys.some(k => k.startsWith('req-1-PENDING-')))
  assert.ok(!keys.some(k => k.startsWith('req-3-APPROVED-')))
  assert.ok(!keys.some(k => k.startsWith('issue-21-PENDING-')))
  assert.ok(!keys.some(k => k.startsWith('receipt-31-PENDING-')))

  const readyIssue = alerts.find(a => a.key.startsWith('issue-23-READY-'))
  assert.equal(readyIssue.at, Date.parse('2026-12-16T10:20:00Z'))
})

test('REQUESTER nhận thông báo chuyển trạng thái và đúng mốc thời gian issueCreatedAt / issueCompletedAt', () => {
  const alerts = buildNotifications({
    role: 'REQUESTER',
    userId: 10,
    items: sampleItems,
    requests: sampleRequests,
    receipts: sampleReceipts,
  })
  const keys = alerts.map(a => a.key)
  assert.equal(keys.length, 5)
  assert.ok(keys.some(k => k.startsWith('req-1-PENDING-')), 'người yêu cầu thấy cả phiếu vừa gửi')
  assert.ok(keys.some(k => k.startsWith('req-2-APPROVED-waiting-')))
  assert.ok(keys.some(k => k.startsWith('req-3-APPROVED-issued-21-')))
  assert.ok(keys.some(k => k.startsWith('req-4-REJECTED-')))
  assert.ok(keys.some(k => k.startsWith('req-5-COMPLETED-')))
  assert.equal(alerts.find(a => a.key.startsWith('req-3-APPROVED-issued-21-')).at, Date.parse('2026-12-16T10:00:00Z'))
  assert.equal(alerts.find(a => a.key.startsWith('req-5-COMPLETED-')).at, Date.parse('2026-12-16T15:00:00Z'))
})

test('Reset DB (tạo lại DX-0001 với thời gian mới) vẫn hiện là chưa đọc, không tự nhảy vào lịch sử', () => {
  const oldRun = buildNotifications({
    role: 'MANAGER',
    userId: 3,
    requests: [{ id: 1, code: 'DX-0001', status: 'PENDING', requesterId: 10, purpose: 'Cũ', receiver: 'Khoa A', createdAt: '2026-12-16T08:00:00Z', issueId: null }],
  })
  const seenAfterOldRun = new Set(oldRun.map(a => a.key))

  const newRunAfterDbReset = buildNotifications({
    role: 'MANAGER',
    userId: 3,
    requests: [{ id: 1, code: 'DX-0001', status: 'PENDING', requesterId: 10, purpose: 'Mới', receiver: 'Khoa B', createdAt: '2026-12-16T10:00:00Z', issueId: null }],
  })
  assert.notEqual(oldRun[0].key, newRunAfterDbReset[0].key)
  assert.equal(seenAfterOldRun.has(newRunAfterDbReset[0].key), false)
  assert.equal(mergeUnreadCache([], newRunAfterDbReset, seenAfterOldRun).length, 1)
})

test('2.1: mergeUnreadCache giữ lại thông báo chưa đọc khi chứng từ chuyển sang trạng thái tiếp theo', () => {
  const prevUnread = [
    { key: 'req-2-APPROVED-waiting', title: 'Đón đoàn khách', code: 'DX-0002', note: 'Đã duyệt', page: 'requests', mode: '2', at: 100 },
  ]
  const fresh = [
    { key: 'req-2-APPROVED-issued-21', title: 'Đón đoàn khách', code: 'DX-0002', note: 'Đang xuất', page: 'requests', mode: '2', at: 200 },
  ]
  const merged = mergeUnreadCache(prevUnread, fresh, new Set())
  assert.deepEqual(merged.map(x => x.key), ['req-2-APPROVED-issued-21', 'req-2-APPROVED-waiting'])
})

test('2.3 & 2.11: pruneSeenKeys giữ hết key hoạt động và không dính lỗi slice(-0) khi có >= 200 key hoạt động', () => {
  const manyKeys = Array.from({ length: 220 }, (_, i) => `old-${i}`)
  const active = ['old-0', 'old-5']
  const pruned = pruneSeenKeys(manyKeys, active)
  assert.ok(pruned.includes('old-0'))
  assert.ok(pruned.includes('old-5'))
  assert.equal(pruned.length, 200)

  // 200 key đang hoạt động + 3 key cũ -> chỉ giữ 200 key đang hoạt động, bỏ hết 3 key cũ.
  const active200 = Array.from({ length: 200 }, (_, i) => `act-${i}`)
  const withInactive = ['dead-1', 'dead-2', 'dead-3', ...active200]
  const prunedExact = pruneSeenKeys(withInactive, active200)
  assert.equal(prunedExact.length, 200)
  assert.ok(!prunedExact.includes('dead-1'))
  assert.ok(!prunedExact.includes('dead-3'))
})

test('2.12: mergeUnreadCache gỡ cảnh báo tồn thấp đã hết khi tải tồn kho thành công, nhưng giữ lại nếu API tồn kho lỗi', () => {
  const oldLow = { key: 'low-LY-SU-ep1', title: 'Ly sứ', code: 'LY-SU', note: 'còn 4', page: 'inventory', mode: 'sku-LY-SU', at: 0 }
  const oldDoc = { key: 'req-2-APPROVED-waiting', title: 'Đề xuất', code: 'DX-0002', note: 'Đã duyệt', page: 'requests', mode: '2', at: 100 }

  // Hàng đã nhập lên 12 (fresh không còn low-LY-SU-ep1) và inventoryLoaded = true -> gỡ oldLow, vẫn giữ oldDoc.
  const afterRestock = mergeUnreadCache([oldLow, oldDoc], [], new Set(), { inventoryLoaded: true })
  assert.deepEqual(afterRestock.map(x => x.key), ['req-2-APPROVED-waiting'])

  // Nếu API tồn kho lỗi (inventoryLoaded = false) -> không xóa oldLow.
  const whenInventoryFailed = mergeUnreadCache([oldLow, oldDoc], [], new Set(), { inventoryLoaded: false })
  assert.deepEqual(whenInventoryFailed.map(x => x.key).sort(), ['low-LY-SU-ep1', 'req-2-APPROVED-waiting'])

  // Chạm ngưỡng lại (ep2) khi inventoryLoaded = true -> chỉ hiện ep2, không còn ep1.
  const newLow = { key: 'low-LY-SU-ep2', title: 'Ly sứ', code: 'LY-SU', note: 'còn 5', page: 'inventory', mode: 'sku-LY-SU', at: 0 }
  const secondEpisode = mergeUnreadCache([oldLow], [newLow], new Set(), { inventoryLoaded: true })
  assert.deepEqual(secondEpisode.map(x => x.key), ['low-LY-SU-ep2'])
})

test('2.4: cảnh báo tồn thấp theo đợt (5 -> 4 -> 12 -> 5) không spam và không bỏ sót', () => {
  const step1 = updateLowStockEpisodes({}, [{ sku: 'LY-SU', isLowStock: true, onHand: 5 }])
  assert.equal(step1.episodesBySku['LY-SU'], 1)

  // Vẫn đang thấp (5 -> 4): giữ nguyên episode 1, không tạo thông báo trùng.
  const step2 = updateLowStockEpisodes(step1.nextState, [{ sku: 'LY-SU', isLowStock: true, onHand: 4 }])
  assert.equal(step2.episodesBySku['LY-SU'], 1)

  // Hồi phục vượt ngưỡng (4 -> 12): đóng đợt 1.
  const step3 = updateLowStockEpisodes(step2.nextState, [{ sku: 'LY-SU', isLowStock: false, onHand: 12 }])
  assert.equal(step3.episodesBySku['LY-SU'], undefined)

  // Chạm ngưỡng lại ở đúng mức cũ 5: tăng lên episode 2 -> thông báo mới!
  const step4 = updateLowStockEpisodes(step3.nextState, [{ sku: 'LY-SU', isLowStock: true, onHand: 5 }])
  assert.equal(step4.episodesBySku['LY-SU'], 2)
})

test('Chuông đọc thông báo theo quyền, giữ dữ liệu khi một nguồn lỗi và không gọi riêng từng phiếu', async t => {
  fakeBrowser(t)
  const urls = []
  const event = { id: 5, entityType: 'STOCK_RECEIPT', action: 'REQUEST_INFO', entityId: 31, reason: 'Thiếu số hóa đơn', occurredAt: '2026-12-18T03:20:00Z' }
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url)
    if (url === '/api/requests') return Response.json(sampleRequests.map(r => ({ ...r, lines: [] })))
    if (url === '/api/inventory') return Response.json(sampleItems)
    if (url.startsWith('/api/notifications')) return Response.json({ items: [event] })
    throw new Error('URL lạ ' + url)
  })
  const requester = await fetchNotifications({ role: 'REQUESTER', userId: 10 })
  assert.deepEqual(urls, ['/api/notifications?page=1&pageSize=50', '/api/requests'])
  assert.ok(requester.alerts.every(a => a.page === 'requests'))
  urls.length = 0
  const clerk = await fetchNotifications({ role: 'CLERK', userId: 3 })
  assert.deepEqual(urls, ['/api/notifications?page=1&pageSize=50', '/api/inventory'])
  assert.equal(clerk.alerts[0].note, event.reason)
  assert.equal(clerk.alerts[0].page, 'receipts')
  assert.equal(clerk.alerts[0].mode, '31')
  assert.ok(filterVisibleAlerts(clerk.nextCache, { role: 'CLERK', id: 3 })(clerk.alerts[0]))
  globalThis.fetch.mock.mockImplementation(async url => url.includes('inventory')
    ? Response.json([], { status: 500 }) : Response.json({ items: [event] }))
  const partial = await fetchNotifications({ role: 'CLERK', userId: 3, cache: clerk.nextCache })
  assert.equal(partial.inventoryLoaded, false)
  assert.match(partial.warning, /tồn kho/)
  assert.ok(partial.alerts.some(a => a.code === 'GIFT-01'))
})

test('2.8: saveSeenKeys và lịch sử đọc hợp nhất dữ liệu mới nhất trong localStorage giữa 2 tab', t => {
  fakeBrowser(t)
  // Tab A đánh dấu req-1
  saveSeenKeys(3, ['req-1'], ['req-1', 'req-2'])
  // Tab B đánh dấu req-2 mà không ghi đè req-1 của Tab A
  const merged = saveSeenKeys(3, ['req-2'], ['req-1', 'req-2'])
  assert.ok(merged.has('req-1'))
  assert.ok(merged.has('req-2'))

  const first = { key: 'req-1-PENDING', icon: 'request', title: 'A', code: 'DX-0001', note: 'Chờ duyệt', page: 'requests', mode: '1', at: 100 }
  const second = { key: 'issue-21-PENDING', icon: 'outbound', title: 'B', code: 'PX-0021', note: 'Chờ duyệt', page: 'issues', mode: '21', at: 200 }
  const activeOldSeen = { key: 'low-GIFT-01-ep1', icon: 'box', title: 'Ly sứ', code: 'GIFT-01', note: 'Tồn thấp', page: 'inventory', mode: 'sku-GIFT-01', at: 50 }

  const h1 = mergeAlertHistory([], [first], 1000)
  const h2 = mergeAlertHistory(h1, [second, first], 2000)
  const combined = buildReadHistory([activeOldSeen], new Set(['req-1-PENDING', 'issue-21-PENDING', 'low-GIFT-01-ep1']), h2)
  assert.deepEqual(combined.map(x => x.key), ['issue-21-PENDING', 'req-1-PENDING', 'low-GIFT-01-ep1'])
})

test('Khi quản lý duyệt xuất, chủ đề nghị nhận thông báo mới và mở đúng đề nghị', () => {
  const request = sampleRequests[2]
  const alerts = issue => buildNotifications({ role: 'REQUESTER', userId: 10, requests: [issue] })
  const [preparing] = alerts(request)
  const issueApprovedAt = '2026-12-16T10:45:12Z'
  const ready = { ...request, issueStatus: 'READY', issueApprovedAt }
  const [notice] = alerts(ready)
  assert.notEqual(notice.key, preparing.key)
  assert.equal(notice.at, Date.parse(issueApprovedAt))
  assert.match(notice.note, /sẵn sàng bàn giao/)
  assert.equal(notice.page, 'requests')
  assert.equal(notice.mode, String(request.id))
  assert.deepEqual(alerts({ ...ready, requesterId: 45 }), [])
})

test('Thông báo nhập dùng supplierName và deliveryNote từ StockReceiptDto', () => {
  const receipt = { id: 15, code: 'PN-0015', supplierName: 'Gốm sứ', deliveryNote: 'GH-15', lines: [] }
  for (const [role, status] of [['MANAGER', 'PENDING'], ['CLERK', 'APPROVED'], ['CLERK', 'REJECTED']]) {
    const [row] = buildNotifications({ role, receipts: [{ ...receipt, status, rejectionReason: 'Sai số lượng' }] })
    assert.equal(row.title, 'Gốm sứ')
    assert.ok(row.note.includes(status === 'REJECTED' ? 'Sai số lượng' : 'GH-15'))
    assert.equal(row.mode, '15')
    assert.equal(row.page, 'receipts')
  }
})

test('Lọc lại lịch sử theo phiên và quyền đọc hiện hành trước khi hiển thị', () => {
  const data = { requests: sampleRequests, receipts: sampleReceipts, items: sampleItems }
  const manager = buildNotifications({ ...data, role: 'MANAGER', userId: 3 })
  const visible = filterVisibleAlerts(data, { role: 'REQUESTER', id: 10 })
  assert.deepEqual(manager.filter(visible), [])
  assert.equal(visible({ page: 'requests', mode: '6' }), false)
  assert.equal(visible({ page: 'requests', mode: '1' }), true)
  assert.equal(visible({ page: 'receipts', mode: '31' }), false)
  assert.equal(filterVisibleAlerts({}, { role: 'MANAGER', id: 3 })(manager[0]), false)
})
