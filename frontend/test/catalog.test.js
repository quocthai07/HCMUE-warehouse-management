import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createItem, deleteItem, itemProblem, reactivateItem, updateItem } from '../src/features/inventory/itemApi.js'
import { approveReceipt, createReceipt, receiptLineProblem, rejectReceipt } from '../src/features/receipts/receiptApi.js'

const item = { sku: 'BINH-NUOC', name: 'Bình nước', unit: 'Cái', categoryId: 1, minimumStock: 2, isActive: true }
const receipt = { id: 3, code: 'PN-0003', status: 'PENDING', lines: [] }

test('Kiểm tra mặt hàng giống ItemService', () => {
  const ok = { sku: 'binh-nuoc', name: 'Bình', categoryId: '1', unit: 'Cái', specification: '', minimumStock: '0' }
  assert.equal(itemProblem(ok, true), '')
  assert.match(itemProblem({ ...ok, sku: '-AB' }, true), /SKU/)
  assert.match(itemProblem({ ...ok, sku: 'A'.repeat(33) }, true), /SKU/)
  assert.equal(itemProblem({ ...ok, sku: '' }, false), '', 'sửa không kiểm SKU')
  assert.match(itemProblem({ ...ok, name: '  ' }, true), /tên/)
  assert.match(itemProblem({ ...ok, categoryId: '' }, true), /nhóm/)
  for (const bad of ['-1', '1.5', '']) assert.match(itemProblem({ ...ok, minimumStock: bad }, true), /Ngưỡng/)
})

test('RBTV6: thực nhận = đạt + lỗi, không vượt chứng từ', () => {
  const line = { sku: 'LY-SU', documentQuantity: '10', acceptedQuantity: '8', damagedQuantity: '2' }
  assert.equal(receiptLineProblem(line), '')
  assert.equal(receiptLineProblem({ ...line, acceptedQuantity: '5' }), '', 'giao thiếu được phép')
  assert.match(receiptLineProblem({ ...line, damagedQuantity: '3' }), /vượt/)
  assert.match(receiptLineProblem({ ...line, documentQuantity: '0' }), /chứng từ/)
  assert.match(receiptLineProblem({ ...line, damagedQuantity: '' }), /không âm/)
  assert.match(receiptLineProblem({ ...line, sku: '' }), /chọn mặt hàng/)
})

test('Gọi đúng API mặt hàng và phiếu nhập; xóa hẳn trả null', async t => {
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
    calls.push([url, options.method ?? 'GET'])
    if (options.method === 'DELETE') return new Response(null, { status: 204 })
    return Response.json(url.includes('/receipts') ? receipt : item)
  })
  await createItem(item)
  await updateItem('BINH NUOC', item)
  assert.equal(await deleteItem('BINH-NUOC'), null)
  await reactivateItem('BINH-NUOC')
  await createReceipt({ lines: [] })
  await approveReceipt('PN-0003')
  await rejectReceipt(3, 'Sai chứng từ')
  assert.deepEqual(calls, [
    ['/api/items', 'POST'],
    ['/api/items/BINH%20NUOC', 'PUT'],
    ['/api/items/BINH-NUOC', 'DELETE'],
    ['/api/items/BINH-NUOC/reactivate', 'POST'],
    ['/api/receipts', 'POST'],
    ['/api/receipts/3/approve', 'POST'],
    ['/api/receipts/3/reject', 'POST'],
  ])
})
