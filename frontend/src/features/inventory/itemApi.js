import { request } from '../../api.js'

// UC02 · BM01: thủ kho, quản lý kho thêm, sửa, ngưng áp dụng mặt hàng và nhóm hàng. Máy chủ vẫn kiểm tra quyền.
const messages = {
  400: 'Thông tin mặt hàng chưa hợp lệ.',
  404: 'Không tìm thấy mặt hàng.',
  409: 'Mã SKU đã tồn tại.',
}

const itemPath = sku => '/items/' + encodeURIComponent(sku)

function checked(data) {
  if (!data || typeof data.sku !== 'string' || typeof data.isActive !== 'boolean') {
    throw new Error('Phản hồi mặt hàng không đúng định dạng.')
  }
  return data
}

export async function listCategories(signal) {
  const data = await request('/categories', { signal })
  if (!Array.isArray(data)) throw new Error('Phản hồi nhóm mặt hàng không đúng định dạng.')
  return data
}

export const createCategory = body => request('/categories', { method: 'POST', body, messages: { 400: 'Thông tin nhóm hàng chưa hợp lệ.' } })
export const updateCategory = (id, body) =>
  request('/categories/' + id, { method: 'PUT', body, messages: { 400: 'Thông tin nhóm hàng chưa hợp lệ.', 404: 'Không tìm thấy nhóm hàng.' } })

export const createItem = async body => checked(await request('/items', { method: 'POST', body, messages }))

export const updateItem = async (sku, body) => checked(await request(itemPath(sku), { method: 'PUT', body, messages }))

export const deactivateItem = async (sku, reason) =>
  checked(await request(itemPath(sku) + '/deactivate', { method: 'POST', body: { reason }, messages }))

export const reactivateItem = async (sku, reason) =>
  checked(await request(itemPath(sku) + '/reactivate', { method: 'POST', body: { reason }, messages }))

// 204: xóa hẳn. Nếu đã phát sinh tồn hoặc chứng từ, API trả mặt hàng ngưng áp dụng.
export async function deleteItem(sku) {
  const result = await request(itemPath(sku), { method: 'DELETE' })
  return result === null ? null : checked(result)
}

/** Kiểm tra phía trình duyệt, cùng quy tắc với ItemService. Trả thông báo lỗi đầu tiên hoặc ''. */
export function itemDetailsProblem({ sku, name, categoryId, unit, specification, minimumStock }, creating) {
  if (creating && !/^[A-Z0-9][A-Z0-9-]{0,31}$/.test(String(sku ?? '').trim().toUpperCase())) {
    return 'Mã SKU gồm 1–32 ký tự chữ in hoa, số hoặc dấu gạch ngang, bắt đầu bằng chữ hoặc số.'
  }
  if (!String(name ?? '').trim()) return 'Vui lòng nhập tên mặt hàng.'
  if (!categoryId) return 'Vui lòng chọn nhóm mặt hàng.'
  if (!String(unit ?? '').trim()) return 'Vui lòng nhập đơn vị tính.'
  if (String(specification ?? '').trim().length > 250) return 'Quy cách tối đa 250 ký tự.'
  if (!Number.isInteger(Number(minimumStock)) || String(minimumStock).trim() === '' || Number(minimumStock) < 0) {
    return 'Ngưỡng cảnh báo phải là số nguyên không âm.'
  }
  return ''
}

export function itemProblem(form, creating) {
  return itemDetailsProblem(form, creating) || (String(form.reason ?? '').trim() ? '' : 'Vui lòng nhập lý do.')
}
