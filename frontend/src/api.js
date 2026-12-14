const errors = {
  400: 'Dữ liệu chưa hợp lệ. Vui lòng kiểm tra lại các trường.',
  401: 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.',
  403: 'Tài khoản không có quyền thực hiện thao tác này.',
  404: 'Không tìm thấy dữ liệu.',
  429: 'Bạn thử đăng nhập quá nhiều lần. Vui lòng thử lại sau một phút.',
  409: 'Trạng thái phiếu đã thay đổi. Hãy tải lại để đối chiếu.',
}

// Chỉ gửi yêu cầu tới API cùng nguồn. Máy chủ xác thực JWT và quyết định quyền.
export async function request(path, options = {}) {
  const token = path === '/auth/login' ? null : sessionStorage.getItem('accessToken')
  if (!token && path !== '/auth/login') throw new Error('Vui lòng đăng nhập lại.')
  let res
  try {
    res = await fetch('/api' + path, {
      ...options,
      signal: options.signal ?? AbortSignal.timeout(20000),
      headers: {
        Accept: 'application/json, application/problem+json',
        ...(options.body && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: 'Bearer ' + token }),
      },
    })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new Error('Không nhận được phản hồi từ máy chủ. Kiểm tra kết nối và trạng thái phiếu trước khi gửi lại.', { cause: error })
  }
  if (res.status === 204) return null
  if (res.status === 401 && token && token === sessionStorage.getItem('accessToken')) {
    sessionStorage.removeItem('accessToken')
    window.dispatchEvent(new Event('warehouse-expired'))
  }
  if (res.ok && options.csv) return res.blob()
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const message = data?.title || errors[res.status] || 'Không thể xử lý yêu cầu. Vui lòng kiểm tra kết nối đến máy chủ.'
    const details = (data?.items ?? []).filter(item => item.requested != null).map(item => item.sku + ' cần ' + item.requested + ', còn ' + item.available)
    throw Object.assign(new Error([message, ...details].join(' ')), {
      status: res.status,
      code: data?.code,
      items: Array.isArray(data?.items) ? data.items : [],
    })
  }
  if (data === null) throw new Error('Phản hồi không đúng định dạng. Hãy kiểm tra kết nối API.')
  return data
}

export function send(path, body, method = 'POST') {
  return request(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
}
