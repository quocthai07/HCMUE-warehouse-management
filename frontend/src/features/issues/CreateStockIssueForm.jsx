import { useState } from 'react'
import { createIssue } from './issueApi.js'
import { documentId, lineErrors } from './issueFormat.js'
import IssueError from './IssueError.jsx'
import './issues.css'

const blank = () => ({ sku: '', preparedQuantity: '' })

// Khi chưa có API đọc BM02, thủ kho chép chính xác mã và số lượng trên phiếu gốc.
export default function CreateStockIssueForm({ request, submit = createIssue, onCreated, onCancel }) {
  const [code, setCode] = useState(request?.code ?? '')
  const [lines, setLines] = useState(() => request
    ? request.lines.map(line => ({ ...line, preparedQuantity: line.quantity }))
    : [blank()])
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  function change(next) {
    setLines(next)
    setError(null)
    setConfirmed(false)
  }
  function edit(index, key, value) {
    change(lines.map((line, i) => i === index ? { ...line, [key]: value } : line))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (busy || !confirmed) return
    setBusy(true)
    setError(null)
    try {
      const id = request?.id ?? documentId(code, 'DX')
      const prepared = lines.map(line => ({ sku: line.sku.trim(), preparedQuantity: Number(line.preparedQuantity) }))
      if (prepared.some(line => !line.sku) || new Set(prepared.map(line => line.sku)).size !== lines.length) {
        throw new Error('Mỗi dòng cần một mã SKU riêng. Vui lòng gộp các dòng trùng mã.')
      }
      const issue = await submit(id, { preparedInFull: confirmed, lines: prepared })
      onCreated?.(issue)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const errors = lineErrors(error)
  return <form className="document-page" onSubmit={handleSubmit}>
    <section className="panel issue-panel">
      <div className="panel-heading">
        <h2>Thông tin phiếu xuất</h2><span className="badge pending">BM03</span>
      </div>
      {request ? <dl className="doc-meta-grid">
        <div><dt>Đề xuất gốc</dt><dd>{request.code}</dd></div>
        <div><dt>Đơn vị nhận</dt><dd>{request.department}</dd></div>
        <div><dt>Người nhận</dt><dd>{request.receiver}</dd></div>
        <div className="doc-wide"><dt>Mục đích</dt><dd>{request.purpose}</dd></div>
      </dl> : <label className="field">Mã đề xuất đã duyệt (BM02)
        <input required value={code} placeholder="DX-0001" disabled={busy}
          onChange={e => { setCode(e.target.value); setConfirmed(false); setError(null) }}/>
        <small>Nhập từng SKU và số đã soạn theo phiếu gốc. Máy chủ sẽ kiểm tra toàn bộ phiếu khi bạn gửi.</small>
      </label>}
    </section>
    <section className="panel issue-panel">
      <div className="panel-heading"><h2>Chi tiết hàng xuất</h2>
        {!request && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => change([...lines, blank()])}>+ Thêm dòng hàng</button>}
      </div>
      <div className="table-scroll"><table className="data-table doc-edit-table">
        <thead><tr><th>{request ? 'Mặt hàng' : 'Mã SKU'}</th>{request && <th>Số đã duyệt</th>}<th>Số đã soạn</th>{!request && <th aria-label="Xóa dòng"/>}</tr></thead>
        <tbody>{lines.map((line, i) => <tr key={i}>
          <td data-label="Mã SKU">{request ? <><b>{line.name}</b><small className="doc-cell-sub">{line.sku}</small></> :
            <input aria-label={'SKU dòng ' + (i + 1)} required maxLength={32} disabled={busy} value={line.sku} onChange={e => edit(i, 'sku', e.target.value)}/>}</td>
          {request && <td data-label="Đã duyệt">{line.quantity} {line.unit}</td>}
          <td data-label="Đã soạn"><input type="number" required min="1" max="2147483647" disabled={busy}
            aria-label={'Số đã soạn dòng ' + (i + 1)} aria-invalid={!!errors[line.sku.trim()]}
            value={line.preparedQuantity} onChange={e => edit(i, 'preparedQuantity', e.target.value)}/></td>
          {!request && <td><button type="button" className="doc-remove" aria-label={'Xóa dòng ' + (i + 1)} disabled={busy || lines.length === 1}
            onClick={() => change(lines.filter((_, row) => i !== row))}>Xóa</button></td>}
        </tr>)}</tbody>
      </table></div>
      <label className="doc-check"><input type="checkbox" required disabled={busy} checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>
        Đã soạn đủ hàng đạt chuẩn và đối chiếu từng dòng với đề xuất gốc.</label>
      <IssueError error={error}/>
      <div className="issue-actions">
        {onCancel && <button className="btn btn-secondary" type="button" disabled={busy} onClick={onCancel}>Hủy</button>}
        <button className="btn btn-primary" type="submit" disabled={busy || !confirmed}>{busy ? 'Đang lập phiếu…' : 'Lập phiếu xuất'}</button>
      </div>
    </section>
  </form>
}
