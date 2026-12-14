import { useEffect, useState } from 'react'
import { approveIssue, completeIssue, getIssue, rejectIssue } from './issueApi.js'
import { ISSUE_STATUS_LABELS, formatTime, lineErrors } from './issueFormat.js'
import PrintIssue from './PrintIssue.jsx'
import IssueError from './IssueError.jsx'
import HandoverForm from './HandoverForm.jsx'
import './issues.css'

export default function StockIssueDetail({ issueId, role, onChange }) {
  const [issue, setIssue] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(true)
  const [reload, setReload] = useState(0)
  const [reason, setReason] = useState('')
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    getIssue(issueId, signal)
      .then(data => { if (!controller.signal.aborted) setIssue(data) })
      .catch(err => { if (!controller.signal.aborted) setError(err) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [issueId, reload])

  function refresh() {
    setBusy(true)
    setChecked(false)
    setIssue(null)
    setError(null)
    setReload(value => value + 1)
  }

  async function run(action) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      setIssue(await action())
      await onChange()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  if (!issue) return <section className="panel issue-panel">
    {busy ? <p role="status">Đang tải phiếu xuất…</p> : <>
      <IssueError error={error}/>
      <button className="btn btn-secondary" onClick={refresh}>Thử lại</button>
    </>}
  </section>

  const completed = issue.status === 'COMPLETED'
  const canHandOver = role === 'CLERK' && issue.status === 'READY'
  const fields = [
    ['Đề xuất gốc', issue.requestCode], ['Đơn vị nhận', issue.department], ['Người nhận', issue.receiver],
    ['Mục đích', issue.purpose], ['Duyệt đề xuất', formatTime(issue.requestReviewedAt)], ['Lập phiếu xuất', formatTime(issue.createdAt)],
    ['Mã người lập', issue.createdById], ['Mã người duyệt', issue.approvedById], ['Duyệt phiếu xuất', formatTime(issue.approvedAt)],
  ]
  if (issue.status === 'REJECTED') fields.push(['Mã người từ chối', issue.rejectedById], ['Lý do từ chối', issue.rejectionReason], ['Thời điểm từ chối', formatTime(issue.rejectedAt)])
  if (completed) fields.push(
    ['Ký nhận', issue.signedReceipt ? 'Đã ký nhận' : 'Chưa ký'], ['Tình trạng hàng', issue.conditionNote], ['Mã người bàn giao', issue.handedOverById],
    ['Rời kho', formatTime(issue.leftAt)], ['Hoàn tất', formatTime(issue.completedAt)], ['Ghi chú', issue.notes],
  )

  return <section className="panel issue-panel">
    <header className="panel-heading">
      <h2>Phiếu xuất {issue.code}</h2>
      <span role="status" className={'badge ' + (issue.status === 'READY' ? 'approved' : issue.status.toLowerCase())}>
        {ISSUE_STATUS_LABELS[issue.status] ?? issue.status}
      </span>
      <div className="page-actions">
        <button className="btn btn-secondary" disabled={busy} onClick={refresh}>Làm mới</button>
        <PrintIssue issue={issue}/>
      </div>
    </header>
    <dl className="doc-meta-grid">
      {fields.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value ?? '—'}</dd></div>)}
    </dl>
    {canHandOver ?
      <HandoverForm issue={issue} errors={lineErrors(error)} busy={busy} onSubmit={body => run(() => completeIssue(issueId, body))}/> :
      <div className="table-scroll"><table className="data-table issue-lines">
        <thead><tr><th>Mã SKU</th><th>Tên quà</th><th>Số duyệt</th><th>Thực xuất</th></tr></thead>
        <tbody>{issue.lines.map(line => <tr key={line.sku}>
          <td>{line.sku}</td><td>{line.name}</td><td>{line.approvedQuantity} {line.unit}</td><td>{line.issuedQuantity}</td>
        </tr>)}</tbody>
      </table></div>}
    {role === 'MANAGER' && issue.status === 'PENDING' && <div className="issue-panel">
      <label className="field">Lý do từ chối
        <textarea maxLength={250} rows="2" value={reason} onChange={e => setReason(e.target.value)}/>
        <small>Từ chối sẽ đóng cả đề xuất gốc và giải phóng toàn bộ số lượng đã giữ chỗ.</small>
      </label>
      <div className="issue-actions">
      <button className="btn btn-danger" disabled={busy || !reason.trim()} onClick={() => run(() => rejectIssue(issueId, reason))}>Từ chối phiếu xuất</button>
      <label className="doc-check"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)}/>
        Đã đối chiếu đề xuất gốc và lượng hàng giữ chỗ.</label>
      <button className="btn btn-primary" disabled={busy || !checked} onClick={() => run(() => approveIssue(issueId))}>
        {busy ? 'Đang xử lý…' : 'Duyệt phiếu xuất'}
      </button>
      </div>
    </div>}
    <IssueError error={error}/>
  </section>
}
