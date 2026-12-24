import { request } from '../../api.js'
import { documentId } from '../requests/requestFormat.js'

// UC08 · BM04: thủ kho lập phiếu nhập, quản lý duyệt mới cộng tồn hàng đạt.
export const RECEIPT_STATUS_LABELS = { PENDING: 'Chờ duyệt', NEEDS_INFO: 'Chờ bổ sung', APPROVED: 'Đã nhập kho', REJECTED: 'Bị từ chối' }

const messages = {
  400: 'Dữ liệu phiếu nhập chưa hợp lệ.',
  404: 'Không tìm thấy phiếu nhập.',
  409: 'Phiếu nhập đã được xử lý trước đó.',
}

function checked(data) {
  if (!data || !/^PN-\d+$/.test(data.code ?? '') || !Object.hasOwn(RECEIPT_STATUS_LABELS, data.status) || !Array.isArray(data.lines)) {
    throw new Error('Phản hồi phiếu nhập không đúng định dạng.')
  }
  return data
}

const receiptPath = id => '/receipts/' + documentId(id, 'PN')

export async function listReceipts(signal) {
  const data = await request('/receipts', { signal, messages })
  if (!Array.isArray(data)) throw new Error('Phản hồi danh sách phiếu nhập không đúng định dạng.')
  return data.map(checked)
}

export const getReceipt = async (id, signal) => checked(await request(receiptPath(id), { signal, messages }))
export const createReceipt = async body => checked(await request('/receipts', { method: 'POST', body, messages }))
export const approveReceipt = async (id, version) =>
  checked(await request(receiptPath(id) + '/approve', { method: 'POST', version, messages }))
export const rejectReceipt = async (id, reason, version) =>
  checked(await request(receiptPath(id) + '/reject', { method: 'POST', body: { reason }, version, messages }))
export const requestReceiptInfo = async (id, reason, version) =>
  checked(await request(receiptPath(id) + '/request-info', { method: 'POST', body: { reason }, version, messages }))
export const resubmitReceipt = async (id, body, version) =>
  checked(await request(receiptPath(id) + '/resubmit', { method: 'POST', body, version, messages }))
export const reconcileReceipt = async (id, body, version) =>
  checked(await request(receiptPath(id) + '/reconcile', { method: 'POST', body, version, messages }))

export async function listSuppliers(signal) {
  const data = await request('/suppliers', { signal, messages })
  if (!Array.isArray(data)) throw new Error('Phản hồi danh sách nhà cung cấp không đúng định dạng.')
  return data
}

export const createSupplier = body => request('/suppliers', { method: 'POST', body, messages })
export const updateSupplier = (id, body) => request('/suppliers/' + id, { method: 'PUT', body, messages })

/** RBTV6 ở trình duyệt: thực nhận = đạt + lỗi. Giao thừa hợp lệ khi có lý do. Trả lỗi đầu tiên hoặc ''. */
export function receiptLineProblem({ sku, documentQuantity, receivedQuantity, acceptedQuantity, damagedQuantity }) {
  const [doc, got, ok, bad] = [documentQuantity, receivedQuantity, acceptedQuantity, damagedQuantity]
    .map(v => (String(v).trim() === '' ? NaN : Number(v)))
  if (!sku) return 'Vui lòng chọn mặt hàng cho tất cả các dòng.'
  if (!Number.isInteger(doc) || doc <= 0) return `Dòng ${sku}: số theo chứng từ phải là số nguyên dương.`
  if ([got, ok, bad].some(v => !Number.isInteger(v) || v < 0)) return `Dòng ${sku}: thực nhận, đạt và lỗi phải là số nguyên không âm.`
  if (ok + bad !== got) return `Dòng ${sku}: thực nhận (${got}) phải bằng đạt chuẩn (${ok}) + lỗi (${bad}).`
  return ''
}

export const lineHasDiscrepancy = line =>
  Number(line.receivedQuantity) !== Number(line.documentQuantity) || Number(line.damagedQuantity) > 0
