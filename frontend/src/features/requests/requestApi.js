import { request as apiRequest } from '../../api.js'
import { documentId } from './requestFormat.js'

const VALID_STATUSES = ['PENDING', 'NEEDS_INFO', 'APPROVED', 'REJECTED', 'COMPLETED']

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

// Gọi qua lớp API dùng chung (Bearer, xử lý hết phiên), giữ thông báo lỗi riêng của BM02.
async function request(path, options = {}, validate) {
  const data = await apiRequest(path, { ...options, messages: errors })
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
  request('/requests', { method: 'POST', body }, isValidRequest)

export const approveRequest = async (requestId, version) =>
  request(requestPath(requestId) + '/approve', { method: 'POST', version }, isValidRequest)

export const rejectRequest = async (requestId, reason, version) =>
  request(
    requestPath(requestId) + '/reject',
    { method: 'POST', body: { reason }, version },
    isValidRequest
  )

export const requestRequestInfo = async (requestId, reason, version) =>
  request(
    requestPath(requestId) + '/request-info',
    { method: 'POST', body: { reason }, version },
    isValidRequest
  )

export const resubmitRequest = async (requestId, body, version) =>
  request(
    requestPath(requestId) + '/resubmit',
    { method: 'POST', body, version },
    isValidRequest
  )

// Mặt hàng ngưng áp dụng không được lập đề xuất mới (máy chủ cũng chặn).
export const listInventory = async signal =>
  (await request('/inventory', { signal }, data => Array.isArray(data))).filter(item => item.isActive !== false)

export const listRequesters = signal => request('/requesters', { signal }, data =>
  Array.isArray(data) && data.every(entry => entry.id != null && typeof entry.fullName === 'string' && typeof entry.department === 'string'))
