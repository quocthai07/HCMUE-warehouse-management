import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createIssue, approveIssue, completeIssue, rejectIssue, getIssue } from '../src/features/issues/issueApi.js'
import { documentId, lineErrors, toVietnamIso } from '../src/features/issues/issueFormat.js'

test('Chuẩn hóa mã long và giờ Việt Nam', () => {
  assert.equal(documentId('px-0007', 'PX'), '7')
  assert.equal(documentId('9223372036854775807', 'DX'), '9223372036854775807')
  for (const bad of ['PX-0', '9223372036854775808', '-1', 'DX-0010', '3e2', '../1']) {
    assert.throws(() => documentId(bad, 'PX'))
  }
  assert.equal(toVietnamIso('2026-12-14T07:15'), '2026-12-14T07:15:00+07:00')

})

test('Năm API gửi đúng đường dẫn, Bearer và JSON, giữ chi tiết lỗi theo SKU', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: key => key === 'accessToken' ? 'test-token' : null } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete globalThis.sessionStorage
  })
  const calls = []
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method ?? 'GET', options.body ? JSON.parse(options.body) : null])
    assert.equal(options.headers.Authorization, 'Bearer test-token')
    return Response.json({ id: 4, code: 'PX-0004', status: 'PENDING', lines: [] })
  })
  const prepared = { preparedInFull: true, lines: [{ sku: 'LY', preparedQuantity: 5 }] }
  const completed = { deliveredInFull: true, signedReceipt: true, conditionNote: 'Tốt', leftAt: '2026-12-14T12:30:00+07:00', notes: null, lines: [{ sku: 'LY', issuedQuantity: 5 }] }
  await createIssue('DX-0003', prepared)
  await getIssue('PX-0004')
  await approveIssue(4)
  await completeIssue(4, completed)
  await rejectIssue(5, 'Hủy')
  assert.deepEqual(calls, [
    ['/api/requests/3/issues', 'POST', prepared],
    ['/api/issues/4', 'GET', null],
    ['/api/issues/4/approve', 'POST', null],
    ['/api/issues/4/complete', 'POST', completed],
    ['/api/issues/5/reject', 'POST', { reason: 'Hủy' }],
  ])
  fetch.mock.mockImplementation(async () => Response.json({
    title: 'Thiếu hàng', code: 'INSUFFICIENT_STOCK', items: [{ sku: 'LY', requested: 5, available: 2 }],
  }, { status: 409 }))
  await assert.rejects(approveIssue(4), err => err.status === 409 && err.code === 'INSUFFICIENT_STOCK' && lineErrors(err).LY === 'Cần 5, còn 2')
  fetch.mock.mockImplementation(async () => new Response('<html></html>'))
  await assert.rejects(getIssue(4), /định dạng/)
})
