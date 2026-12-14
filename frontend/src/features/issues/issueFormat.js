const TIME_ZONE = 'Asia/Ho_Chi_Minh'

export const ISSUE_STATUS_LABELS = {
  PENDING: 'Chờ duyệt',
  READY: 'Được phép bàn giao',
  COMPLETED: 'Hoàn tất',
  REJECTED: 'Từ chối',
}

export function formatTime(iso) {
  if (!iso) return '—'
  const date = new Date(iso)
  return iso.length === 10 ? date.toLocaleDateString('vi-VN', { timeZone: TIME_ZONE })
    : date.toLocaleString('vi-VN', { timeZone: TIME_ZONE })
}
export const vietnamNowInput = () => new Date().toLocaleString('sv-SE', { timeZone: TIME_ZONE }).replace(' ', 'T')
export const toVietnamIso = value => (value.length === 16 ? value + ':00' : value) + '+07:00'

export function documentId(value, prefix) {
  const id = String(value).trim().toUpperCase().replace(new RegExp('^' + prefix + '-'), '').replace(/^0+/, '')
  if (!/^\d{1,19}$/.test(id) || BigInt(id) > 9223372036854775807n) {
    throw new Error('Nhập số nguyên dương hoặc mã dạng ' + prefix + '-0001.')
  }
  return id
}

export function lineErrors(error) {
  return Object.fromEntries((error?.items ?? []).map(item => [item.sku, 'expected' in item
    ? 'Cần ' + item.expected + ', đã nhập ' + item.actual
    : 'Cần ' + item.requested + ', còn ' + item.available]))
}
