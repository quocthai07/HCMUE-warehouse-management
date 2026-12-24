const TIME_ZONE = 'Asia/Ho_Chi_Minh'

export const REQUEST_STATUS_LABELS = {
  PENDING: 'Chờ duyệt',
  NEEDS_INFO: 'Chờ bổ sung',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Từ chối',
  COMPLETED: 'Hoàn tất',
}

export const REQUEST_ROLE_LABELS = {
  REQUESTER: 'Người yêu cầu',
  CLERK: 'Thủ kho',
  MANAGER: 'Quản lý kho',
}

export function formatTime(iso) {
  if (!iso) return '—'
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [year, month, day] = iso.split('-')
    return `${day}/${month}/${year}`
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return String(iso)
  return date.toLocaleString('vi-VN', { timeZone: TIME_ZONE })
}

export const vietnamToday = () =>
  new Date().toLocaleDateString('sv-SE', { timeZone: TIME_ZONE })

export function documentId(value, prefix = 'DX') {
  const id = String(value)
    .trim()
    .toUpperCase()
    .replace(new RegExp('^' + prefix + '-'), '')
    .replace(/^0+/, '')
  if (!/^\d{1,19}$/.test(id) || BigInt(id) > 9223372036854775807n) {
    throw new Error('Nhập số nguyên dương hoặc mã dạng ' + prefix + '-0001.')
  }
  return id
}

export const formatIssueCode = issueId =>
  issueId != null ? 'PX-' + String(issueId).padStart(4, '0') : null

// Chỉ dùng để chọn giao diện. Máy chủ luôn xác thực JWT và kiểm tra quyền.
export function requestRole(token) {
  if (!token) return null
  try {
    const segment = token.split('.')[1]
    if (!segment) return null
    const payload = segment.replaceAll('-', '+').replaceAll('_', '/')
    const padded = payload + '='.repeat((4 - (payload.length % 4)) % 4)
    const bytes = Uint8Array.from(atob(padded), ch => ch.charCodeAt(0))
    const claims = JSON.parse(new TextDecoder().decode(bytes))
    const roles =
      claims.role ??
      claims.roles ??
      claims['http://schemas.microsoft.com/ws/2008/06/identity/claims/role']
    return [roles].flat().find(role => ['REQUESTER', 'CLERK', 'MANAGER'].includes(role)) ?? null
  } catch {
    return null
  }
}

export function lineProblems(error) {
  return Object.fromEntries(
    (error?.items ?? [])
      .filter(item => item && typeof item.sku === 'string')
      .map(item => [item.sku, { requested: item.requested, available: item.available }])
  )
}

export function lineErrors(error) {
  return Object.fromEntries(
    Object.entries(lineProblems(error)).map(([sku, item]) => [
      sku,
      `Cần ${item.requested}, khả dụng hiện tại ${item.available}`,
    ])
  )
}

/** Ngày dd/mm/yyyy theo giờ Việt Nam; '—' khi chưa có. */
export const formatDate = iso => iso
  ? new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TIME_ZONE })
  : '—'

/**
 * Tiến trình BM02 cho người yêu cầu. Quản lý duyệt cả phiếu hoặc không duyệt gì nên SL đã duyệt bằng SL yêu cầu;
 * hàng chỉ giữ chỗ khi đã duyệt và chưa bàn giao. approvedQuantity = null khi còn chờ duyệt.
 */
export function requestProgress(request) {
  const units = request.lines.reduce((sum, line) => sum + line.quantity, 0)
  const approved = request.status === 'APPROVED' || request.status === 'COMPLETED'
  const steps = [{ tone: 'ok', label: 'Đã gửi', text: `${formatDate(request.createdAt)} · Đề nghị được gửi` }]
  if (request.status === 'PENDING') steps.push({ tone: 'pending', label: 'Chờ duyệt', text: 'Đang chờ Quản lý kho xét duyệt' })
  if (approved) steps.push({ tone: 'approved', label: 'Đã duyệt', text: `${formatDate(request.reviewedAt)} · Quản lý kho phê duyệt; ${units} sản phẩm đã giữ chỗ` })
  if (request.status === 'NEEDS_INFO') steps.push({ tone: 'needs_info', label: 'Chờ bổ sung', text: request.rejectionReason || 'Cần bổ sung thông tin đề nghị' })
  if (request.status === 'APPROVED') {
    const detail = {
      PENDING: ['pending', 'Chờ duyệt xuất', 'Thủ kho đã lập phiếu xuất'],
      NEEDS_INFO: ['needs_info', 'Chờ bổ sung', 'Thủ kho cần bổ sung phiếu xuất'],
      READY: ['approved', 'Sẵn sàng bàn giao', 'Phiếu xuất đã được duyệt'],
      REJECTED: ['rejected', 'Phiếu xuất bị từ chối', 'Đề nghị vẫn giữ chỗ, chờ quản lý xử lý'],
    }[request.issueStatus]
    const [tone, label, text] = detail ?? ['pending', 'Chờ bàn giao', 'Chưa hoàn tất xuất kho']
    steps.push({ tone, label, text: detail && request.issueId ? formatIssueCode(request.issueId) + ' · ' + text : text })
  }
  if (request.status === 'COMPLETED') steps.push({ tone: 'completed', label: 'Hoàn tất', text: 'Thủ kho đã bàn giao đủ hàng' })
  const lines = request.lines.map(line => ({
    ...line,
    approvedQuantity: approved ? line.quantity : request.status === 'REJECTED' ? 0 : null,
    reserved: request.status === 'APPROVED' ? line.quantity : 0,
  }))
  return { approved, units, steps, lines }
}
