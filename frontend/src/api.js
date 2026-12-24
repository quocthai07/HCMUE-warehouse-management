// Lớp gọi API dùng chung: gắn Bearer, đọc Problem Details và quản lý phiên trong thẻ trình duyệt hiện tại.
// Mỗi thẻ giữ token riêng trong sessionStorage nên ba vai trò có thể đăng nhập song song ở ba thẻ.

const TOKEN_KEY = 'accessToken'
export const SESSION_EXPIRED_EVENT = 'warehouse-session-expired'

export const ROLE_LABELS = {
  REQUESTER: 'Người yêu cầu',
  CLERK: 'Thủ kho',
  MANAGER: 'Quản lý kho',
}

const defaultMessages = {
  400: 'Dữ liệu chưa hợp lệ. Vui lòng kiểm tra lại.',
  401: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
  403: 'Tài khoản không có quyền thực hiện thao tác này.',
  404: 'Không tìm thấy dữ liệu.',
  409: 'Không thể xử lý do xung đột tồn kho hoặc trạng thái phiếu.',
}

export function getToken() {
  try {
    return globalThis.sessionStorage?.getItem(TOKEN_KEY) ?? null
  } catch {
    return null
  }
}

function setToken(token) {
  globalThis.sessionStorage.setItem(TOKEN_KEY, token)
}

export function clearSession() {
  try {
    globalThis.sessionStorage?.removeItem?.(TOKEN_KEY)
  } catch {
    // Trình duyệt chặn sessionStorage: không còn gì để xóa.
  }
}

/**
 * Gọi `/api{path}`. Lỗi HTTP ném Error có `status`, `code`, `items` (danh sách SKU thiếu hàng...).
 * `version` là phiên bản phiếu đang xem, gửi thành If-Match để máy chủ chặn quyết định trên bản cũ.
 * 401 với đúng token đang dùng sẽ xóa phiên và phát sự kiện hết phiên; 403 giữ nguyên phiên.
 */
export async function request(path, { method, body, version, signal, messages, anonymous = false } = {}) {
  const token = anonymous ? null : getToken()
  if (!anonymous && !token) throw Object.assign(new Error('Vui lòng đăng nhập để tiếp tục.'), { status: 401 })

  let res
  try {
    res = await fetch('/api' + path, {
      ...(method && { method }),
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: signal ?? AbortSignal.timeout(20000),
      headers: {
        Accept: 'application/json, application/problem+json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(version !== undefined && { 'If-Match': `"${version}"` }),
        ...(token && { Authorization: 'Bearer ' + token }),
      },
    })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new Error(
      'Không nhận được phản hồi từ máy chủ. Kiểm tra kết nối và trạng thái phiếu trước khi gửi lại.',
      { cause: error }
    )
  }

  if (res.status === 401 && token && token === getToken()) {
    clearSession()
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  }
  if (res.status === 204) return null

  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const text = { ...defaultMessages, ...messages }
    throw Object.assign(
      new Error(data?.title || text[res.status] || 'Máy chủ không thể xử lý yêu cầu. Vui lòng thử lại sau.'),
      {
        status: res.status,
        code: data?.code,
        items: Array.isArray(data?.items) ? data.items : [],
      }
    )
  }
  return data
}

/** Phiếu đã được người khác xử lý: tải lại chi tiết trước khi thao tác tiếp. */
export const isStale = error => ['INVALID_STATE', 'VERSION_CONFLICT'].includes(error?.code)

/** UUID cho một lần lập phiếu, giữ nguyên khi gửi lại. crypto.randomUUID chỉ có trên HTTPS nên không dùng được qua HTTP nội bộ. */
export const newRequestKey = () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, digit =>
  (digit ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (digit / 4)))).toString(16))

function isAccount(user) {
  return user != null && user.id != null && typeof user.username === 'string' && Object.hasOwn(ROLE_LABELS, user.role)
}

/** Đăng nhập và lưu token cho thẻ hiện tại. Trả về { id, username, role, fullName }. */
export async function login(username, password) {
  const data = await request('/auth/login', {
    method: 'POST',
    body: { username, password },
    anonymous: true,
    messages: { 401: 'Tên đăng nhập hoặc mật khẩu không đúng.' },
  })
  if (!data?.accessToken || !isAccount(data.user)) throw new Error('Phản hồi đăng nhập không đúng định dạng.')
  try {
    setToken(data.accessToken)
  } catch {
    throw new Error('Trình duyệt không cho lưu phiên đăng nhập.')
  }
  return data.user
}

/** Xác minh token đang lưu với máy chủ (dùng khi tải lại trang). */
export async function currentUser(signal) {
  const user = await request('/auth/me', { signal })
  if (!isAccount(user)) throw new Error('Phản hồi tài khoản không đúng định dạng.')
  return user
}

/** Thu hồi mọi JWT của tài khoản trên máy chủ rồi xóa phiên ở thẻ này. */
export async function logout() {
  try {
    await request('/auth/logout', { method: 'POST' })
  } finally {
    clearSession()
  }
}

/** Mật khẩu mới theo quy tắc của máy chủ. Trả thông báo lỗi hoặc ''. */
export const newPasswordProblem = password =>
  password.length < 8 || password.length > 128 || !password.trim() ? 'Mật khẩu cần từ 8 đến 128 ký tự.' : ''

export function passwordProblem({ current, next, confirm }) {
  if (!current) return 'Vui lòng nhập mật khẩu hiện tại.'
  if (newPasswordProblem(next)) return newPasswordProblem(next)
  if (next === current) return 'Mật khẩu mới phải khác mật khẩu hiện tại.'
  return next === confirm ? '' : 'Phần xác nhận không khớp mật khẩu mới.'
}

/** Máy chủ thu hồi mọi token cũ khi đổi xong nên phiên ở thẻ này cũng bị xóa. */
export async function changePassword(currentPassword, newPassword) {
  await request('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } })
  clearSession()
}

export async function readInventory(signal) {
  const data = await request('/inventory', { signal })
  if (!Array.isArray(data)) throw new Error('Phản hồi tồn kho không đúng định dạng.')
  return data
}
