import { useEffect, useState } from 'react'
import { documentId, formatTime } from '../requests/requestFormat.js'
import '../requests/requests.css'
import ReceiptDetail from './ReceiptDetail.jsx'
import ReceiptForm from './ReceiptForm.jsx'
import { RECEIPT_STATUS_LABELS, listReceipts } from './receiptApi.js'

// #receipts: danh sách, #receipts/new: thủ kho lập phiếu, #receipts/{id}: chi tiết.
export default function ServerReceipts({ role, mode, navigate }) {
  const [receipts, setReceipts] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const creating = mode === 'new' && role === 'CLERK'
  const selectedId = /^[1-9]\d{0,17}$/.test(mode ?? '') ? mode : null
  const listing = !creating && !selectedId

  useEffect(() => {
    if (!listing) return
    const controller = new AbortController()
    listReceipts(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) { setReceipts(data); setError('') } })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [listing, reload])

  if (creating) {
    return <ReceiptForm onCancel={() => navigate('receipts')}
      onCreated={created => { setNotice(`Đã lập ${created.code}, chờ quản lý kho duyệt.`); navigate('receipts', documentId(created.code, 'PN')) }} />
  }
  if (selectedId) {
    return <div className="document-page">
      {notice && <p className="doc-info-note" role="status">{notice}</p>}
      <ReceiptDetail key={selectedId} receiptId={selectedId} role={role}
        onBack={() => { setNotice(''); navigate('receipts') }} onUpdated={() => setReload(v => v + 1)} />
    </div>
  }

  return <section className="panel request-panel">
    <div className="panel-heading">
      <div>
        <h2>Danh sách phiếu nhập kho</h2>
        <p className="muted">Tồn kho chỉ tăng khi phiếu nhập được quản lý kho duyệt.</p>
      </div>
      <div className="page-actions">
        <button type="button" className="btn btn-secondary" onClick={() => { setReceipts(null); setReload(v => v + 1) }}>Làm mới</button>
        {role === 'CLERK' && <button type="button" className="btn btn-primary" onClick={() => navigate('receipts', 'new')}>+ Lập phiếu nhập</button>}
      </div>
    </div>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {!receipts && !error && <p role="status" className="empty-state">Đang tải phiếu nhập…</p>}
    {receipts && (receipts.length === 0
      ? <p className="empty-state">Chưa có phiếu nhập kho nào.</p>
      : <div className="table-scroll"><table className="data-table request-list-table">
        <thead><tr><th>Mã phiếu</th><th>Nhà cung cấp · Chứng từ</th><th className="doc-number">Đạt / Lỗi</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>{receipts.map(receipt => {
          const id = documentId(receipt.code, 'PN')
          const sum = key => receipt.lines.reduce((total, line) => total + line[key], 0)
          return <tr key={id}>
            <td><button type="button" className="doc-link" onClick={() => navigate('receipts', id)}>{receipt.code}</button>
              <small className="doc-cell-sub">{formatTime(receipt.createdAt)}</small></td>
            <td><b>{receipt.supplierName}</b><small className="doc-cell-sub">{receipt.deliveryNote}</small></td>
            <td className="doc-number">{sum('acceptedQuantity')} / {sum('damagedQuantity')}<small className="doc-cell-sub">{receipt.lines.length} dòng hàng</small></td>
            <td><span className={'badge ' + receipt.status.toLowerCase()}>{RECEIPT_STATUS_LABELS[receipt.status]}</span></td>
            <td><button type="button" className="btn btn-secondary doc-small-btn" onClick={() => navigate('receipts', id)}>Chi tiết</button></td>
          </tr>
        })}</tbody>
      </table></div>)}
  </section>
}
