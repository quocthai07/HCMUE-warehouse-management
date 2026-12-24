import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  approveStocktake,
  createStocktake,
  getStocktake,
  listStocktakes,
  recountStocktake,
  rejectStocktake,
  requestStocktakeInfo,
  submitStocktake,
} from '../src/features/stocktake/stocktakeApi.js'

test('Tám API BM05 gửi đúng đường dẫn, Bearer, If-Match, JSON và giữ chi tiết lỗi 409', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: key => (key === 'accessToken' ? 'jwt-clerk' : null) },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete globalThis.sessionStorage
  })

  const sample = {
    id: 4,
    code: 'KK-0004',
    status: 'COUNTING',
    version: 1,
    roundNumber: 1,
    area: 'Toàn kho',
    participants: 'Tổ kiểm kê 1',
    countedAt: '2026-12-24T07:00:00Z',
    proposedAction: null,
    createdById: 2,
    createdAt: '2026-12-24T07:00:00Z',
    reviewedById: null,
    reviewedAt: null,
    rejectionReason: null,
    appliedById: null,
    appliedAt: null,
    lines: [
      {
        sku: 'LY-SU',
        name: 'Ly sứ HCMUE',
        unit: 'Cái',
        bookQuantity: 7,
        stockVersion: 3,
        countedQuantity: null,
        difference: null,
        proposedQuantity: null,
        reason: null,
      },
    ],
  }

  const calls = []
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([
      url,
      options.method ?? 'GET',
      options.body ? JSON.parse(options.body) : null,
      options.headers['If-Match'],
    ])
    assert.equal(options.headers.Authorization, 'Bearer jwt-clerk')
    if (url.startsWith('/api/stocktakes') && (!options.method || options.method === 'GET') && !url.includes('/4')) {
      return Response.json([sample])
    }
    return Response.json(sample)
  })

  const openBody = { clientRequestId: '8819bfc1-4ca1-4830-9628-2ca491a9a907', area: 'Toàn kho', participants: 'Tổ 1', skus: ['LY-SU'] }
  const submitBody = {
    proposedAction: 'Điều chỉnh giảm 1 ly vỡ',
    lines: [{ sku: 'LY-SU', countedQuantity: 6, proposedQuantity: 6, reason: 'Vỡ một ly' }],
  }

  await listStocktakes()
  await listStocktakes('PENDING')
  await getStocktake('KK-0004')
  await createStocktake(openBody)
  await submitStocktake(4, submitBody, 1)
  await requestStocktakeInfo('KK-0004', 'Đếm lại kệ B', 2)
  await recountStocktake(4, 'Mở vòng 2', 3)
  await approveStocktake(4, 5)
  await rejectStocktake('KK-0004', 'Thiếu biên bản', 5)

  assert.deepEqual(calls, [
    ['/api/stocktakes', 'GET', null, undefined],
    ['/api/stocktakes?status=PENDING', 'GET', null, undefined],
    ['/api/stocktakes/4', 'GET', null, undefined],
    ['/api/stocktakes', 'POST', openBody, undefined],
    ['/api/stocktakes/4/submit', 'POST', submitBody, '"1"'],
    ['/api/stocktakes/4/request-info', 'POST', { reason: 'Đếm lại kệ B' }, '"2"'],
    ['/api/stocktakes/4/recount', 'POST', { reason: 'Mở vòng 2' }, '"3"'],
    ['/api/stocktakes/4/approve', 'POST', null, '"5"'],
    ['/api/stocktakes/4/reject', 'POST', { reason: 'Thiếu biên bản' }, '"5"'],
  ])

  // T25 & T26: Giữ nguyên mã lỗi STOCKTAKE_STALE / BELOW_RESERVED và danh sách items chi tiết
  fetchMock.mock.mockImplementation(async () =>
    Response.json(
      {
        status: 409,
        title: 'Mức tồn đề xuất thấp hơn giữ chỗ.',
        code: 'BELOW_RESERVED',
        items: [{ sku: 'LY-SU', proposedQuantity: 6, reserved: 7 }],
      },
      { status: 409 }
    )
  )
  await assert.rejects(
    submitStocktake(4, submitBody, 1),
    err => err.status === 409 && err.code === 'BELOW_RESERVED' && err.items[0].reserved === 7
  )

  // 2.3: Từ chối mã KK-0000, thiếu version, version <= 0 và ID vượt giới hạn long
  for (const invalid of [
    { ...sample, code: 'KK-0000' },
    { ...sample, version: undefined },
    { ...sample, version: 0 },
    { ...sample, version: -2 },
  ]) {
    fetchMock.mock.mockImplementation(async () => Response.json(invalid))
    await assert.rejects(getStocktake(4), /định dạng/)
  }
  await assert.rejects(getStocktake('9223372036854775808'), /KK-0001/)
})
