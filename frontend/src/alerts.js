import { request } from './api.js'

const STAFF = ['CLERK', 'MANAGER']

export const DOCUMENTS = {
  STOCKTAKE: { page: 'stocktake', prefix: 'KK', label: 'Kiểm kê' },
  STOCK_REQUEST: { page: 'requests', prefix: 'DX', label: 'Đề nghị' },
  STOCK_ISSUE: { page: 'issues', prefix: 'PX', label: 'Phiếu xuất' },
  STOCK_RECEIPT: { page: 'receipts', prefix: 'PN', label: 'Phiếu nhập' },
}
export const documentCode = (type, id) => `${DOCUMENTS[type].prefix}-${String(id).padStart(4, '0')}`

const EVENTS = {
  SUBMIT: 'đã gửi kết quả', RECOUNT: 'đã mở vòng đếm lại',
  RECONCILE: 'đã được đối soát', CREATE: 'vừa được lập', APPROVE: 'đã được duyệt', REJECT: 'bị từ chối', REQUEST_INFO: 'cần bổ sung', RESUBMIT: 'đã được gửi lại', COMPLETE: 'đã hoàn tất',
}

export async function listNotifications(signal) {
  const data = await request('/notifications?page=1&pageSize=50', { signal })
  if (!Array.isArray(data?.items)) throw new Error('Phản hồi thông báo không đúng định dạng.')
  return data.items
}

// Thông báo theo vai trò: máy chủ đã lọc việc trên phiếu theo quyền đọc; tồn thấp chỉ dành cho thủ kho và quản lý.
export function pickAlerts({ items, notifications }, role) {
  return {
    items: STAFF.includes(role) ? items.filter(item => item.isLowStock) : [],
    notifications: notifications.filter(entry => Object.hasOwn(DOCUMENTS, entry.entityType)),
  }
}

export function notificationText({ entityType, entityId, action, reason }) {
  const { page, label } = DOCUMENTS[entityType]
  const code = documentCode(entityType, entityId)
  return { page, mode: String(entityId), code, title: `${label} ${code} ${EVENTS[action] ?? 'có cập nhật'}`, reason }
}

export const alertKeys = ({ items, notifications }) => [
  ...notifications.map(entry => 'event-' + entry.id),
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
