import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SESSION_EXPIRED_EVENT } from '../src/api.js'
import {
  exportStockReport,
  getStockReport,
  getStockReportMovements,
  listApprovals,
} from '../src/features/reports/reportApi.js'

test('API BM06 và hàng chờ duyệt gửi đúng query/body, đọc file export và giữ lỗi 409 REPORT_CHANGED', async t => {
  const store = new Map([['accessToken', 'jwt-manager']])
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const events = []
  const win = new EventTarget()
  win.addEventListener(SESSION_EXPIRED_EVENT, event => events.push(event.type))
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: key => store.get(key) ?? null,
      removeItem: key => store.delete(key),
    },
  })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: win })
  t.after(() => {
    if (previousStorage) Object.defineProperty(globalThis, 'sessionStorage', previousStorage)
    else delete globalThis.sessionStorage
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else delete globalThis.window
  })

  const sampleReport = {
    dataVersion: 'v0123456789abcdef',
    asOf: '2026-12-31T16:59:59Z',
    filters: { from: '2026-12-01', to: '2026-12-31', warehouse: 'HCMUE', sku: 'LY-SU' },
    lines: [{ sku: 'LY-SU', name: 'Ly sứ HCMUE', unit: 'Cái', opening: 10, received: 4, issued: 7, adjustment: -1, closing: 6, currentReserved: 0 }],
    totals: { itemCount: 1, opening: 10, received: 4, issued: 7, adjustment: -1, closing: 6 },
  }

  const calls = []
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method ?? 'GET', options.body ? JSON.parse(options.body) : null])
    assert.equal(options.headers.Authorization, 'Bearer jwt-manager')
    if (url.startsWith('/api/reports/stock/movements')) {
      return Response.json([{ id: 1, sourceType: 'STOCK_ISSUE', sourceId: 1, sourceCode: 'PX-0001', sku: 'LY-SU', kind: 'ISSUE', quantityDelta: -7 }])
    }
    if (url.startsWith('/api/reports/stock/export')) {
      return new Response('CSV-CONTENT', {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="BM06-BC-0005.csv"',
          'X-Report-Number': 'BC-0005',
          'X-Report-Data-Version': 'v0123456789abcdef',
        },
      })
    }
    if (url.startsWith('/api/reports/stock')) {
      return Response.json(sampleReport)
    }
    if (url.startsWith('/api/approvals')) {
      return Response.json([{ type: 'STOCK_REQUEST', id: 1, code: 'DX-0001', status: 'PENDING' }])
    }
    throw new Error('Unexpected URL ' + url)
  })

  const report = await getStockReport({ from: '2026-12-01', to: '2026-12-31', sku: 'LY-SU' })
  assert.equal(report.lines[0].closing, 6)

  // 2.8: Xem báo cáo toàn kho rồi truy nguồn 1 SKU bằng movementSku (không làm đổi scope sku của dataVersion)
  const moves = await getStockReportMovements({
    from: '2026-12-01',
    to: '2026-12-31',
    movementSku: 'LY-SU',
    dataVersion: report.dataVersion,
  })
  assert.equal(moves[0].sourceCode, 'PX-0001')

  const exported = await exportStockReport({
    from: '2026-12-01',
    to: '2026-12-31',
    sku: 'LY-SU',
    dataVersion: report.dataVersion,
    format: 'csv',
    remarks: 'Đã đối chiếu',
  })
  assert.equal(exported.reportNumber, 'BC-0005')
  assert.equal(exported.fileName, 'BM06-BC-0005.csv')
  assert.equal(await exported.blob.text(), 'CSV-CONTENT')

  const queue = await listApprovals({ type: 'STOCK_REQUEST', status: 'PENDING' })
  assert.equal(queue[0].code, 'DX-0001')

  assert.deepEqual(
    calls.map(c => c[0]),
    [
      '/api/reports/stock?from=2026-12-01&to=2026-12-31&warehouse=HCMUE&sku=LY-SU',
      '/api/reports/stock/movements?from=2026-12-01&to=2026-12-31&warehouse=HCMUE&movementSku=LY-SU&dataVersion=v0123456789abcdef',
      '/api/reports/stock/export',
      '/api/approvals?type=STOCK_REQUEST&status=PENDING',
    ]
  )

  // T40: Xuất khi dữ liệu đã đổi -> 409 REPORT_CHANGED
  fetchMock.mock.mockImplementation(async () =>
    Response.json({ status: 409, title: 'Dữ liệu báo cáo đã thay đổi.', code: 'REPORT_CHANGED' }, { status: 409 })
  )
  await assert.rejects(
    exportStockReport({ from: '2026-12-01', to: '2026-12-31', dataVersion: 'vold', format: 'xlsx' }),
    err => err.status === 409 && err.code === 'REPORT_CHANGED'
  )

  // 2.7: 401 khi xuất file -> xóa phiên và phát sự kiện hết phiên; không có token -> chặn ngay 401
  fetchMock.mock.mockImplementation(async () => new Response(null, { status: 401 }))
  await assert.rejects(
    exportStockReport({ from: '2026-12-01', to: '2026-12-31', dataVersion: 'v1', format: 'xlsx' }),
    err => err.status === 401
  )
  assert.equal(store.has('accessToken'), false)
  assert.deepEqual(events, [SESSION_EXPIRED_EVENT])

  // Khi chưa đăng nhập không gọi fetch
  calls.length = 0
  await assert.rejects(
    exportStockReport({ from: '2026-12-01', to: '2026-12-31', dataVersion: 'v1', format: 'xlsx' }),
    err => err.status === 401
  )
  assert.equal(calls.length, 0)
})
