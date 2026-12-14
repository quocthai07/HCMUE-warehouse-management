export const ROLE_LABELS = {
  requester: 'Người yêu cầu',
  keeper: 'Thủ kho',
  manager: 'Quản lý kho',
}

export const DOC_LABELS = {
  request: 'Đề xuất cấp quà',
  issue: 'Phiếu xuất',
  receipt: 'Phiếu nhập',
  count: 'Phiếu kiểm kê',
}

export const STATUS_LABELS = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
  completed: 'Hoàn tất',
  recorded: 'Đã ghi nhận',
}

export function today() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  const value = (key) => parts.find((part) => part.type === key).value
  return `${value('year')}-${value('month')}-${value('day')}`
}

export const available = (item) => Number(item.onHand) - Number(item.reserved)
export const isLow = (item) => item.active !== false && Number(item.onHand) <= Number(item.threshold)

// Máy chủ lọc chứng từ theo người dùng đã xác thực.
export const visibleDocuments = state => [...state.documents]
