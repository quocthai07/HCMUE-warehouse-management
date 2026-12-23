import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createItem, deactivateItem, itemProblem, reactivateItem, updateItem } from '../src/features/inventory/itemApi.js'
import { approveReceipt, createReceipt, lineHasDiscrepancy, receiptLineProblem, rejectReceipt } from '../src/features/receipts/receiptApi.js'

const item = { sku: 'BINH-NUOC', name: 'Bình nước', unit: 'Cái', categoryId: 1, minimumStock: 2, isActive: true }
const receipt = { id: 3, code: 'PN-0003', status: 'PENDING', lines: [] }

test('Kiểm tra mặt hàng giống ItemService', () => {
  const ok = { sku: 'binh-nuoc', name: 'Bình', categoryId: '1', unit: 'Cái', specification: '', minimumStock: '0', reason: 'Mẫu mới' }
  assert.equal(itemProblem(ok, true), '')
  assert.match(itemProblem({ ...ok, sku: '-AB' }, true), /SKU/)
  assert.match(itemProblem({ ...ok, sku: 'A'.repeat(33) }, true), /SKU/)
  assert.equal(itemProblem({ ...ok, sku: '' }, false), '', 'sửa không kiểm SKU')
  assert.match(itemProblem({ ...ok, name: '  ' }, true), /tên/)
  assert.match(itemProblem({ ...ok, categoryId: '' }, true), /nhóm/)
  for (const bad of ['-1', '1.5', '']) assert.match(itemProblem({ ...ok, minimumStock: bad }, true), /Ngưỡng/)
  assert.match(itemProblem({ ...ok, reason: ' ' }, false), /lý do/)
})

test('RBTV6: thực nhận = đạt + lỗi, giao thừa hoặc thiếu là chênh lệch', () => {
  const line = { sku: 'LY-SU', documentQuantity: '10', receivedQuantity: '10', acceptedQuantity: '10', damagedQuantity: '0' }
  assert.equal(receiptLineProblem(line), '')
  assert.equal(lineHasDiscrepancy(line), false)
  for (const [received, accepted, damaged] of [['5', '5', '0'], ['12', '12', '0'], ['10', '8', '2']]) {
    const uneven = { ...line, receivedQuantity: received, acceptedQuantity: accepted, damagedQuantity: damaged }
    assert.equal(receiptLineProblem(uneven), '')
    assert.equal(lineHasDiscrepancy(uneven), true)
  }
  assert.match(receiptLineProblem({ ...line, damagedQuantity: '3' }), /phải bằng/)
  assert.match(receiptLineProblem({ ...line, documentQuantity: '0' }), /chứng từ/)
  assert.match(receiptLineProblem({ ...line, damagedQuantity: '' }), /không âm/)
  assert.match(receiptLineProblem({ ...line, sku: '' }), /chọn mặt hàng/)
})

test('Gọi đúng API mặt hàng và phiếu nhập, gửi kèm lý do', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: key => (key === 'accessToken' ? 'test-token' : null) },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete globalThis.sessionStorage
  })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method ?? 'GET', JSON.parse(options.body ?? '{}').reason, options.headers['If-Match']])
    return Response.json(url.includes('/receipts') ? receipt : item)
  })
  await createItem(item)
  await updateItem('BINH NUOC', item)
  await deactivateItem('BINH-NUOC', 'Hết mẫu')
  await reactivateItem('BINH-NUOC', 'Có mẫu mới')
  await createReceipt({ lines: [] })
  await approveReceipt('PN-0003', 1)
  await rejectReceipt(3, 'Sai chứng từ', 2)
  assert.deepEqual(calls, [
    ['/api/items', 'POST', undefined, undefined],
    ['/api/items/BINH%20NUOC', 'PUT', undefined, undefined],
    ['/api/items/BINH-NUOC/deactivate', 'POST', 'Hết mẫu', undefined],
    ['/api/items/BINH-NUOC/reactivate', 'POST', 'Có mẫu mới', undefined],
    ['/api/receipts', 'POST', undefined, undefined],
    ['/api/receipts/3/approve', 'POST', undefined, '"1"'],
    ['/api/receipts/3/reject', 'POST', 'Sai chứng từ', '"2"'],
  ])
})
