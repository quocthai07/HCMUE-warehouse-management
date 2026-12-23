import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  approveRequest,
  createRequest,
  getRequest,
  listInventory,
  listRequests,
  rejectRequest,
  requestRequestInfo,
  resubmitRequest,
} from '../src/features/requests/requestApi.js'
import {
  documentId,
  formatIssueCode,
  formatTime,
  lineErrors,
  lineProblems,
  requestRole,
} from '../src/features/requests/requestFormat.js'

test('Chuẩn hóa mã DX-xxxx, mã phiếu xuất liên kết, ngày giờ VN và vai trò JWT', () => {
  assert.equal(documentId('dx-0007', 'DX'), '7')
  assert.equal(documentId('0012'), '12')
  assert.equal(documentId('9223372036854775807', 'DX'), '9223372036854775807')
  for (const bad of ['DX-0', '9223372036854775808', '-1', 'PX-0001', '3e2', '../1', '']) {
    assert.throws(() => documentId(bad, 'DX'))
  }

  assert.equal(formatIssueCode(8), 'PX-0008')
  assert.equal(formatIssueCode(null), null)
  assert.equal(formatTime('2026-12-14'), '14/12/2026')
  assert.equal(formatTime(null), '—')
  assert.match(formatTime('2026-12-14T07:30:00Z'), /14:30/)

  assert.equal(requestRole('invalid'), null)
  const requesterPayload = Buffer.from(JSON.stringify({ sub: '1', role: 'REQUESTER' })).toString('base64url')
  const managerPayload = Buffer.from(JSON.stringify({ sub: '3', roles: ['MANAGER'] })).toString('base64url')
  assert.equal(requestRole(`h.${requesterPayload}.s`), 'REQUESTER')
  assert.equal(requestRole(`h.${managerPayload}.s`), 'MANAGER')
})

test('Năm API BM02 và tồn kho gửi đúng đường dẫn, Bearer, JSON và giữ chi tiết lỗi SKU', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: key => (key === 'accessToken' ? 'test-token' : null) },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete globalThis.sessionStorage
  })

  const sampleRequest = {
    id: 2,
    code: 'DX-0002',
    status: 'PENDING',
    requesterId: 1,
    createdById: 1,
    createdAt: '2026-12-14T02:00:00Z',
    department: 'CLB HCMUE',
    receiver: 'Nguyễn Minh Anh',
    purpose: 'Quà hội thảo',
    neededOn: '2026-12-15',
    reviewedById: null,
    reviewedAt: null,
    rejectionReason: null,
    issueId: null,
    lines: [{ sku: 'LY-SU', name: 'Ly sứ HCMUE', unit: 'Cái', quantity: 7, availableAtCreation: 10 }],
  }

  const calls = []
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method ?? 'GET', options.body ? JSON.parse(options.body) : null, options.headers['If-Match']])
    assert.equal(options.headers.Authorization, 'Bearer test-token')
    if (url === '/api/requests' && (!options.method || options.method === 'GET')) {
      return Response.json([sampleRequest])
    }
    if (url === '/api/inventory') {
      return Response.json([
        { sku: 'LY-SU', name: 'Ly sứ HCMUE', unit: 'Cái', available: 10, isActive: true },
        { sku: 'CU', name: 'Mặt hàng cũ', unit: 'Cái', available: 3, isActive: false },
      ])
    }
    return Response.json(sampleRequest)
  })

  const createBody = {
    department: 'CLB HCMUE',
    receiver: 'Nguyễn Minh Anh',
    purpose: 'Quà hội thảo',
    neededOn: '2026-12-15',
    lines: [{ sku: 'LY-SU', quantity: 7 }],
  }

  await listRequests()
  await getRequest('DX-0002')
  await createRequest(createBody)
  await approveRequest(2, 1)
  await rejectRequest('DX-0002', 'Chưa có căn cứ phê duyệt đề xuất.', 2)
  await requestRequestInfo('DX-0002', 'Cần bổ sung kế hoạch sự kiện.', 1)
  await resubmitRequest(2, createBody, 2)
  assert.deepEqual((await listInventory()).map(item => item.sku), ['LY-SU'])

  assert.deepEqual(calls, [
    ['/api/requests', 'GET', null, undefined],
    ['/api/requests/2', 'GET', null, undefined],
    ['/api/requests', 'POST', createBody, undefined],
    ['/api/requests/2/approve', 'POST', null, '"1"'],
    ['/api/requests/2/reject', 'POST', { reason: 'Chưa có căn cứ phê duyệt đề xuất.' }, '"2"'],
    ['/api/requests/2/request-info', 'POST', { reason: 'Cần bổ sung kế hoạch sự kiện.' }, '"1"'],
    ['/api/requests/2/resubmit', 'POST', createBody, '"2"'],
    ['/api/inventory', 'GET', null, undefined],
  ])

  // Duyệt phiếu B thiếu tồn -> giữ status 409, code INSUFFICIENT_STOCK và chi tiết SKU
  fetch.mock.mockImplementation(async () =>
    Response.json(
      {
        status: 409,
        title: 'Không đủ tồn khả dụng',
        code: 'INSUFFICIENT_STOCK',
        items: [{ sku: 'LY-SU', requested: 7, available: 3 }],
      },
      { status: 409 }
    )
  )
  await assert.rejects(
    approveRequest(2, 1),
    err =>
      err.status === 409 &&
      err.code === 'INSUFFICIENT_STOCK' &&
      lineProblems(err)['LY-SU'].requested === 7 &&
      lineProblems(err)['LY-SU'].available === 3 &&
      lineErrors(err)['LY-SU'] === 'Cần 7, khả dụng hiện tại 3'
  )

  // Từ chối thiếu lý do -> 400
  fetch.mock.mockImplementation(async () =>
    Response.json({ status: 400, title: 'Lý do từ chối không được trống.' }, { status: 400 })
  )
  await assert.rejects(rejectRequest(2, '   '), err => err.status === 400 && /Lý do/.test(err.message))

  // Phản hồi có mã DX-0000 không hợp lệ -> từ chối
  fetch.mock.mockImplementation(async () => Response.json({ ...sampleRequest, code: 'DX-0000' }))
  await assert.rejects(getRequest(2), /định dạng/)

  // ID vượt giới hạn long -> reject bất đồng bộ thay vì throw đồng bộ
  await assert.rejects(getRequest('9223372036854775808'), /DX-0001/)

  // Phản hồi sai định dạng HTML -> báo lỗi rõ ràng
  fetch.mock.mockImplementation(async () => new Response('<html></html>'))
  await assert.rejects(getRequest(2), /định dạng/)
})

test('Tiến trình BM02 của người yêu cầu theo trạng thái, SL đã duyệt và giữ chỗ', async () => {
  const { requestProgress } = await import('../src/features/requests/requestFormat.js')
  const base = {
    createdAt: '2026-12-07T18:30:00Z', reviewedAt: '2026-12-09T02:00:00Z',
    lines: [{ sku: 'SO', quantity: 20 }, { sku: 'LY', quantity: 10 }],
  }
  const approved = requestProgress({ ...base, status: 'APPROVED' })
  assert.deepEqual(approved.steps.map(step => step.label), ['Đã gửi', 'Đã duyệt', 'Chờ bàn giao'])
  assert.equal(approved.steps[0].text, '08/12/2026 · Đề nghị được gửi') // 18:30Z ngày 7 là ngày 8 giờ VN
  assert.equal(approved.steps[1].text, '09/12/2026 · Quản lý kho phê duyệt; 30 sản phẩm đã giữ chỗ')
  assert.deepEqual(approved.lines.map(line => [line.approvedQuantity, line.reserved]), [[20, 20], [10, 10]])

  const done = requestProgress({ ...base, status: 'COMPLETED' })
  assert.equal(done.steps.at(-1).label, 'Hoàn tất')
  assert.deepEqual(done.lines.map(line => [line.approvedQuantity, line.reserved]), [[20, 0], [10, 0]])

  const pending = requestProgress({ ...base, status: 'PENDING', reviewedAt: null })
  assert.deepEqual(pending.steps.map(step => step.label), ['Đã gửi', 'Chờ duyệt'])
  assert.deepEqual(pending.lines.map(line => [line.approvedQuantity, line.reserved]), [[null, 0], [null, 0]])

  const rejected = requestProgress({ ...base, status: 'REJECTED' })
  assert.equal(rejected.approved, false)
  assert.deepEqual(rejected.lines.map(line => [line.approvedQuantity, line.reserved]), [[0, 0], [0, 0]])
})
