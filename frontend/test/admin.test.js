import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changePassword, getToken, passwordProblem } from '../src/api.js'
import { auditChanges, auditQuery, entityCode, listUsers, saveUser, setUserStatus, userBody, userProblem } from '../src/features/admin/adminApi.js'

function withToken(t) {
  const store = new Map([['accessToken', 'jwt-1']])
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete globalThis.sessionStorage
  })
}

const clerk = {
  username: ' thukho2 ', fullName: ' Trần Thủ Kho ', role: 'CLERK', department: 'Kho', phone: ' ', initialPassword: 'mat-khau-dau',
  area: ' Kho A ', shift: 'Sáng', approvalLevel: 'còn sót khi đổi vai trò', approvalLimit: '5',
}

test('Kiểm tra mật khẩu mới: 8–128 ký tự, khác mật khẩu cũ, khớp xác nhận', () => {
  const form = (next, confirm = next) => ({ current: 'mat-khau-cu', next, confirm })
  assert.match(passwordProblem({ ...form('mat-khau-moi'), current: '' }), /hiện tại/)
  assert.match(passwordProblem(form('1234567')), /8 đến 128/)
  assert.match(passwordProblem(form('a'.repeat(129))), /8 đến 128/)
  assert.match(passwordProblem(form(' '.repeat(9))), /8 đến 128/, 'máy chủ không nhận mật khẩu toàn khoảng trắng')
  assert.match(passwordProblem(form('mat-khau-cu')), /khác mật khẩu hiện tại/)
  assert.match(passwordProblem(form('mat-khau-moi', 'mat-khau-mới')), /xác nhận/)
  assert.equal(passwordProblem(form('12345678')), '')
  assert.equal(passwordProblem(form('a'.repeat(128))), '')
})

test('Đổi mật khẩu thành công thì xóa phiên; 400 và 429 giữ phiên và báo đúng lời máy chủ', async t => {
  withToken(t)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ title: 'Mật khẩu hiện tại không đúng.' }, { status: 400 }))
  await assert.rejects(changePassword('sai', 'mat-khau-moi'), { status: 400, message: 'Mật khẩu hiện tại không đúng.' })
  fetch.mock.mockImplementation(async () => Response.json({ title: 'Đăng nhập quá nhiều lần. Vui lòng thử lại sau 12 giây.' }, { status: 429 }))
  await assert.rejects(changePassword('cu', 'mat-khau-moi'), { status: 429, message: /sau 12 giây/ })
  assert.equal(getToken(), 'jwt-1')

  fetch.mock.mockImplementation(async () => new Response(null, { status: 204 }))
  await changePassword('mat-khau-cu', 'mat-khau-moi')
  const [url, options] = fetch.mock.calls.at(-1).arguments
  assert.equal(url, '/api/auth/change-password')
  assert.equal(options.method, 'POST')
  assert.deepEqual(JSON.parse(options.body), { currentPassword: 'mat-khau-cu', newPassword: 'mat-khau-moi' })
  assert.equal(getToken(), null)
})

test('Hồ sơ gửi đi chỉ có roleProfile đúng vai trò; mật khẩu đầu chỉ có khi tạo', () => {
  assert.deepEqual(userBody(clerk, true), {
    username: 'thukho2', fullName: 'Trần Thủ Kho', role: 'CLERK', department: 'Kho', phone: null,
    roleProfile: { area: 'Kho A', shift: 'Sáng' }, initialPassword: 'mat-khau-dau',
  })
  const manager = userBody({ ...clerk, role: 'MANAGER', approvalLevel: 'Cấp 1', approvalLimit: '0' }, false)
  assert.deepEqual(manager.roleProfile, { approvalLevel: 'Cấp 1', approvalLimit: 0 })
  assert.equal('initialPassword' in manager, false)
  assert.equal(userBody({ ...clerk, role: 'REQUESTER' }, false).roleProfile, null)
})

test('Kiểm tra hồ sơ người dùng cùng quy tắc với máy chủ', () => {
  const problem = (change, creating = false) => userProblem({ ...clerk, ...change }, creating)
  assert.equal(problem({}, true), '')
  assert.match(problem({ username: 'có dấu' }), /Tên đăng nhập/)
  assert.match(problem({ fullName: ' ' }), /họ tên/)
  assert.match(problem({ department: '' }), /bộ phận/)
  assert.match(problem({ area: '' }), /khu vực/)
  assert.match(problem({ shift: '' }), /ca làm việc/)
  assert.equal(problem({ role: 'REQUESTER', area: '', shift: '' }), '')
  assert.match(problem({ role: 'MANAGER', approvalLevel: '' }), /cấp duyệt/)
  for (const approvalLimit of ['', '-1', '1.5', '2147483648']) assert.match(problem({ role: 'MANAGER', approvalLimit }), /Hạn mức/)
  assert.match(problem({ initialPassword: '1234567' }, true), /8 đến 128/)
  assert.equal(problem({ initialPassword: '' }), '', 'sửa hồ sơ không cần mật khẩu')
})

test('Danh sách, tạo, sửa và khóa tài khoản gọi đúng API; bộ lọc trống không gửi', async t => {
  withToken(t)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([options.method ?? 'GET', url, options.body && JSON.parse(options.body)])
    return Response.json(url.includes('?') ? { items: [], page: 2, pageSize: 20, total: 0 } : { id: 7, username: 'x', role: 'CLERK' })
  })
  await listUsers({ query: 'a&b', role: '', isActive: 'false', page: 2 })
  await saveUser(null, { username: 'x' })
  await saveUser(7, { username: 'x' })
  await setUserStatus(7, false, 'Nghỉ việc')
  assert.deepEqual(calls, [
    ['GET', '/api/users?query=a%26b&isActive=false&page=2&pageSize=20', undefined],
    ['POST', '/api/users', { username: 'x' }],
    ['PUT', '/api/users/7', { username: 'x' }],
    ['PATCH', '/api/users/7/status', { isActive: false, reason: 'Nghỉ việc' }],
  ])
})

test('Lọc nhật ký: mã phiếu in trên giấy đổi thành loại và số; SKU giữ nguyên', () => {
  const blank = { entityType: '', entityKey: '', action: '', from: '', to: '' }
  assert.deepEqual(auditQuery({ ...blank, entityKey: ' px-0012 ' }), { ...blank, entityType: 'STOCK_ISSUE', entityKey: '12' })
  assert.deepEqual(auditQuery({ ...blank, entityType: 'ITEM', entityKey: 'dx-01' }), { ...blank, entityType: 'ITEM', entityKey: 'DX-01' })
  assert.deepEqual(auditQuery({ ...blank, entityKey: 'LY-SU', from: '2026-01-02' }), { ...blank, entityKey: 'LY-SU', from: '2026-01-02' })
  assert.equal(entityCode('STOCK_RECEIPT', '3'), 'PN-0003')
  assert.equal(entityCode('ITEM', 'LY-SU'), 'LY-SU')
})

test('Trước và sau của một dòng nhật ký: từng trường, đánh dấu chỗ đổi, dòng hàng theo SKU', () => {
  assert.deepEqual(auditChanges({ name: 'Ly', roleProfile: { area: 'A' } }, { name: 'Ly sứ', roleProfile: { area: 'A' }, isActive: true }), [
    { label: 'Tên', before: 'Ly', after: 'Ly sứ', changed: true },
    { label: 'Khu vực', before: 'A', after: 'A', changed: false },
    { label: 'Đang hoạt động', before: '—', after: 'Có', changed: true },
  ])
  assert.deepEqual(auditChanges({ lines: [{ sku: 'LY-SU', acceptedQuantity: 1 }] }, { lines: [{ sku: 'LY-SU', acceptedQuantity: 2 }] }),
    [{ label: 'LY-SU · Đạt chuẩn', before: '1', after: '2', changed: true }])
  assert.deepEqual(auditChanges({ role: 'CLERK' }, { role: 'MANAGER' }), [{ label: 'Vai trò', before: 'Thủ kho', after: 'Quản lý kho', changed: true }])
  assert.deepEqual(auditChanges(null, null), [])
})
