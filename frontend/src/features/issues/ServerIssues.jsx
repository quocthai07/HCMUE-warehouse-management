import { useEffect, useState } from 'react'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import { getRequest, listRequests } from '../requests/requestApi.js'
import { ISSUE_BADGES, ISSUE_STATUS_LABELS, documentId } from './issueFormat.js'
import { loadIssueRows } from './issueRows.js'
import CreateStockIssueForm from './CreateStockIssueForm.jsx'
import StockIssueDetail from './StockIssueDetail.jsx'
import IssueError from './IssueError.jsx'
import './issues.css'

const roles = { CLERK: 'Thủ kho', MANAGER: 'Quản lý kho' }
const DAY = 86400000

// Vai trò lấy từ phiên đăng nhập (/api/auth/me). Máy chủ vẫn kiểm tra quyền ở từng API.
// mode: rỗng = danh sách phiếu, "new" = chọn đề nghị để lập phiếu, "from-<id BM02>" = lập từ đề nghị, số = chi tiết BM03.
export default function ServerIssues({ role, mode, navigate }) {
  const [createdId, setCreatedId] = useState(null)
  const hasRole = Object.hasOwn(roles, role)
  const fromRequest = /^from-([1-9]\d{0,18})$/.exec(mode ?? '')?.[1] ?? null
  const creating = role === 'CLERK' && (mode === 'new' || fromRequest)
  const id = /^[1-9]\d{0,18}$/.test(mode ?? '') ? mode : null

  if (!hasRole) return <p className="error-banner" role="alert">Chức năng xuất kho dành cho thủ kho và quản lý kho.</p>

  if (creating) {
    return <CreateFromRequest key={fromRequest ?? 'new'} requestId={fromRequest} onPick={next => navigate('issues', next ? 'from-' + next : 'new')}
      onCancel={() => navigate('issues')}
      onCreated={issue => { const next = documentId(issue.code, 'PX'); setCreatedId(next); navigate('issues', next) }} />
  }
  if (id) {
    return <div className="document-page server-issues">
      {id === createdId && <p role="status" className="notice success">Đã lập phiếu PX-{id.padStart(4, '0')}, đang chờ Quản lý kho duyệt.</p>}
      <StockIssueDetail key={id} issueId={id} role={role} onBack={() => navigate('issues')} />
    </div>
  }
  return <IssueBoard role={role} navigate={navigate} />
}

// Lập BM03 từ một BM02 đã duyệt: chọn đề nghị gốc, các dòng được điền sẵn để thủ kho đối chiếu.
function CreateFromRequest({ requestId, onPick, onCreated, onCancel }) {
  const [choices, setChoices] = useState(null)
  const [request, setRequest] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    Promise.all([listRequests(signal), requestId ? getRequest(requestId, signal) : null])
      .then(([requests, picked]) => {
        if (controller.signal.aborted) return
        setChoices(requests.filter(item => item.status === 'APPROVED' && item.issueId == null))
        setRequest(picked)
      })
      .catch(err => { if (!controller.signal.aborted) setError(err) })
    return () => controller.abort()
  }, [requestId])
  if (error) return <div className="document-page">
    <PageHeader title="Lập phiếu xuất kho" note="BM03 · Từ đề nghị cấp quà đã được duyệt" />
    <section className="panel issue-panel"><IssueError error={error} /><div><button className="btn btn-secondary" onClick={onCancel}>Quay lại</button></div></section>
  </div>
  if (!choices) return <p className="empty-state">Đang tải đề nghị…</p>
  return <CreateStockIssueForm request={request} choices={choices} onPick={onPick} onCreated={onCreated} onCancel={onCancel} />
}

function IssueBoard({ role, navigate }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)
  const [filters, setFilters] = useState({ search: '', status: '', since: 0 })

  useEffect(() => {
    const controller = new AbortController()
    loadIssueRows(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) { setRows(data.filter(row => row.issue)); setError(null) } })
      .catch(err => { if (!controller.signal.aborted) setError(err) })
    return () => controller.abort()
  }, [reload])

  // UC05: từ chối phiếu xuất không nhả hàng, đề nghị gốc vẫn giữ chỗ cho tới khi quản lý xử lý.
  const stuck = (rows ?? []).filter(({ request, issue }) => issue.status === 'REJECTED' && request.status === 'APPROVED')
  const keyword = filters.search.trim().toLowerCase()
  const shown = (rows ?? []).filter(({ request, issue }) =>
    (!keyword || [issue.code, request.code, request.department, request.receiver].join(' ').toLowerCase().includes(keyword))
    && (!filters.status || issue.status === filters.status)
    && (!filters.since || (issue.createdAt && new Date(issue.createdAt) >= filters.since)))
  const action = issue => role === 'CLERK' && issue.status === 'READY' ? 'Xác nhận bàn giao'
    : role === 'CLERK' && issue.status === 'NEEDS_INFO' ? 'Bổ sung'
    : role === 'MANAGER' && issue.status === 'PENDING' ? 'Duyệt phiếu' : 'Chi tiết'

  function applyFilters(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const days = Number(form.get('days'))
    setFilters({ search: form.get('search'), status: form.get('status'), since: days && Date.now() - days * DAY })
    setReload(value => value + 1) // Lọc cũng đọc lại trạng thái phiếu mới nhất.
  }

  return <div className="document-page">
    <PageHeader title="Xuất hàng" note="Danh sách phiếu xuất và trạng thái bàn giao">
      {role === 'MANAGER' && <button type="button" className="btn btn-primary" onClick={() => navigate('issues', 'new')}><Icon name="plus" size={18} />Tạo phiếu xuất</button>}
    </PageHeader>
    {stuck.length > 0 && <p className="notice warning" role="status">
      <strong>Cần xử lý:</strong> {stuck.length} phiếu xuất bị từ chối nhưng đề nghị gốc vẫn đang giữ hàng:{' '}
      {stuck.map(({ request, issue }) => <button key={issue.id} type="button" className="table-link"
        onClick={() => navigate('issues', String(issue.id))}>{issue.code} ({request.code})</button>)}
    </p>}
    <section className="panel">
      <h2>Bộ lọc</h2>
      <form className="filter-bar" onSubmit={applyFilters}>
        <label className="field">Tìm kiếm<input type="search" name="search" placeholder="Mã phiếu xuất, mã đề nghị..." /></label>
        <label className="field">Trạng thái
          <select name="status"><option value="">Tất cả</option>
            {Object.entries(ISSUE_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="field">Ngày lập
          <select name="days"><option value="">Tất cả</option><option value="1">Hôm nay</option><option value="7">7 ngày qua</option><option value="30">30 ngày qua</option></select>
        </label>
        <button className="btn btn-primary">Lọc</button>
      </form>
    </section>

    <section className="panel">
      <h2>Danh sách phiếu xuất</h2>
      <IssueError error={error} />
      {!rows && !error && <p className="empty-state">Đang tải…</p>}
      {rows && (shown.length ? <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Mã phiếu</th><th>Đề nghị gốc</th><th>Đơn vị nhận</th><th>Tổng SL</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>{shown.map(({ request, issue }) => <tr key={request.id}>
          <td className="code">{issue.code ?? 'PX-' + String(request.issueId).padStart(4, '0')}</td>
          <td>{request.code}</td><td>{request.department}</td>
          <td>{request.lines.reduce((sum, line) => sum + line.quantity, 0)}</td>
          <td>{issue.status ? <span className={'badge ' + ISSUE_BADGES[issue.status]}>{ISSUE_STATUS_LABELS[issue.status]}</span> : <span className="badge">Chưa đọc được</span>}</td>
          <td><button className="table-link" onClick={() => navigate('issues', String(request.issueId))}>{issue.status ? action(issue) : 'Chi tiết'}</button></td>
        </tr>)}</tbody>
      </table></div> : <p className="empty-state">{rows.length ? 'Không có phiếu xuất phù hợp bộ lọc.' : 'Chưa có phiếu xuất nào.'}</p>)}
      <p className="table-footnote">Chỉ phiếu xuất đã duyệt mới được xác nhận bàn giao.</p>
    </section>
  </div>
}
