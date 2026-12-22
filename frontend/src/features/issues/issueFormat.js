const TIME_ZONE = 'Asia/Ho_Chi_Minh'

export const ISSUE_STATUS_LABELS = {
  PENDING: 'Chờ duyệt',
  NEEDS_INFO: 'Chờ bổ sung',
  READY: 'Đã duyệt',
  COMPLETED: 'Hoàn tất',
  REJECTED: 'Bị từ chối',
}
export const ISSUE_BADGES = { PENDING: 'pending', NEEDS_INFO: 'needs_info', READY: 'approved', COMPLETED: 'completed', REJECTED: 'rejected' }

export function formatTime(iso) {
  if (!iso) return '—'
  const date = new Date(iso)
  return iso.length === 10 ? date.toLocaleDateString('vi-VN', { timeZone: TIME_ZONE })
    : date.toLocaleString('vi-VN', { timeZone: TIME_ZONE })
}
export const vietnamNowInput = () => new Date().toLocaleString('sv-SE', { timeZone: TIME_ZONE }).replace(' ', 'T')
export const toVietnamIso = value => (value.length === 16 ? value + ':00' : value) + '+07:00'

/** Ô nhập chỉ có phút: rời kho cùng phút với lúc duyệt thì gửi đúng giờ duyệt, để không sớm hơn vài giây. */
export function leftAtIso(value, approvedAt) {
  const iso = toVietnamIso(value)
  const early = new Date(approvedAt) - new Date(iso)
  return early > 0 && early < 60000 ? approvedAt : iso
}

export function documentId(value, prefix) {
  const id = String(value).trim().toUpperCase().replace(new RegExp('^' + prefix + '-'), '').replace(/^0+/, '')
  if (!/^\d{1,19}$/.test(id) || BigInt(id) > 9223372036854775807n) {
    throw new Error('Nhập số nguyên dương hoặc mã dạng ' + prefix + '-0001.')
  }
  return id
}

// Chỉ dùng để chọn giao diện. Không dùng kết quả giải mã thay cho xác thực phía máy chủ.
export function issueRole(token) {
  if (!token) return null
  try {
    const payload = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')
    const bytes = Uint8Array.from(atob(payload), character => character.charCodeAt(0))
    const claims = JSON.parse(new TextDecoder().decode(bytes))
    const roles = claims.role ?? claims.roles ?? claims['http://schemas.microsoft.com/ws/2008/06/identity/claims/role']
    return [roles].flat().find(role => ['CLERK', 'MANAGER', 'REQUESTER'].includes(role)) ?? null
  } catch {
    return null
  }
}

export function lineErrors(error) {
  return Object.fromEntries((error?.items ?? []).map(item => [item.sku, 'expected' in item
    ? 'Cần ' + item.expected + ', đã nhập ' + item.actual
    : 'Cần ' + item.requested + ', còn ' + item.available]))
}
