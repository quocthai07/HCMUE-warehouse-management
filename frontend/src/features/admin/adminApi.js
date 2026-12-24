import { ROLE_LABELS, newPasswordProblem, request } from '../../api.js'
import { DOCUMENTS, documentCode } from '../../alerts.js'

export const PAGE_SIZE = 20

const queryString = params => new URLSearchParams(Object.entries(params).filter(([, value]) => value !== '')).toString()

async function readPage(path, params, signal) {
  const data = await request(`${path}?${queryString({ ...params, pageSize: PAGE_SIZE })}`, { signal })
  if (!Array.isArray(data?.items)) throw new Error('Phản hồi danh sách không đúng định dạng.')
  return data
}

// UC01 · tài khoản, chỉ quản lý kho.
const messages = { 404: 'Không tìm thấy tài khoản.', 409: 'Không thể lưu tài khoản do xung đột dữ liệu.' }

export const listUsers = ({ query, role, isActive, page }, signal) => readPage('/users', { query, role, isActive, page }, signal)
export const getUser = (id, signal) => request('/users/' + encodeURIComponent(id), { signal, messages })
export const saveUser = (id, body) =>
  request(id ? '/users/' + id : '/users', { method: id ? 'PUT' : 'POST', body, messages })
export const setUserStatus = (id, isActive, reason) =>
  request(`/users/${id}/status`, { method: 'PATCH', body: { isActive, reason }, messages })

/** Hồ sơ đầy đủ để gửi; roleProfile chỉ gồm trường của vai trò đang chọn. */
export function userBody(draft, creating) {
  const text = key => draft[key].trim()
  return {
    username: text('username'), fullName: text('fullName'), role: draft.role, department: text('department'), phone: text('phone') || null,
    roleProfile: draft.role === 'CLERK' ? { area: text('area'), shift: text('shift') }
      : draft.role === 'MANAGER' ? { approvalLevel: text('approvalLevel'), approvalLimit: Number(draft.approvalLimit) } : null,
    ...(creating && { initialPassword: draft.initialPassword }),
  }
}

/** Kiểm tra phía trình duyệt, cùng quy tắc với UserService. Trả thông báo lỗi đầu tiên hoặc ''. */
export function userProblem(draft, creating) {
  const missing = key => !draft[key].trim()
  if (!/^[A-Za-z0-9._-]{1,50}$/.test(draft.username.trim())) return 'Tên đăng nhập gồm 1–50 chữ không dấu, số hoặc các dấu . _ -'
  if (missing('fullName')) return 'Vui lòng nhập họ tên.'
  if (missing('department')) return 'Vui lòng nhập bộ phận.'
  if (draft.role === 'CLERK' && missing('area')) return 'Vui lòng nhập khu vực phụ trách.'
  if (draft.role === 'CLERK' && missing('shift')) return 'Vui lòng nhập ca làm việc.'
  if (draft.role === 'MANAGER' && missing('approvalLevel')) return 'Vui lòng nhập cấp duyệt.'
  if (draft.role === 'MANAGER' && !(/^\d+$/.test(draft.approvalLimit) && Number(draft.approvalLimit) <= 2147483647)) {
    return 'Hạn mức duyệt phải là số nguyên không âm.'
  }
  return creating ? newPasswordProblem(draft.initialPassword) : ''
}

// Nhật ký quản trị, chỉ đọc.
export const ENTITY_LABELS = {
  STOCKTAKE: 'Kiểm kê', STOCK_REPORT: 'Báo cáo tồn kho',
  STOCK_REQUEST: 'Đề nghị cấp quà', STOCK_ISSUE: 'Phiếu xuất', STOCK_RECEIPT: 'Phiếu nhập', ITEM: 'Mặt hàng', USER: 'Tài khoản', OPENING: 'Mở sổ',
}
export const ACTION_LABELS = {
  CREATE: 'Lập mới', UPDATE: 'Sửa', APPROVE: 'Duyệt', REJECT: 'Từ chối', REQUEST_INFO: 'Trả bổ sung', RESUBMIT: 'Gửi lại', COMPLETE: 'Hoàn tất',
  DEACTIVATE: 'Ngưng áp dụng', REACTIVATE: 'Áp dụng lại', DELETE: 'Xóa', LOCK: 'Khóa', UNLOCK: 'Mở khóa', CHANGE_PASSWORD: 'Đổi mật khẩu',
  SUBMIT: 'Gửi kiểm kê', RECOUNT: 'Đếm lại', EXPORT: 'Xuất báo cáo', RECONCILE: 'Đối soát',
  BOOTSTRAP: 'Tạo quản lý đầu tiên', OPENING: 'Mở sổ',
}
export const AUDIT_STATUS_LABELS = {
  PENDING: 'Chờ duyệt', NEEDS_INFO: 'Chờ bổ sung', APPROVED: 'Đã duyệt', READY: 'Đã duyệt', REJECTED: 'Từ chối', COMPLETED: 'Hoàn tất',
  COUNTING: 'Đang đếm', CLOSED: 'Khớp sổ',
  ACTIVE: 'Hoạt động', INACTIVE: 'Ngưng áp dụng', LOCKED: 'Đã khóa',
}
const FIELD_LABELS = {
  roundNumber: 'Vòng đếm', countedAt: 'Mốc kiểm kê', participants: 'Thành phần', itemName: 'Tên hàng',
  bookQuantity: 'Tồn sổ', countedQuantity: 'Thực đếm', proposedQuantity: 'Đề xuất', difference: 'Chênh lệch',
  stockVersion: 'Phiên bản tồn', proposedAction: 'Đề xuất xử lý', reason: 'Lý do', status: 'Trạng thái',
  format: 'Định dạng', dataVersion: 'Phiên bản', itemCount: 'Số mặt hàng', remarks: 'Nhận xét', warehouse: 'Kho',
  from: 'Từ ngày', to: 'Đến ngày', sku: 'Mã hàng',
  name: 'Tên', categoryId: 'Mã số nhóm hàng', unit: 'Đơn vị tính', specification: 'Quy cách', minimumStock: 'Ngưỡng cảnh báo', isActive: 'Đang hoạt động',
  id: 'Mã số', username: 'Tên đăng nhập', fullName: 'Họ tên', role: 'Vai trò', department: 'Bộ phận', phone: 'Điện thoại',
  area: 'Khu vực', shift: 'Ca làm việc', approvalLevel: 'Cấp duyệt', approvalLimit: 'Hạn mức duyệt',
  supplierId: 'Mã số nhà cung cấp', supplierName: 'Nhà cung cấp', deliveredBy: 'Người giao', deliveredOn: 'Ngày giao', deliveryNote: 'Chứng từ giao',
  discrepancyReason: 'Lý do chênh lệch', isolationArea: 'Khu cách ly', notes: 'Ghi chú',
  documentQuantity: 'Theo chứng từ', receivedQuantity: 'Thực nhận', acceptedQuantity: 'Đạt chuẩn', damagedQuantity: 'Lỗi',
}

export const entityCode = (type, key) => (Object.hasOwn(DOCUMENTS, type) ? documentCode(type, key) : key)

export const listAuditEvents = (filters, page, signal) => readPage('/audit-events', { ...auditQuery(filters), page }, signal)

/** Máy chủ so khớp đúng khóa: mã in trên phiếu (PX-0012) đổi thành loại phiếu và số, SKU viết hoa như lúc lưu. */
export function auditQuery(filters) {
  if (filters.entityType === 'STOCK_REPORT') return { ...filters, entityKey: filters.entityKey.trim() }
  const entityKey = filters.entityKey.trim().toUpperCase()
  const [, prefix, id] = /^([A-Z]{2})-0*(\d+)$/.exec(entityKey) ?? []
  const type = Object.keys(DOCUMENTS).find(key => DOCUMENTS[key].prefix === prefix)
  return type && (!filters.entityType || filters.entityType === type)
    ? { ...filters, entityType: type, entityKey: id }
    : { ...filters, entityKey }
}

// Trải dữ liệu lồng nhau thành từng trường: dòng hàng theo SKU, hồ sơ vai trò cùng cấp với tài khoản.
function flatten(data, prefix = '') {
  return Object.entries(data ?? {}).flatMap(([key, value]) => {
    if (Array.isArray(value)) return value.flatMap(({ sku, ...line }) => flatten(line, sku + ' · '))
    if (value !== null && typeof value === 'object') return flatten(value, prefix)
    return [[prefix + (Object.hasOwn(FIELD_LABELS, key) ? FIELD_LABELS[key] : key), value]]
  })
}

const show = value => (value == null ? '—' : value === true ? 'Có' : value === false ? 'Không' : Object.hasOwn(ROLE_LABELS, value) ? ROLE_LABELS[value] : String(value))

export function auditChanges(before, after) {
  const [old, next] = [new Map(flatten(before)), new Map(flatten(after))]
  return [...new Set([...old.keys(), ...next.keys()])]
    .map(label => ({ label, before: show(old.get(label)), after: show(next.get(label)), changed: show(old.get(label)) !== show(next.get(label)) }))
    .filter(row => row.changed || row.after !== '—')
}
