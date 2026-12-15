import { useEffect, useState } from 'react'
import { formatTime } from '../requests/requestFormat.js'
import { RECEIPT_STATUS_LABELS, approveReceipt, getReceipt, rejectReceipt } from './receiptApi.js'

export default function ReceiptDetail({ receiptId, role, onBack, onUpdated }) {
  const [receipt, setReceipt] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(true)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    getReceipt(receiptId, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) setReceipt(data) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [receiptId])

  async function act(run, message) {
    setBusy(true); setError(''); setNotice('')
    try {
      const updated = await run()
      setReceipt(updated)
      setRejecting(false)
      setNotice(message(updated))
      onUpdated?.()
    } catch (err) {
      setError(err.message)
      // Phiếu đã được người khác xử lý: tải lại để thấy trạng thái mới.
      if (err.code === 'INVALID_STATE') getReceipt(receiptId).then(setReceipt).catch(() => {})
    } finally {
      setBusy(false)
    }
  }

  if (!receipt) {
    return <section className="panel request-panel">
      {busy ? <p role="status">Đang tải phiếu nhập…</p> : <p className="error-banner" role="alert">{error}</p>}
      <button type="button" className="btn btn-secondary" onClick={onBack}>Quay lại danh sách</button>
    </section>
  }

  const canReview = role === 'MANAGER' && receipt.status === 'PENDING'
  const fields = [
    ['Nhà cung cấp', receipt.supplierName],
    ['Số chứng từ giao hàng', receipt.deliveryNote],
    ['Khu cách ly hàng lỗi', receipt.isolationArea ?? '—'],
    ['Ghi chú', receipt.notes ?? '—'],
    ['Thời gian lập', formatTime(receipt.createdAt)],
    ['Thời gian xử lý', formatTime(receipt.reviewedAt) || '—'],
    ...(receipt.rejectionReason ? [['Lý do từ chối', receipt.rejectionReason]] : []),
  ]

  return <section className="panel request-panel">
    <header className="panel-heading">
      <div className="page-actions">
        <h2>Phiếu nhập {receipt.code}</h2>
        <span role="status" className={'badge ' + receipt.status.toLowerCase()}>{RECEIPT_STATUS_LABELS[receipt.status]}</span>
      </div>
      <div className="page-actions">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onBack}>Danh sách</button>
        {canReview && <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setRejecting(value => !value)}>Từ chối</button>
          <button type="button" className="btn btn-primary" disabled={busy}
            onClick={() => act(() => approveReceipt(receipt.id), r => `Đã duyệt ${r.code}. Tồn kho đã cộng số hàng đạt chuẩn.`)}>Duyệt nhập kho</button>
        </>}
      </div>
    </header>

    {notice && <p className="doc-info-note" role="status">{notice}</p>}
    {error && <p className="error-banner" role="alert">{error}</p>}
    {rejecting && <form className="request-filters" onSubmit={event => {
      event.preventDefault()
      if (!reason.trim()) { setError('Vui lòng nhập lý do từ chối.'); return }
      act(() => rejectReceipt(receipt.id, reason.trim()), r => `Đã từ chối ${r.code}. Tồn kho giữ nguyên.`)
    }}>
      <label className="field">Lý do từ chối
        <input value={reason} onChange={e => setReason(e.target.value)} maxLength={250} disabled={busy} required />
      </label>
      <button type="submit" className="btn btn-primary" disabled={busy}>Xác nhận từ chối</button>
    </form>}

    <dl className="doc-meta-grid">
      {fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>

    <div className="table-scroll">
      <table className="data-table">
        <thead><tr>
          <th>Mặt hàng</th><th className="doc-number">Theo chứng từ</th><th className="doc-number">Thực nhận</th>
          <th className="doc-number">Đạt chuẩn</th><th className="doc-number">Lỗi</th><th className="doc-number">Thiếu</th>
        </tr></thead>
        <tbody>{receipt.lines.map(line => <tr key={line.sku}>
          <td><b>{line.name}</b><small className="doc-cell-sub">{line.sku} · {line.unit}</small></td>
          <td className="doc-number">{line.documentQuantity}</td>
          <td className="doc-number">{line.receivedQuantity}</td>
          <td className="doc-number">{line.acceptedQuantity}</td>
          <td className="doc-number">{line.damagedQuantity}</td>
          <td className="doc-number">{line.shortQuantity}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>
}
