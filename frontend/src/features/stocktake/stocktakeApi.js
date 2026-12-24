import { request } from '../../api.js'
import { documentId } from '../requests/requestFormat.js'

// UC09 · BM05: Adapter API kiểm kê & đề nghị điều chỉnh tồn (bàn giao W4-TH cho W4-L).
export const STOCKTAKE_STATUS_LABELS = {
  COUNTING: 'Đang đếm',
  PENDING: 'Chờ duyệt',
  NEEDS_INFO: 'Chờ bổ sung',
  APPROVED: 'Đã điều chỉnh',
  REJECTED: 'Từ chối',
  CLOSED: 'Khớp sổ · Đã đóng',
}

const messages = {
  400: 'Dữ liệu biên bản kiểm kê chưa hợp lệ.',
  401: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
  403: 'Tài khoản không có quyền thực hiện thao tác kiểm kê này.',
  404: 'Không tìm thấy biên bản kiểm kê.',
  409: 'Tồn kho hoặc trạng thái biên bản đã thay đổi. Vui lòng đối chiếu lại.',
}

function checked(data) {
  if (
    !data ||
    data.id == null ||
    !/^KK-\d+$/.test(data.code ?? '') ||
    !Number.isSafeInteger(data.version) ||
    data.version <= 0 ||
    !Object.hasOwn(STOCKTAKE_STATUS_LABELS, data.status) ||
    !Array.isArray(data.lines)
  ) {
    throw new Error('Phản hồi biên bản kiểm kê không đúng định dạng.')
  }
  try {
    documentId(data.code, 'KK')
  } catch {
    throw new Error('Phản hồi biên bản kiểm kê không đúng định dạng.')
  }
  return data
}

const stocktakePath = id => '/stocktakes/' + documentId(id, 'KK')

export async function listStocktakes(status, signal) {
  const query = status ? '?status=' + encodeURIComponent(status) : ''
  const data = await request('/stocktakes' + query, { signal, messages })
  if (!Array.isArray(data)) throw new Error('Phản hồi danh sách biên bản kiểm kê không đúng định dạng.')
  return data.map(checked)
}

export const getStocktake = async (id, signal) =>
  checked(await request(stocktakePath(id), { signal, messages }))

export const createStocktake = async body =>
  checked(await request('/stocktakes', { method: 'POST', body, messages }))

export const submitStocktake = async (id, body, version) =>
  checked(await request(stocktakePath(id) + '/submit', { method: 'POST', body, version, messages }))

export const recountStocktake = async (id, reason, version) =>
  checked(await request(stocktakePath(id) + '/recount', { method: 'POST', body: { reason }, version, messages }))

export const approveStocktake = async (id, version) =>
  checked(await request(stocktakePath(id) + '/approve', { method: 'POST', version, messages }))

export const rejectStocktake = async (id, reason, version) =>
  checked(await request(stocktakePath(id) + '/reject', { method: 'POST', body: { reason }, version, messages }))

export const requestStocktakeInfo = async (id, reason, version) =>
  checked(await request(stocktakePath(id) + '/request-info', { method: 'POST', body: { reason }, version, messages }))
