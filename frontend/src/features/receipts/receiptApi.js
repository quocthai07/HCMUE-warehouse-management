import { request } from '../../api.js'
import { documentId } from '../requests/requestFormat.js'

// UC08 · BM04: thủ kho lập phiếu nhập, quản lý duyệt mới cộng tồn hàng đạt.
export const RECEIPT_STATUS_LABELS = { PENDING: 'Chờ duyệt', APPROVED: 'Đã nhập kho', REJECTED: 'Bị từ chối' }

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
export const approveReceipt = async id => checked(await request(receiptPath(id) + '/approve', { method: 'POST', messages }))
export const rejectReceipt = async (id, reason) =>
  checked(await request(receiptPath(id) + '/reject', { method: 'POST', body: { reason }, messages }))

/** RBTV6 ở trình duyệt: thực nhận = đạt + lỗi, không vượt số chứng từ. Trả lỗi đầu tiên hoặc ''. */
export function receiptLineProblem({ sku, documentQuantity, acceptedQuantity, damagedQuantity }) {
  const [doc, ok, bad] = [documentQuantity, acceptedQuantity, damagedQuantity].map(v => (String(v).trim() === '' ? NaN : Number(v)))
  if (!sku) return 'Vui lòng chọn mặt hàng cho tất cả các dòng.'
  if (!Number.isInteger(doc) || doc <= 0) return `Dòng ${sku}: số theo chứng từ phải là số nguyên dương.`
  if (!Number.isInteger(ok) || ok < 0 || !Number.isInteger(bad) || bad < 0) return `Dòng ${sku}: số đạt và số lỗi phải là số nguyên không âm.`
  if (ok + bad > doc) return `Dòng ${sku}: thực nhận (${ok + bad}) vượt số theo chứng từ (${doc}).`
  return ''
}
