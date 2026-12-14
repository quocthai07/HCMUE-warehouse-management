import { documentId } from './requestFormat.js'

const VALID_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'COMPLETED']

const errors = {
  400: 'Dữ liệu đề xuất chưa hợp lệ.',
  401: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
  403: 'Tài khoản không có quyền thực hiện thao tác này.',
  404: 'Không tìm thấy đề xuất hoặc ngoài phạm vi xem.',
  409: 'Không thể xử lý do xung đột tồn kho hoặc trạng thái phiếu.',
}

function isValidRequest(data) {
  if (
    !data ||
    data.id == null ||
    typeof data.code !== 'string' ||
    !/^DX-\d+$/.test(data.code) ||
    !VALID_STATUSES.includes(data.status) ||
    !Array.isArray(data.lines)
  ) {
    return false
  }
  try {
    documentId(data.code, 'DX')
    return true
  } catch {
    return false
  }
}

// shortcut: tự gọi fetch kèm Bearer token từ sessionStorage('accessToken'),
// đổi sang helper chung của api.js (Long) khi ghép.
async function request(path, options = {}, validate) {
  const token = sessionStorage.getItem('accessToken')
  if (!token) throw new Error('Cần mã truy cập để sử dụng dữ liệu máy chủ.')
  let res
  try {
    res = await fetch('/api' + path, {
      ...options,
      signal: options.signal ?? AbortSignal.timeout(20000),
      headers: {
        Accept: 'application/json, application/problem+json',
        ...(options.body && { 'Content-Type': 'application/json' }),
        Authorization: 'Bearer ' + token,
      },
    })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new Error(
      'Không nhận được phản hồi từ máy chủ. Kiểm tra kết nối và trạng thái phiếu trước khi gửi lại.',
      { cause: error }
    )
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw Object.assign(
      new Error(data?.title || errors[res.status] || 'Máy chủ không thể xử lý yêu cầu. Vui lòng thử lại sau.'),
      {
        status: res.status,
        code: data?.code,
        items: Array.isArray(data?.items) ? data.items : [],
      }
    )
  }
  if (validate && !validate(data)) {
    throw new Error('Phản hồi không đúng định dạng dữ liệu đề xuất. Hãy kiểm tra cấu hình API.')
  }
  return data
}

const requestPath = id => '/requests/' + documentId(id, 'DX')

export const listRequests = signal =>
  request('/requests', { signal }, data => Array.isArray(data) && data.every(isValidRequest))

export const getRequest = async (requestId, signal) =>
  request(requestPath(requestId), { signal }, isValidRequest)

export const createRequest = body =>
  request('/requests', { method: 'POST', body: JSON.stringify(body) }, isValidRequest)

export const approveRequest = async requestId =>
  request(requestPath(requestId) + '/approve', { method: 'POST' }, isValidRequest)

export const rejectRequest = async (requestId, reason) =>
  request(
    requestPath(requestId) + '/reject',
    { method: 'POST', body: JSON.stringify({ reason }) },
    isValidRequest
  )

export const listInventory = signal =>
  request('/inventory', { signal }, data => Array.isArray(data))
