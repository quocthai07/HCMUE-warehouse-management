import { useActionFeedback } from '../../useActionFeedback.js'
import { isStale } from '../../api.js'
import { useEffect, useState } from 'react'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import { approveIssue, completeIssue, getIssue, rejectIssue, requestIssueInfo, resubmitIssue } from './issueApi.js'
import { ISSUE_BADGES, ISSUE_STATUS_LABELS, formatTime, lineErrors } from './issueFormat.js'
import CreateStockIssueForm from './CreateStockIssueForm.jsx'
import PrintIssue from './PrintIssue.jsx'
import IssueError from './IssueError.jsx'
import HandoverForm from './HandoverForm.jsx'
import './issues.css'

export default function StockIssueDetail({ issueId, role, onBack }) {
  const notify = useActionFeedback()
  const [issue, setIssue] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(true)
  const [reload, setReload] = useState(0)
  const [checked, setChecked] = useState(false)
  const [deciding, setDeciding] = useState(null)
  const [reason, setReason] = useState('')
  const [editing, setEditing] = useState(false)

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
      const next = await action()
      setIssue(next)
      const message = {
        NEEDS_INFO: 'Đã yêu cầu bổ sung', REJECTED: 'Đã từ chối',
        READY: 'Đã duyệt', COMPLETED: 'Đã bàn giao',
      }[next.status]
      notify(message + ' phiếu xuất ' + next.code + '.')
      setDeciding(null); setReason(''); setEditing(false)
    } catch (err) {
      if (isStale(err)) {
        setDeciding(null); setReason(''); setChecked(false)
        try { setIssue(await getIssue(issueId)) } catch { setIssue(null) }
      }
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const back = onBack && <button className="btn btn-secondary" onClick={onBack}><Icon name="back" size={18} />Quay lại</button>
  if (!issue) return <>
    <PageHeader title="Phiếu xuất kho" note="BM03">{back}</PageHeader>
    <section className="panel issue-panel">
      {busy ? <p role="status">Đang tải phiếu xuất…</p> : <>
        <IssueError error={error}/>
        <div><button className="btn btn-secondary" onClick={refresh}>Thử lại</button></div>
      </>}
    </section>
  </>

  if (role === 'CLERK' && issue.status === 'READY') {
    return <HandoverForm issue={issue} busy={busy} error={error} errors={lineErrors(error)} onBack={onBack}
      onSubmit={body => run(() => completeIssue(issueId, body, issue.version))} />
  }

  if (editing) {
    const request = { id: issue.id, code: issue.requestCode, receiver: issue.receiver, department: issue.department,
      lines: issue.lines.map(line => ({ sku: line.sku, name: line.name, quantity: line.approvedQuantity })) }
    return <CreateStockIssueForm request={request} issue={issue} submit={(_, body) => resubmitIssue(issueId, body, issue.version)}
      onCancel={() => setEditing(false)} onCreated={next => { setIssue(next); setEditing(false); setError(null); notify('Đã gửi lại phiếu xuất ' + next.code + '.') }} />
  }

  const completed = issue.status === 'COMPLETED'
  const fields = [
    ['Đề nghị gốc', issue.requestCode], ['Đơn vị nhận', issue.department], ['Người nhận', issue.receiver],
    ['Mục đích', issue.purpose], ['Duyệt đề nghị', formatTime(issue.requestReviewedAt)], ['Lập phiếu xuất', formatTime(issue.createdAt)],
    ['Mã người lập', issue.createdById], ['Mã người duyệt', issue.approvedById], ['Duyệt phiếu xuất', formatTime(issue.approvedAt)],
    ...(issue.rejectionReason ? [[issue.status === 'REJECTED' ? 'Lý do từ chối' : 'Yêu cầu bổ sung', issue.rejectionReason]] : []),
  ]
  if (completed) fields.push(
    ['Ký nhận', issue.signedReceipt ? 'Đã ký nhận' : 'Chưa ký'], ['Tình trạng hàng', issue.conditionNote], ['Mã người bàn giao', issue.handedOverById],
    ['Rời kho', formatTime(issue.leftAt)], ['Hoàn tất', formatTime(issue.completedAt)], ['Ghi chú', issue.notes],
  )

  return <>
    <PageHeader title={'Phiếu xuất ' + issue.code} note={'BM03 · Đề nghị gốc ' + issue.requestCode}>
      {back}
      <button className="btn btn-secondary" disabled={busy} onClick={refresh}>Làm mới</button>
      {role === 'CLERK' && issue.status === 'NEEDS_INFO' && <button className="btn btn-primary" disabled={busy} onClick={() => setEditing(true)}>
        <Icon name="upload" size={18} />Sửa và gửi lại</button>}
      <PrintIssue issue={issue}/>
    </PageHeader>
    {issue.status === 'REJECTED' && <p className="notice warning" role="status">
      Đề nghị gốc {issue.requestCode} vẫn đang giữ hàng và không lập được phiếu xuất thứ hai. Cần quản lý kho xử lý.</p>}
    <section className="panel issue-panel">
      <div className="panel-heading">
        <h2>Thông tin phiếu xuất</h2>
        <span role="status" className={'badge ' + ISSUE_BADGES[issue.status]}>
          {ISSUE_STATUS_LABELS[issue.status] ?? issue.status}
        </span>
      </div>
      <dl className="doc-meta-grid">
        {fields.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value ?? '—'}</dd></div>)}
      </dl>
    </section>
    <section className="panel issue-panel">
      <h2>Danh sách hàng xuất</h2>
      <div className="table-scroll"><table className="data-table issue-lines">
        <thead><tr><th>Mã SKU</th><th>Tên mặt hàng</th><th>Số duyệt</th><th>Thực xuất</th></tr></thead>
        <tbody>{issue.lines.map(line => <tr key={line.sku}>
          <td className="code">{line.sku}</td><td>{line.name}</td><td>{line.approvedQuantity} {line.unit}</td><td>{line.issuedQuantity ?? '—'}</td>
        </tr>)}</tbody>
      </table></div>
      {role === 'MANAGER' && issue.status === 'PENDING' && <div className="issue-actions">
        <label className="doc-check"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)}/>
          Đã đối chiếu đề nghị gốc và lượng hàng giữ chỗ.</label>
        <button className="btn btn-secondary" disabled={busy} onClick={() => setDeciding(deciding === 'info' ? null : 'info')}>Trả bổ sung</button>
        <button className="btn btn-secondary" disabled={busy} onClick={() => setDeciding(deciding === 'reject' ? null : 'reject')}>Từ chối</button>
        <button className="btn btn-primary" disabled={busy || !checked} onClick={() => run(() => approveIssue(issueId, issue.version))}>
          {busy ? 'Đang duyệt…' : 'Duyệt phiếu xuất'}
        </button>
      </div>}
      {deciding && issue.status === 'PENDING' && <form className="issue-actions" onSubmit={event => {
        event.preventDefault()
        if (!reason.trim()) return
        run(() => (deciding === 'reject' ? rejectIssue : requestIssueInfo)(issueId, reason.trim(), issue.version))
      }}>
        <label className="field">{deciding === 'reject' ? 'Lý do từ chối *' : 'Nội dung cần bổ sung *'}
          <input value={reason} onChange={e => setReason(e.target.value)} maxLength={250} disabled={busy} required />
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy || !reason.trim()}>
          {deciding === 'reject' ? 'Xác nhận từ chối' : 'Trả về thủ kho'}</button>
      </form>}
      <IssueError error={error}/>
    </section>
  </>
}
