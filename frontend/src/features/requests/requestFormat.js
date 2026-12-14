const TIME_ZONE = 'Asia/Ho_Chi_Minh'

export const REQUEST_STATUS_LABELS = {
  PENDING: 'Chờ duyệt',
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
