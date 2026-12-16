const STAFF = ['CLERK', 'MANAGER']

// Thông báo theo vai trò: việc đang chờ mình xử lý, hoặc tiến độ đề xuất của chính mình.
export function pickAlerts({ items, requests }, role, userId) {
  return {
    items: STAFF.includes(role) ? items.filter(item => item.isLowStock) : [],
    requests: requests.filter(request =>
      (role === 'MANAGER' && request.status === 'PENDING')
      || (role === 'CLERK' && request.status === 'APPROVED' && request.issueId == null)
      || (role === 'REQUESTER' && request.requesterId === userId)),
  }
}

// Khóa gồm cả trạng thái: đề xuất đã xem vẫn báo lại khi được duyệt / từ chối / hoàn tất.
export const alertKeys = ({ items, requests }) => [
  ...requests.map(request => `${request.code}:${request.status}`),
  ...items.map(item => `sku-${item.sku}`),
]

// shortcut: "đã xem" lưu trên trình duyệt này, chưa đồng bộ giữa các máy; cần thì lưu trên máy chủ.
const seenKey = userId => 'warehouse-seen-alerts:' + userId

function readSeen(userId) {
  try {
    return new Set(JSON.parse(globalThis.localStorage?.getItem(seenKey(userId)) ?? '[]'))
  } catch {
    return new Set()
  }
}

export const countUnseen = (keys, userId) => {
  const seen = readSeen(userId)
  return keys.filter(key => !seen.has(key)).length
}

export function markSeen(keys, userId) {
  try {
    globalThis.localStorage?.setItem(seenKey(userId), JSON.stringify(keys))
  } catch {
    // Trình duyệt chặn localStorage: chấm đỏ sẽ hiện lại, không mất dữ liệu.
  }
}
