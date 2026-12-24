import { PrintReceipt } from '../print/Forms.jsx'
import { useActionFeedback } from '../../useActionFeedback.js'
import { useEffect, useState } from 'react'
import { isStale } from '../../api.js'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import { formatTime } from '../requests/requestFormat.js'
import ReceiptForm from './ReceiptForm.jsx'
import {
  RECEIPT_STATUS_LABELS, approveReceipt, getReceipt, reconcileReceipt, rejectReceipt, requestReceiptInfo,
} from './receiptApi.js'

const DECISIONS = {
  reject: { label: 'Lý do từ chối', submit: 'Xác nhận từ chối', run: rejectReceipt, done: r => `Đã từ chối ${r.code}. Tồn kho giữ nguyên.` },
  info: { label: 'Nội dung cần bổ sung', submit: 'Trả về thủ kho', run: requestReceiptInfo, done: r => `Đã trả ${r.code} để thủ kho bổ sung.` },
}
const blankReconcile = () => ({ contactName: '', occurredAt: '', outcome: '', actionTaken: '' })

export default function ReceiptDetail({ receiptId, role, onBack, onUpdated }) {
  const [receipt, setReceipt] = useState(null)
  const [error, setError] = useState('')
  const notify = useActionFeedback()
  const [busy, setBusy] = useState(true)
  const [deciding, setDeciding] = useState(null)
  const [reason, setReason] = useState('')
  const [reconciling, setReconciling] = useState(false)
  const [reconcile, setReconcile] = useState(blankReconcile)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    getReceipt(receiptId, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) setReceipt(data) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [receiptId])

  function updated(next, message) {
    setReceipt(next)
    setDeciding(null); setReason(''); setReconciling(false); setReconcile(blankReconcile()); setEditing(false)
    notify(message)
    onUpdated?.()
  }

  async function act(run, message) {
    setBusy(true); setError('')
    try {
      const next = await run()
      updated(next, message(next))
    } catch (err) {
      setError(err.message)
      if (isStale(err)) {
        setDeciding(null); setReason(''); setReconciling(false)
        try { setReceipt(await getReceipt(receiptId)) } catch { setReceipt(null) }
      }
    } finally {
      setBusy(false)
    }
  }

  const back = <button type="button" className="btn btn-secondary" onClick={onBack}><Icon name="back" size={18} />Quay lại</button>
  if (!receipt) {
    return <>
      <PageHeader title="Phiếu nhập kho" note="BM04">{back}</PageHeader>
      <section className="panel request-panel">
        {busy ? <p role="status">Đang tải phiếu nhập…</p> : <p className="error-banner" role="alert">{error}</p>}
      </section>
    </>
  }
  if (editing) {
    return <ReceiptForm receipt={receipt} onCancel={() => setEditing(false)}
      onCreated={next => updated(next, `Đã gửi lại ${next.code}, chờ quản lý kho duyệt.`)} />
  }

  const canReview = role === 'MANAGER' && receipt.status === 'PENDING'
  const open = receipt.status === 'PENDING' || receipt.status === 'NEEDS_INFO'
  const canReconcile = role === 'CLERK' && open
  const canResubmit = role === 'CLERK' && receipt.status === 'NEEDS_INFO'
  const reasonLabel = receipt.status === 'REJECTED' ? 'Lý do từ chối' : 'Yêu cầu bổ sung'
  const fields = [
    ['Nhà cung cấp', receipt.supplierName],
    ['Người giao', receipt.deliveredBy ?? '—'],
    ['Ngày giao', formatTime(receipt.deliveredOn)],
    ['Số chứng từ giao hàng', receipt.deliveryNote],
    ['Khu cách ly hàng lỗi', receipt.isolationArea ?? '—'],
    ['Lý do chênh lệch', receipt.discrepancyReason ?? '—'],
    ['Thời gian lập', formatTime(receipt.createdAt)],
    ['Thời gian xử lý', formatTime(receipt.reviewedAt)],
    ...(receipt.notes ? [['Ghi chú', receipt.notes]] : []),
    ...(receipt.rejectionReason ? [[reasonLabel, receipt.rejectionReason]] : []),
  ]
  const decision = deciding && DECISIONS[deciding]
  const toggle = key => { setDeciding(current => (current === key ? null : key)); setError('') }
  const editReconcile = key => event => { setReconcile({ ...reconcile, [key]: event.target.value }); setError('') }

  function submitReconcile(event) {
    event.preventDefault()
    const { contactName, occurredAt, outcome, actionTaken } = reconcile
    if (!contactName.trim() || !occurredAt || !outcome.trim() || !actionTaken.trim()) {
      setError('Vui lòng nhập đủ người đại diện, thời điểm, kết quả và cách xử lý.'); return
    }
    const at = new Date(occurredAt)
    if (at > new Date()) { setError('Thời điểm đối soát không được sau hiện tại.'); return }
    act(() => reconcileReceipt(receipt.id, {
      contactName: contactName.trim(), occurredAt: at.toISOString(), outcome: outcome.trim(), actionTaken: actionTaken.trim(),
    }, receipt.version), r => `Đã ghi biên bản đối soát cho ${r.code}. Tồn kho không đổi.`)
  }

  return <>
    <PageHeader title={'Phiếu nhập ' + receipt.code} note={'BM04 · ' + receipt.supplierName}>
      {back}
      <PrintReceipt doc={receipt}/>
      {canReconcile && <button type="button" className="btn btn-secondary" disabled={busy}
        onClick={() => { setReconciling(value => !value); setError('') }}>Ghi đối soát NCC</button>}
      {canResubmit && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setEditing(true)}>
        <Icon name="upload" size={18} />Sửa và gửi lại</button>}
      {canReview && <>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => toggle('info')}>Trả bổ sung</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => toggle('reject')}>Từ chối</button>
        <button type="button" className="btn btn-primary" disabled={busy}
          onClick={() => act(() => approveReceipt(receipt.id, receipt.version), r => `Đã duyệt ${r.code}. Tồn kho đã cộng số hàng đạt chuẩn.`)}>Duyệt nhập kho</button>
      </>}
    </PageHeader>
    <section className="panel request-panel">
      <div className="panel-heading">
        <h2>Thông tin phiếu nhập</h2>
        <span role="status" className={'badge ' + receipt.status.toLowerCase()}>{RECEIPT_STATUS_LABELS[receipt.status]}</span>
      </div>

      {error && <p className="error-banner" role="alert">{error}</p>}
      {canReview && decision && <form className="request-filters" onSubmit={event => {
        event.preventDefault()
        if (!reason.trim()) { setError(`Vui lòng nhập ${decision.label.toLowerCase()}.`); return }
        act(() => decision.run(receipt.id, reason.trim(), receipt.version), decision.done)
      }}>
        <label className="field">{decision.label}
          <input value={reason} onChange={e => setReason(e.target.value)} maxLength={250} disabled={busy} required />
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy}>{decision.submit}</button>
      </form>}

      <dl className="doc-meta-grid">
        {fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>

      <div className="table-scroll">
        <table className="data-table">
          <thead><tr>
            <th>Mặt hàng</th><th className="doc-number">Theo chứng từ</th><th className="doc-number">Thực nhận</th>
            <th className="doc-number">Đạt chuẩn</th><th className="doc-number">Lỗi</th>
            <th className="doc-number">Thiếu</th><th className="doc-number">Thừa</th>
          </tr></thead>
          <tbody>{receipt.lines.map(line => <tr key={line.sku}>
            <td><b>{line.name}</b><small className="doc-cell-sub">{line.sku} · {line.unit}</small></td>
            <td className="doc-number">{line.documentQuantity}</td>
            <td className="doc-number">{line.receivedQuantity}</td>
            <td className="doc-number">{line.acceptedQuantity}</td>
            <td className="doc-number">{line.damagedQuantity}</td>
            <td className="doc-number">{line.shortQuantity}</td>
            <td className="doc-number">{line.excessQuantity}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>

    {(reconciling || receipt.reconciliations.length > 0) && <section className="panel request-panel">
      <div className="panel-heading"><h2>Biên bản đối soát nhà cung cấp</h2></div>
      {canReconcile && reconciling && <form className="form-grid" onSubmit={submitReconcile} noValidate>
        <label className="field">Người đại diện NCC *
          <input value={reconcile.contactName} onChange={editReconcile('contactName')} maxLength={120} disabled={busy} required />
        </label>
        <label className="field">Thời điểm đối soát *
          <input type="datetime-local" value={reconcile.occurredAt} onChange={editReconcile('occurredAt')} disabled={busy} required />
        </label>
        <label className="field">Kết quả *
          <input value={reconcile.outcome} onChange={editReconcile('outcome')} maxLength={500} disabled={busy} required
            placeholder="Ví dụ: Hai bên xác nhận thiếu 1, lỗi 1" />
        </label>
        <label className="field">Cách xử lý *
          <input value={reconcile.actionTaken} onChange={editReconcile('actionTaken')} maxLength={500} disabled={busy} required
            placeholder="Ví dụ: Cách ly, hẹn bổ sung chứng từ" />
        </label>
        <div className="request-info-actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setReconciling(false)}>Hủy</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>Lưu biên bản</button>
        </div>
      </form>}
      {receipt.reconciliations.length > 0 && <div className="table-scroll">
        <table className="data-table">
          <thead><tr><th>Thời điểm</th><th>Người đại diện</th><th>Kết quả</th><th>Cách xử lý</th></tr></thead>
          <tbody>{receipt.reconciliations.map(item => <tr key={item.id}>
            <td>{formatTime(item.occurredAt)}</td><td>{item.contactName}</td><td>{item.outcome}</td><td>{item.actionTaken}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>}
  </>
}
