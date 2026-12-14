import { documentId } from './issueFormat.js'

const errors = {
  400: 'Dữ liệu phiếu chưa hợp lệ.',
  401: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Hãy cập nhật mã truy cập.',
  403: 'Tài khoản không có quyền thực hiện thao tác này.',
  404: 'Không tìm thấy phiếu hoặc máy chủ chưa mở API xuất kho.',
  409: 'Trạng thái phiếu đã thay đổi. Hãy tải lại để đối chiếu.',
}

// Chỉ gửi yêu cầu tới API cùng nguồn. Máy chủ xác thực JWT và quyết định quyền.
async function request(path, options = {}) {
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
    throw new Error('Không nhận được phản hồi từ máy chủ. Kiểm tra kết nối và trạng thái phiếu trước khi gửi lại.', { cause: error })
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw Object.assign(new Error(data?.title || errors[res.status] || 'Máy chủ không thể xử lý phiếu. Vui lòng thử lại sau.'), {
      status: res.status,
      code: data?.code,
      items: Array.isArray(data?.items) ? data.items : [],
    })
  }
  if (!data?.id || !/^PX-\d+$/.test(data.code) || !['PENDING', 'READY', 'COMPLETED'].includes(data.status) || !Array.isArray(data.lines)) {
    throw new Error('Phản hồi không đúng định dạng phiếu xuất. Hãy kiểm tra cấu hình API.')
  }
  return data
}

const issuePath = id => '/issues/' + documentId(id, 'PX')
export const getIssue = async (issueId, signal) => request(issuePath(issueId), { signal })
export const createIssue = (requestId, body) =>
  request('/requests/' + documentId(requestId, 'DX') + '/issues', { method: 'POST', body: JSON.stringify(body) })
export const approveIssue = issueId => request(issuePath(issueId) + '/approve', { method: 'POST' })
export const completeIssue = (issueId, body) =>
  request(issuePath(issueId) + '/complete', { method: 'POST', body: JSON.stringify(body) })
