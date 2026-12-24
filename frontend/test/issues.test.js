import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyAction, createInitialState, reportRows } from '../src/warehouse.js'
import { createIssue, approveIssue, completeIssue, getIssue } from '../src/features/issues/issueApi.js'
import { documentId, initialDeparture, lineErrors, issueRole, leftAtIso, toVietnamIso } from '../src/features/issues/issueFormat.js'

const create = {
  kind: 'createDocument',
  doc: {
    type: 'issue', requestId: 'DX-0002', preparedInFull: true,
    lines: [{ sku: 'HCM-LY-01', qty: 30 }, { sku: 'HCM-BINH-01', qty: 10 }],
  },
}

test('BM03 chỉ lập một lần từ đề xuất đã duyệt và khớp mọi dòng', () => {
  const initial = createInitialState()
  const [manager, keeper] = initial.users
  assert.throws(() => applyAction(initial, manager, create), /quyền/)
  for (const fields of [{ preparedInFull: false }, { requestId: 'DX-0001' }, { lines: create.doc.lines.slice(1) }]) {
    assert.throws(() => applyAction(initial, keeper, { ...create, doc: { ...create.doc, ...fields } }))
  }
  const pending = applyAction(initial, keeper, create)
  assert.throws(() => applyAction(pending, keeper, create), /đã có/)
  assert.deepEqual(pending.items, initial.items)
})

test('Duyệt chưa trừ tồn, bàn giao đủ có ký nhận trừ tồn một lần và đóng BM02', () => {
  const initial = createInitialState()
  const [manager, keeper] = initial.users
  const pending = applyAction(initial, keeper, create)
  const id = pending.documents[0].id
  const review = { kind: 'reviewDocument', id, decision: 'approve' }
  assert.throws(() => applyAction(pending, keeper, review), /quyền/)
  const ready = applyAction(pending, manager, review)
  assert.deepEqual(ready.items, initial.items)
  const handover = {
    kind: 'handover', id, signedReceipt: true, deliveredInFull: true,
    conditionNote: 'Nguyên vẹn', leftAt: new Date().toISOString(),
    lines: create.doc.lines.map(line => ({ sku: line.sku, issuedQuantity: line.qty })),
  }
  for (const changes of [{ signedReceipt: false }, { deliveredInFull: false }, { conditionNote: ' ' }, { leftAt: '2020-01-01' }, { lines: handover.lines.slice(1) }]) {
    assert.throws(() => applyAction(ready, keeper, { ...handover, ...changes }))
  }
  const done = applyAction(ready, keeper, handover)
  assert.equal(done.documents.find(d => d.id === create.doc.requestId).status, 'completed')
  assert.equal(done.documents.find(d => d.id === id).status, 'completed')
  assert.throws(() => applyAction(done, keeper, handover))
  for (const { sku, qty } of create.doc.lines) {
    const before = initial.items.find(item => item.sku === sku)
    const after = done.items.find(item => item.sku === sku)
    assert.equal(after.onHand, before.onHand - qty)
    assert.equal(after.reserved, before.reserved - qty)
    assert.equal(reportRows(done, { sku })[0].closing, after.onHand)
  }
})

test('Giờ rời kho mặc định giữ đúng thời điểm mở phiếu, kể cả khi đổi ngày ở Việt Nam', () => {
  const now = new Date('2026-12-22T17:00:42.567Z')
  const departure = initialDeparture(now)
  assert.equal(departure.input, '2026-12-23T00:00:42')
  assert.equal(departure.iso, now.toISOString())
})

test('Khi nhập giây, chỉ bù phần nhỏ hơn một giây của mốc duyệt', () => {
  const approvedAt = '2026-12-22T17:00:30.123456Z'
  assert.equal(leftAtIso('2026-12-23T00:00:30', approvedAt), approvedAt)
  const subMillisecond = '2026-12-22T17:00:30.000456Z'
  assert.equal(leftAtIso('2026-12-23T00:00:30', subMillisecond), subMillisecond)
  assert.equal(leftAtIso('2026-12-23T00:00:31', approvedAt), '2026-12-23T00:00:31+07:00')
  assert.equal(leftAtIso('2026-12-23T00:00:29', approvedAt), '2026-12-23T00:00:29+07:00')
  assert.equal(leftAtIso('2026-12-22T23:59:59', approvedAt), '2026-12-22T23:59:59+07:00')
})

test('Rời kho cùng phút với lúc duyệt không bị tính là sớm hơn', () => {
  const approvedAt = '2026-12-22T17:00:30.123456Z' // 00:00:30 ngày 23 giờ Việt Nam
  assert.equal(leftAtIso('2026-12-23T00:00', approvedAt), approvedAt)
  assert.equal(leftAtIso('2026-12-23T00:01', approvedAt), '2026-12-23T00:01:00+07:00')
  assert.equal(leftAtIso('2026-12-22T23:59', approvedAt), '2026-12-22T23:59:00+07:00', 'sớm thật thì để máy chủ báo lỗi')
  assert.equal(leftAtIso('2026-12-23T00:00', undefined), '2026-12-23T00:00:00+07:00')
})

test('Chuẩn hóa mã long, vai trò và giờ Việt Nam', () => {
  assert.equal(documentId('px-0007', 'PX'), '7')
  assert.equal(documentId('9223372036854775807', 'DX'), '9223372036854775807')
  for (const bad of ['PX-0', '9223372036854775808', '-1', 'DX-0010', '3e2', '../1']) {
    assert.throws(() => documentId(bad, 'PX'))
  }
  assert.equal(toVietnamIso('2026-12-14T07:15'), '2026-12-14T07:15:00+07:00')
  assert.equal(issueRole('invalid'), null)
  const payload = Buffer.from(JSON.stringify({ roles: ['CLERK'] })).toString('base64url')
  assert.equal(issueRole('test.' + payload + '.test'), 'CLERK')
})

test('Bốn API gửi đúng đường dẫn, Bearer và JSON, giữ chi tiết lỗi theo SKU', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: key => key === 'accessToken' ? 'test-token' : null } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete globalThis.sessionStorage
  })
  const calls = []
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method ?? 'GET', options.body ? JSON.parse(options.body) : null, options.headers['If-Match']])
    assert.equal(options.headers.Authorization, 'Bearer test-token')
    return Response.json({ id: 4, code: 'PX-0004', status: 'PENDING', lines: [] })
  })
  const prepared = { preparedInFull: true, lines: [{ sku: 'LY', preparedQuantity: 5 }] }
  const completed = { deliveredInFull: true, signedReceipt: true, conditionNote: 'Tốt', leftAt: '2026-12-14T12:30:00+07:00', notes: null, lines: [{ sku: 'LY', issuedQuantity: 5 }] }
  await createIssue('DX-0003', prepared)
  await getIssue('PX-0004')
  await approveIssue(4, 1)
  await completeIssue(4, completed, 2)
  assert.deepEqual(calls, [
    ['/api/requests/3/issues', 'POST', prepared, undefined],
    ['/api/issues/4', 'GET', null, undefined],
    ['/api/issues/4/approve', 'POST', null, '"1"'],
    ['/api/issues/4/complete', 'POST', completed, '"2"'],
  ])
  fetch.mock.mockImplementation(async () => Response.json({
    title: 'Thiếu hàng', code: 'INSUFFICIENT_STOCK', items: [{ sku: 'LY', requested: 5, available: 2 }],
  }, { status: 409 }))
  await assert.rejects(approveIssue(4, 1), err => err.status === 409 && err.code === 'INSUFFICIENT_STOCK' && lineErrors(err).LY === 'Cần 5, còn 2')
  fetch.mock.mockImplementation(async () => new Response('<html></html>'))
  await assert.rejects(getIssue(4), /định dạng/)
})
