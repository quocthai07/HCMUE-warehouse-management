import { SESSION_EXPIRED_EVENT, clearSession, getToken, request } from '../../api.js'

// UC11 · BM06: Adapter API báo cáo nhập–xuất–tồn, truy nguồn biến động, xuất CSV/XLSX và hàng chờ duyệt (bàn giao W5-TH cho W5-L).
const messages = {
  400: 'Bộ lọc hoặc tham số báo cáo chưa hợp lệ.',
  401: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
  403: 'Chỉ quản lý kho mới có quyền xem và xuất báo cáo nhập – xuất – tồn.',
  409: 'Dữ liệu báo cáo đã thay đổi. Vui lòng tải lại và đối soát trước khi xuất.',
}

function buildQuery(params) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      query.set(key, String(value).trim())
    }
  }
  const text = query.toString()
  return text ? '?' + text : ''
}

function checkedReport(data) {
  if (
    !data ||
    typeof data.dataVersion !== 'string' ||
    !data.dataVersion ||
    !data.filters ||
    !Array.isArray(data.lines) ||
    !data.totals
  ) {
    throw new Error('Phản hồi báo cáo tồn kho không đúng định dạng.')
  }
  return data
}

export async function getStockReport({ from, to, warehouse = 'HCMUE', sku } = {}, signal) {
  const data = await request('/reports/stock' + buildQuery({ from, to, warehouse, sku }), { signal, messages })
  return checkedReport(data)
}

export async function getStockReportMovements({ from, to, warehouse = 'HCMUE', sku, movementSku, dataVersion } = {}, signal) {
  const data = await request(
    '/reports/stock/movements' + buildQuery({ from, to, warehouse, sku, movementSku, dataVersion }),
    { signal, messages }
  )
  if (!Array.isArray(data)) throw new Error('Phản hồi danh sách biến động không đúng định dạng.')
  return data
}

export async function exportStockReport({ from, to, warehouse = 'HCMUE', sku, dataVersion, format = 'xlsx', remarks } = {}, signal) {
  // 2.7: Đồng bộ cơ chế xác thực, timeout 20s, xử lý lỗi mạng và thu hồi phiên 401 giống lớp api.js dùng chung.
  const token = getToken()
  if (!token) throw Object.assign(new Error('Vui lòng đăng nhập để tiếp tục.'), { status: 401 })

  let response
  try {
    response = await fetch('/api/reports/stock/export', {
      method: 'POST',
      signal: signal ?? AbortSignal.timeout(20000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
      },
      body: JSON.stringify({ from, to, warehouse, sku: sku || null, dataVersion, format, remarks: remarks || null }),
    })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new Error(
      'Không nhận được phản hồi từ máy chủ. Kiểm tra kết nối và trạng thái phiếu trước khi gửi lại.',
      { cause: error }
    )
  }

  if (response.status === 401 && token === getToken()) {
    clearSession()
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  }

  if (!response.ok) {
    let payload = null
    try { payload = await response.json() } catch { payload = null }
    const err = new Error(payload?.title || messages[response.status] || `Không thể xuất báo cáo (HTTP ${response.status}).`)
    err.status = response.status
    err.code = payload?.code ?? null
    err.items = Array.isArray(payload?.items) ? payload.items : []
    throw err
  }

  const disposition = response.headers.get('Content-Disposition') ?? ''
  const match = /filename="?([^";]+)"?/i.exec(disposition)
  const reportNumber = response.headers.get('X-Report-Number') ?? ''
  const version = response.headers.get('X-Report-Data-Version') ?? dataVersion
  const fileName = match?.[1] ?? `BM06-${reportNumber || 'report'}.${format}`
  const blob = await response.blob()
  return { blob, fileName, reportNumber, dataVersion: version }
}

export async function listApprovals({ type, status, from, to, page, pageSize } = {}, signal) {
  const data = await request('/approvals' + buildQuery({ type, status, from, to, page, pageSize }), { signal, messages })
  if (!Array.isArray(data) && !Array.isArray(data?.items)) {
    throw new Error('Phản hồi hàng chờ xét duyệt không đúng định dạng.')
  }
  return data
}
