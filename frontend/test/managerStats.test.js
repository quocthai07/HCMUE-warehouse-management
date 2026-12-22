import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyMoves, monthChange, previousMonth } from '../src/features/admin/managerStats.js'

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

test('dailyMoves puts a document at Vietnam midnight in exactly one day', () => {
  const receipt = (reviewedAt, acceptedQuantity) => ({ status: 'APPROVED', reviewedAt, lines: [{ acceptedQuantity }] })
  const issue = (completedAt, issuedQuantity) => ({ status: 'COMPLETED', completedAt, lines: [{ sku: 'LY', name: 'Ly', issuedQuantity }] })
  // 17:00Z là 00 giờ Việt Nam: phần nghìn giây cuối ngày 15, đầu ngày 16 và đầu ngày 17 (ngoài kỳ).
  const edges = ['2026-12-15T16:59:59.999Z', '2026-12-15T17:00:00Z', '2026-12-16T17:00:00Z']
  const { series, top } = dailyMoves(edges.map((at, i) => receipt(at, 10 ** i)), edges.map((at, i) => issue(at, 2 * 10 ** i)), '2026-12-16', 2)
  assert.deepEqual(series, [{ date: '2026-12-15', receipt: 1, issue: 2 }, { date: '2026-12-16', receipt: 10, issue: 20 }])
  assert.equal(top[0].quantity, 22)
})
