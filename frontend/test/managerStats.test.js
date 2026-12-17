import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyMoves, monthChange, previousMonth, supplierRows } from '../src/features/admin/managerStats.js'

test('previousMonth rolls over the year', () => {
  assert.equal(previousMonth('2026-01'), '2025-12')
  assert.equal(previousMonth('2026-12'), '2026-11')
})

test('monthChange compares this month with last month in Vietnam time', () => {
  // 2026-11-30T18:00Z là 01/12 giờ Việt Nam nên tính vào tháng 12.
  const dates = ['2026-12-03T02:00:00Z', '2026-11-30T18:00:00Z', '2026-11-10T02:00:00Z', null]
  assert.deepEqual(monthChange(dates, '2026-12-16'), { percent: 100, month: 11 })
  assert.equal(monthChange(['2026-12-01T02:00:00Z'], '2026-12-16').percent, null)
})

test('dailyMoves sums approved receipts and completed issues by day and ranks issued SKUs', () => {
  const receipts = [
    { status: 'APPROVED', reviewedAt: '2026-12-16T03:00:00Z', lines: [{ acceptedQuantity: 40 }, { acceptedQuantity: 2 }] },
    { status: 'PENDING', reviewedAt: null, lines: [{ acceptedQuantity: 99 }] },
    { status: 'APPROVED', reviewedAt: '2026-11-01T03:00:00Z', lines: [{ acceptedQuantity: 7 }] },
  ]
  const issues = [
    { status: 'COMPLETED', completedAt: '2026-12-15T03:00:00Z', lines: [{ sku: 'LY', name: 'Ly', issuedQuantity: 5 }, { sku: 'SO', name: 'Sổ', issuedQuantity: 9 }] },
    { status: 'READY', completedAt: null, lines: [{ sku: 'LY', name: 'Ly', issuedQuantity: null }] },
  ]
  const { series, top } = dailyMoves(receipts, issues, '2026-12-16', 7)
  assert.equal(series.length, 7)
  assert.equal(series[0].date, '2026-12-10')
  assert.deepEqual(series.at(-1), { date: '2026-12-16', receipt: 42, issue: 0 })
  assert.deepEqual(series.at(-2), { date: '2026-12-15', receipt: 0, issue: 14 })
  assert.deepEqual(top.map(row => row.sku), ['SO', 'LY'])
})

test('supplierRows merges names case-insensitively and keeps first-seen codes', () => {
  const rows = supplierRows([
    { supplierName: 'Gốm sứ Minh An', createdAt: '2026-12-02T03:00:00Z' },
    { supplierName: 'Quà tặng  Phương Nam ', createdAt: '2026-12-01T03:00:00Z' },
    { supplierName: 'gốm sứ minh an', createdAt: '2026-12-05T03:00:00Z' },
    { supplierName: '  ', createdAt: '2026-12-06T03:00:00Z' },
  ])
  assert.deepEqual(rows, [
    { code: 'NCC-001', name: 'Quà tặng Phương Nam', receipts: 1, lastDate: '01/12/2026' },
    { code: 'NCC-002', name: 'Gốm sứ Minh An', receipts: 2, lastDate: '05/12/2026' },
  ])
})
