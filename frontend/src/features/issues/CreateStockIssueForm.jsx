import { useState } from 'react'
import { newRequestKey } from '../../api.js'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import { formatTime, vietnamToday } from '../requests/requestFormat.js'
import { createIssue } from './issueApi.js'
import { lineErrors } from './issueFormat.js'
import IssueError from './IssueError.jsx'
import './issues.css'

// Lập BM03 từ đề nghị đã duyệt (cấp phát toàn bộ): số xuất phải khớp số đã duyệt, cũng là lượng đang giữ chỗ.
// choices: các đề nghị đã duyệt chưa có phiếu xuất; onPick(id) đổi đề nghị gốc. issue: phiếu chờ bổ sung đang sửa.
export default function CreateStockIssueForm({ request, issue, choices = [], onPick, submit = createIssue, onCreated, onCancel }) {
  const [prepared, setPrepared] = useState(() => (request?.lines ?? []).map(line => String(line.quantity)))
  const [clientRequestId] = useState(newRequestKey)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const lines = request?.lines ?? []
  const matches = lines.map((line, i) => Number(prepared[i]) === line.quantity)
  const allMatch = lines.length > 0 && matches.every(Boolean)
  const total = lines.reduce((sum, line) => sum + line.quantity, 0)
  const options = request && !choices.some(item => item.id === request.id) ? [request, ...choices] : choices

  async function handleSubmit(event) {
    event.preventDefault()
    if (busy || !allMatch) return
    setBusy(true)
    setError(null)
    try {
      onCreated?.(await submit(request.id, {
        clientRequestId,
        preparedInFull: true,
        lines: lines.map((line, i) => ({ sku: line.sku, preparedQuantity: Number(prepared[i]) })),
      }))
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const errors = lineErrors(error)
  return <form className="document-page" onSubmit={handleSubmit}>
    <PageHeader title={issue ? 'Sửa phiếu xuất ' + issue.code : 'Lập phiếu xuất kho'}
      note={issue ? 'BM03 · Bổ sung theo yêu cầu: ' + issue.rejectionReason : 'BM03 · Từ đề nghị cấp quà đã được duyệt'}>
      {onCancel && <button className="btn btn-secondary" type="button" disabled={busy} onClick={onCancel}>Hủy</button>}
      <button className="btn btn-primary" type="submit" disabled={busy || !allMatch}><Icon name="upload" size={18} />{busy ? 'Đang trình duyệt…' : issue ? 'Gửi lại' : 'Trình duyệt'}</button>
    </PageHeader>

    <section className="panel">
      <h2>Thông tin phiếu xuất</h2>
      <div className="form-grid">
        <label className="field">Mã đề nghị gốc
          <select value={request?.id ?? ''} disabled={busy || !!issue} onChange={e => onPick?.(e.target.value)}>
            <option value="">-- Chọn đề nghị đã duyệt --</option>
            {options.map(item => <option key={item.id} value={item.id}>{item.code}</option>)}
          </select>
        </label>
        <label className="field">Mã phiếu xuất<input readOnly value={issue?.code ?? 'Tự động cấp khi lập'} /></label>
        <label className="field">Ngày lập<input readOnly value={formatTime(vietnamToday())} /></label>
        <label className="field">Người nhận<input readOnly value={request?.receiver ?? ''} /></label>
        <label className="field">Bộ phận<input readOnly value={request?.department ?? ''} /></label>
        <label className="field">Người lập<input readOnly value="Thủ kho" /></label>
      </div>
    </section>

    <section className="panel">
      <h2>Đối chiếu hàng giữ chỗ</h2>
      {!request ? <p className="empty-state">{choices.length ? 'Chọn đề nghị gốc để đối chiếu hàng giữ chỗ.' : 'Không có đề nghị đã duyệt nào đang chờ lập phiếu xuất.'}</p> : <>
        <div className="table-scroll"><table className="data-table doc-edit-table">
          <thead><tr><th>Mã SKU</th><th>Tên mặt hàng</th><th>SL đã duyệt</th><th>Giữ chỗ phiếu</th><th>SL xuất</th><th>Đối chiếu</th></tr></thead>
          <tbody>{lines.map((line, i) => <tr key={line.sku}>
            <td data-label="Mã SKU" className="code">{line.sku}</td>
            <td data-label="Tên mặt hàng">{line.name}</td>
            <td data-label="SL đã duyệt">{line.quantity}</td>
            <td data-label="Giữ chỗ phiếu">{line.quantity}</td>
            <td data-label="SL xuất"><input className="qty-input" type="number" required min="1" max="2147483647" disabled={busy}
              aria-label={'Số xuất ' + line.sku} aria-invalid={!matches[i] || !!errors[line.sku]} value={prepared[i]}
              onChange={e => { setPrepared(prepared.map((value, row) => row === i ? e.target.value : value)); setError(null) }} /></td>
            <td data-label="Đối chiếu">{matches[i] ? <span className="badge ok">Khớp</span> : <span className="badge rejected">Lệch</span>}</td>
          </tr>)}</tbody>
        </table></div>
        <p className={'notice issue-check ' + (allMatch ? 'success' : 'warning')} role="status">{allMatch
          ? `Đã đối chiếu đủ ${total} sản phẩm.` + (issue ? '' : ' Đề nghị gốc chưa có phiếu xuất tương ứng.')
          : 'Cấp phát toàn bộ: số xuất của từng dòng phải bằng số đã duyệt.'}</p>
      </>}
      <IssueError error={error} />
    </section>

    <p className="notice">Phiếu xuất sau khi {issue ? 'gửi lại' : 'lập'} sẽ chờ Quản lý kho duyệt. Tồn thực tế và lượng giữ chỗ chưa thay đổi.</p>
  </form>
}
