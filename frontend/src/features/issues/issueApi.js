import { request as apiRequest } from '../../api.js'
import { ISSUE_STATUS_LABELS, documentId } from './issueFormat.js'

const errors = {
  400: 'Dữ liệu phiếu chưa hợp lệ.',
  401: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
  403: 'Tài khoản không có quyền thực hiện thao tác này.',
  404: 'Không tìm thấy phiếu hoặc máy chủ chưa mở API xuất kho.',
  409: 'Trạng thái phiếu đã thay đổi. Hãy tải lại để đối chiếu.',
}

// Gọi qua lớp API dùng chung (Bearer, xử lý hết phiên), giữ thông báo lỗi riêng của BM03.
function checked(data) {
  if (!data?.id || !/^PX-\d+$/.test(data.code) || !Object.hasOwn(ISSUE_STATUS_LABELS, data.status) || !Array.isArray(data.lines)) {
    throw new Error('Phản hồi không đúng định dạng phiếu xuất. Hãy kiểm tra cấu hình API.')
  }
  return data
}

async function request(path, options = {}) {
  return checked(await apiRequest(path, { ...options, messages: errors }))
}

export async function listIssues(signal, status = '') {
  const path = status ? '/issues?status=' + encodeURIComponent(status) : '/issues'
  const data = await apiRequest(path, { signal, messages: errors })
  if (!Array.isArray(data)) throw new Error('Phản hồi danh sách phiếu xuất không đúng định dạng.')
  return data.map(checked)
}

const issuePath = id => '/issues/' + documentId(id, 'PX')
export const getIssue = async (issueId, signal) => request(issuePath(issueId), { signal })
export const createIssue = (requestId, body) =>
  request('/requests/' + documentId(requestId, 'DX') + '/issues', { method: 'POST', body })
export const approveIssue = (issueId, version) => request(issuePath(issueId) + '/approve', { method: 'POST', version })
export const rejectIssue = (issueId, reason, version) =>
  request(issuePath(issueId) + '/reject', { method: 'POST', body: { reason }, version })
export const requestIssueInfo = (issueId, reason, version) =>
  request(issuePath(issueId) + '/request-info', { method: 'POST', body: { reason }, version })
export const resubmitIssue = (issueId, body, version) =>
  request(issuePath(issueId) + '/resubmit', { method: 'POST', body, version })
export const completeIssue = (issueId, body, version) =>
  request(issuePath(issueId) + '/complete', { method: 'POST', body, version })
