const TIME_ZONE = 'Asia/Ho_Chi_Minh'

export const ISSUE_STATUS_LABELS = {
  PENDING: 'Chờ duyệt',
  READY: 'Được phép bàn giao',
  COMPLETED: 'Hoàn tất',
}

export const formatTime = (iso) => (iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: TIME_ZONE }) : '—')

// Giá trị cho <input type="datetime-local">, theo giờ Việt Nam bất kể múi giờ của máy.
export const vietnamNowInput = () =>
  new Date().toLocaleString('sv-SE', { timeZone: TIME_ZONE }).replace(' ', 'T')

// Ô giờ không mang múi giờ, API cần ISO 8601 có offset.
export const toVietnamIso = (inputValue) =>
  `${inputValue.length === 16 ? `${inputValue}:00` : inputValue}+07:00`

/** Đổi `items` của lỗi API thành thông báo theo SKU. */
export function lineErrors(error) {
  const messages = {}
  for (const item of error?.items ?? []) {
    messages[item.sku] =
      'expected' in item
        ? `Cần ${item.expected}, đã nhập ${item.actual}`
        : `Cần ${item.requested}, còn ${item.available}`
  }
  return messages
}
