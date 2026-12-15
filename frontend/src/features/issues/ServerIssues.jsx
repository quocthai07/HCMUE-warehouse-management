import { useEffect, useState } from 'react'
import Icon from '../../Icon.jsx'
import { getRequest, listRequests } from '../requests/requestApi.js'
import { formatIssueCode } from '../requests/requestFormat.js'
import { getIssue } from './issueApi.js'
import { ISSUE_STATUS_LABELS, documentId } from './issueFormat.js'
import CreateStockIssueForm from './CreateStockIssueForm.jsx'
import StockIssueDetail from './StockIssueDetail.jsx'
import IssueError from './IssueError.jsx'
import '../../dashboard.css'
import '../../live.css'

const roles = { CLERK: 'Thủ kho', MANAGER: 'Quản lý kho' }
const issueBadge = { PENDING: 'pending', READY: 'approved', COMPLETED: 'completed' }

// Vai trò lấy từ phiên đăng nhập (/api/auth/me). Máy chủ vẫn kiểm tra quyền ở từng API.
// mode: rỗng = bảng phiếu, "new" = lập phiếu trống, "from-<id BM02>" = lập từ đề xuất, số = chi tiết BM03.
export default function ServerIssues({ role, mode, navigate }) {
  const [error, setError] = useState(null)
  const [code, setCode] = useState('')
  const [createdId, setCreatedId] = useState(null)
  const hasRole = Object.hasOwn(roles, role)
  const fromRequest = /^from-([1-9]\d{0,18})$/.exec(mode ?? '')?.[1] ?? null
  const creating = role === 'CLERK' && (mode === 'new' || fromRequest)
  const id = /^[1-9]\d{0,18}$/.test(mode ?? '') ? mode : null

  function lookUp(event) {
    event.preventDefault()
    try {
      const next = documentId(code, 'PX')
      setError(null)
      setCreatedId(null)
      navigate('issues', next)
    } catch (err) {
      setError(err)
    }
  }

  if (!hasRole) return <p className="error-banner" role="alert">Chức năng xuất kho dành cho thủ kho và quản lý kho.</p>

  const created = issue => {
    const newId = documentId(issue.code, 'PX')
    setCode(issue.code)
    setCreatedId(newId)
    navigate('issues', newId)
  }

  return <div className="document-page server-issues">
    {creating ? (fromRequest
      ? <CreateFromRequest key={fromRequest} requestId={fromRequest} onCreated={created} onCancel={() => navigate('issues')} />
      : <CreateStockIssueForm onCancel={() => navigate('issues')} onCreated={created} />)
      : <>
        <section className="panel issue-panel server-lookup">
          <form className="issue-lookup" onSubmit={lookUp}>
            <label className="field">Mã phiếu xuất (BM03)
              <input required placeholder="PX-0001" value={code} onChange={e => setCode(e.target.value)} />
            </label>
            <button className="btn btn-primary">Tra cứu</button>
            {id && <button type="button" className="btn btn-secondary" onClick={() => navigate('issues')}>Về danh sách phiếu</button>}
          </form>
          <IssueError error={error} />
        </section>
        {id && id === createdId && <p role="status" className="muted">Đã tạo phiếu PX-{id.padStart(4, '0')} trên máy chủ.</p>}
        {id ? <StockIssueDetail key={id} issueId={id} role={role} /> : <IssueBoard role={role} navigate={navigate} />}
      </>}
  </div>
}

// Lập BM03 từ một BM02 đã duyệt: điền sẵn mã và các dòng, thủ kho chỉ cần đối chiếu hàng đã soạn.
function CreateFromRequest({ requestId, onCreated, onCancel }) {
  const [request, setRequest] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    getRequest(requestId, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) setRequest(data) })
      .catch(err => { if (!controller.signal.aborted) setError(err) })
    return () => controller.abort()
  }, [requestId])
  if (error) return <section className="panel issue-panel"><IssueError error={error} /><div><button className="btn btn-secondary" onClick={onCancel}>Quay lại</button></div></section>
  if (!request) return <p className="empty-state">Đang tải đề xuất…</p>
  return <CreateStockIssueForm request={request} onCreated={onCreated} onCancel={onCancel} />
}

// Không có API liệt kê BM03, nên bảng dựng từ các BM02 mà vai trò này được xem (đã duyệt hoặc hoàn tất).
function IssueBoard({ role, navigate }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    listRequests(signal)
      .then(async requests => {
        const visible = requests.filter(request => request.status === 'APPROVED' || request.status === 'COMPLETED')
        // Trạng thái BM03 chỉ đọc được qua từng phiếu; BM02 hoàn tất thì BM03 chắc chắn đã hoàn tất.
        const withIssue = await Promise.all(visible.map(async request => {
          if (request.issueId == null) return { request, issue: null }
          if (request.status === 'COMPLETED') return { request, issue: { status: 'COMPLETED' } }
          try {
            return { request, issue: await getIssue(request.issueId, signal) }
          } catch {
            return { request, issue: { status: null } }
          }
        }))
        if (!controller.signal.aborted) { setRows(withIssue); setError(null) }
      })
      .catch(err => { if (!controller.signal.aborted) setError(err) })
    return () => controller.abort()
  }, [reload])

  const waiting = (rows ?? []).filter(row => !row.issue)
  const issued = (rows ?? []).filter(row => row.issue)
  const needsAction = row => (role === 'MANAGER' && row.issue.status === 'PENDING') || (role === 'CLERK' && row.issue.status === 'READY')

  return <>
    <section className="panel recent-panel">
      <div className="panel-heading">
        <h2>Đề xuất đã duyệt chờ lập phiếu</h2>
        <button className="btn" onClick={() => { setRows(null); setReload(value => value + 1) }}><Icon name="history" size={16} />Tải lại</button>
      </div>
      <IssueError error={error} />
      {!rows && !error && <p className="empty-state">Đang tải…</p>}
      {rows && (waiting.length ? <>
        <div className="recent-row recent-header"><span>Mã đề xuất</span><span>Mục đích</span><span>Người nhận</span><span>Số dòng</span><span /></div>
        {waiting.map(({ request }) => <div className="recent-row" key={request.id}>
          <span className="recent-code"><span className="doc-icon request"><Icon name="request" size={18} /></span>{request.code}</span>
          <span>{request.purpose}</span><span>{request.receiver}</span><span>{request.lines.length}</span>
          {role === 'CLERK'
            ? <button className="btn btn-primary live-row-action" onClick={() => navigate('issues', 'from-' + request.id)}>Lập phiếu</button>
            : <button className="btn btn-secondary live-row-action" onClick={() => navigate('requests', String(request.id))}>Xem đề xuất</button>}
          <span />
        </div>)}
      </> : <p className="empty-state">Không có đề xuất nào đang chờ lập phiếu xuất.</p>)}
    </section>

    <section className="panel recent-panel">
      <div className="panel-heading"><h2>Phiếu xuất kho (BM03)</h2></div>
      {rows && (issued.length ? <>
        <div className="recent-row recent-header"><span>Mã phiếu</span><span>Đề xuất gốc · Mục đích</span><span>Người nhận</span><span>Số dòng</span><span>Trạng thái</span></div>
        {issued.map(({ request, issue }) => <button className={'recent-row' + (needsAction({ issue }) ? ' live-attention' : '')} key={request.id} onClick={() => navigate('issues', String(request.issueId))}>
          <span className="recent-code"><span className="doc-icon issue"><Icon name="outbound" size={18} /></span>{formatIssueCode(request.issueId)}</span>
          <span>{request.code} · {request.purpose}</span><span>{request.receiver}</span><span>{request.lines.length}</span>
          {issue.status
            ? <span className={'badge ' + issueBadge[issue.status]}>{ISSUE_STATUS_LABELS[issue.status]}</span>
            : <span className="badge">Chưa đọc được</span>}
          <Icon name="chevron" size={16} />
        </button>)}
      </> : <p className="empty-state">Chưa có phiếu xuất nào.</p>)}
    </section>
  </>
}
