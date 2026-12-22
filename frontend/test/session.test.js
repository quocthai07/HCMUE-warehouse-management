import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SESSION_EXPIRED_EVENT, currentUser, getToken, login, logout, readInventory, request, isStale, newRequestKey } from '../src/api.js'

// sessionStorage và window giả cho môi trường Node.
function fakeBrowser(t) {
  const store = new Map()
  const saved = ['sessionStorage', 'window'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: key => store.delete(key) },
  })
  const events = []
  const target = new EventTarget()
  target.addEventListener(SESSION_EXPIRED_EVENT, event => events.push(event.type))
  Object.defineProperty(globalThis, 'window', { configurable: true, value: target })
  t.after(() => {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  return { store, events }
}

const account = { id: 3, username: 'demo_quanly', role: 'MANAGER' }

test('Đăng nhập lưu token theo thẻ, gửi Bearer ở các lần gọi sau và đọc lại tài khoản', async t => {
  const { store } = fakeBrowser(t)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method ?? 'GET', options.headers.Authorization ?? null, options.body ? JSON.parse(options.body) : null])
    if (url === '/api/auth/login') return Response.json({ accessToken: 'jwt-1', tokenType: 'Bearer', expiresIn: 900, user: account })
    if (url === '/api/auth/me') return Response.json(account)
    return Response.json([])
  })

  assert.deepEqual(await login('demo_quanly', 'mat-khau'), account)
  assert.equal(store.get('accessToken'), 'jwt-1')
  assert.deepEqual(await currentUser(), account)
  assert.deepEqual(await readInventory(), [])
  assert.deepEqual(calls, [
    ['/api/auth/login', 'POST', null, { username: 'demo_quanly', password: 'mat-khau' }],
    ['/api/auth/me', 'GET', 'Bearer jwt-1', null],
    ['/api/inventory', 'GET', 'Bearer jwt-1', null],
  ])
})

test('Sai mật khẩu báo lỗi rõ ràng và không lưu token', async t => {
  const { store } = fakeBrowser(t)
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }))
  await assert.rejects(login('demo_quanly', 'sai'), err => err.status === 401 && /mật khẩu không đúng/.test(err.message))
  assert.equal(store.has('accessToken'), false)
})

test('401 với token đang dùng thì xóa phiên và báo hết phiên; 403 giữ nguyên phiên', async t => {
  const { store, events } = fakeBrowser(t)
  store.set('accessToken', 'jwt-1')
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ title: 'Tài khoản không có quyền.' }, { status: 403 }))

  await assert.rejects(request('/requests/1/approve', { method: 'POST' }), err => err.status === 403)
  assert.equal(getToken(), 'jwt-1')
  assert.deepEqual(events, [])

  fetch.mock.mockImplementation(async () => new Response(null, { status: 401 }))
  await assert.rejects(readInventory(), err => err.status === 401)
  assert.equal(getToken(), null)
  assert.deepEqual(events, [SESSION_EXPIRED_EVENT])
})

test('Chưa đăng nhập thì không gọi API cần xác thực', async t => {
  fakeBrowser(t)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([]))
  await assert.rejects(readInventory(), err => err.status === 401)
  assert.equal(fetch.mock.callCount(), 0)
})

test('Đăng xuất gọi API thu hồi token rồi xóa phiên, kể cả khi máy chủ lỗi', async t => {
  const { store } = fakeBrowser(t)
  store.set('accessToken', 'jwt-1')
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/auth/logout')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer jwt-1')
    return new Response(null, { status: 204 })
  })
  await logout()
  assert.equal(getToken(), null)

  store.set('accessToken', 'jwt-2')
  fetch.mock.mockImplementation(async () => { throw new TypeError('network down') })
  await assert.rejects(logout())
  assert.equal(getToken(), null)
})

test('Khóa lập phiếu là UUID v4 mới mỗi lần, không cần HTTPS', () => {
  const keys = Array.from({ length: 200 }, newRequestKey)
  assert.equal(new Set(keys).size, 200)
  for (const key of keys) assert.match(key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})

test('Phiếu đã đổi trạng thái hoặc phiên bản thì cần tải lại', () => {
  assert.equal(isStale({ code: 'INVALID_STATE' }), true)
  assert.equal(isStale({ code: 'VERSION_CONFLICT' }), true)
  assert.equal(isStale({ code: 'INSUFFICIENT_STOCK' }), false)
  assert.equal(isStale(undefined), false)
})
