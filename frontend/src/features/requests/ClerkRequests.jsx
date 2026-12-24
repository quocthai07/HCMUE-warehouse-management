import { PrintRequest } from '../print/Forms.jsx'
import { useState } from 'react'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import { resubmitRequest } from './requestApi.js'
import { REQUEST_STATUS_LABELS, documentId, formatIssueCode, formatTime } from './requestFormat.js'
import CreateStockRequestForm from './CreateStockRequestForm.jsx'
import RequestError from './RequestError.jsx'

// Thủ kho: danh sách đề nghị bên trái, thông tin đề nghị đang chọn bên phải (frame "Thủ kho · 05").
export default function ClerkRequests({ requests, loading, error, selectedId, onSelect, onCreate, onCreateIssue, onOpenIssue, onResubmitted, onRefresh }) {
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState(null)
  const keyword = query.trim().toLowerCase()
  const shown = requests.filter(request => !keyword || [request.code, request.department, request.purpose, request.receiver,
    REQUEST_STATUS_LABELS[request.status]].join(' ').toLowerCase().includes(keyword))
  const idOf = request => documentId(request.code, 'DX')
  const selected = requests.find(request => idOf(request) === selectedId) ?? (selectedId ? null : shown[0])

  if (selected && editingId === selected.id && selected.status === 'NEEDS_INFO') {
    return (
      <CreateStockRequestForm
        initialRequest={selected}
        submit={body => resubmitRequest(selected.id, body, selected.version)}
        onCancel={() => setEditingId(null)}
        onReloadLatest={() => {
          setEditingId(null)
          onRefresh?.()
        }}
        onCreated={updated => {
          setEditingId(null)
          onResubmitted?.(updated)
        }}
      />
    )
  }

  return <div className="document-page">
    <PageHeader title="Đề nghị cấp quà" note={loading ? 'Đang tải…' : `${requests.length} đề nghị trong danh sách`}>
      {onRefresh && (
        <button type="button" className="btn btn-secondary" disabled={loading} onClick={onRefresh}>
          {error ? 'Thử lại' : 'Làm mới'}
        </button>
      )}
      <button type="button" className="btn btn-primary" onClick={onCreate}><Icon name="plus" size={18} />Lập đề nghị hộ</button>
    </PageHeader>
    <RequestError error={error} />
    <div className="request-split">
      <section className="panel request-picker" aria-label="Danh sách đề nghị">
        <label className="search-pill"><Icon name="search" size={18} /><span className="sr-only">Tìm đề nghị</span>
          <input type="search" placeholder="Tìm mã, mục đích hoặc trạng thái..." value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        {loading && !requests.length && <p className="empty-state">Đang tải danh sách đề nghị…</p>}
        {!loading && !shown.length && <p className="empty-state">{requests.length ? 'Không có đề nghị phù hợp.' : 'Chưa có đề nghị nào cần xử lý.'}</p>}
        <ul>{shown.map(request => <li key={request.id}>
          <button className={'request-card' + (request === selected ? ' selected' : '')} aria-current={request === selected || undefined} onClick={() => onSelect(idOf(request))}>
            <span className={'doc-icon status-' + request.status.toLowerCase()}><Icon name="request" size={18} /></span>
            <span className="request-card-main"><b>{request.code}</b><small>{request.department}</small></span>
            <span className="request-card-side"><span className={'badge ' + request.status.toLowerCase()}>{REQUEST_STATUS_LABELS[request.status]}</span>
              <small>{formatTime(request.neededOn)}</small></span>
          </button>
        </li>)}</ul>
      </section>
      {selected ? <RequestInfo request={selected} disabled={loading || Boolean(error)} onCreateIssue={onCreateIssue} onOpenIssue={onOpenIssue} onEdit={() => setEditingId(selected.id)} />
        : !loading && <section className="panel"><h2>Thông tin đề nghị</h2><p className="empty-state">{selectedId ? 'Không tìm thấy đề nghị này trong phạm vi xem của thủ kho.' : 'Chọn một đề nghị để xem thông tin.'}</p></section>}
    </div>
  </div>
}

function RequestInfo({ request, disabled = false, onCreateIssue, onOpenIssue, onEdit }) {
  const units = request.lines.reduce((sum, line) => sum + line.quantity, 0)
  const issueCode = formatIssueCode(request.issueId)
  const held = request.status === 'APPROVED' ? 'đã giữ chỗ' : request.status === 'COMPLETED' ? 'đã bàn giao' : 'đề nghị'
  return <section className="panel request-info" aria-labelledby="request-info-title">
    <div className="panel-heading"><h2 id="request-info-title">Thông tin đề nghị</h2>
      <span className={'badge ' + request.status.toLowerCase()}>{REQUEST_STATUS_LABELS[request.status]}</span></div>
    {(request.status === 'NEEDS_INFO' || request.status === 'REJECTED') && request.rejectionReason && (
      <div className="request-rejection-note">
        <b>{request.status === 'NEEDS_INFO' ? 'Yêu cầu bổ sung:' : 'Lý do từ chối:'}</b> {request.rejectionReason}
      </div>
    )}
    <div className="form-grid two">
      <label className="field span-2">Mã đề nghị<input readOnly value={request.code} /></label>
      <label className="field span-2">Bộ phận<input readOnly value={request.department} /></label>
      <label className="field">Ngày cần hàng<input readOnly value={formatTime(request.neededOn)} /></label>
      <label className="field">Phiếu xuất<input readOnly value={issueCode ?? 'Chưa lập'} /></label>
      <label className="field span-2">Người nhận hàng<input readOnly value={request.receiver} /></label>
    </div>
    <p className="muted">{request.lines.length} dòng hàng · {units} sản phẩm {held}</p>
    <div className="request-info-actions">
      <PrintRequest doc={request}/>
      {request.status === 'NEEDS_INFO' && <button type="button" className="btn btn-primary" disabled={disabled} onClick={onEdit}>Sửa và gửi lại</button>}
      {request.status === 'APPROVED' && request.issueId == null && <button type="button" className="btn btn-primary" disabled={disabled} onClick={() => onCreateIssue(request)}>
        <Icon name="upload" size={18} />Lập phiếu xuất</button>}
      {issueCode && <button type="button" className="btn btn-secondary" onClick={() => onOpenIssue(request.issueId)}>Xem phiếu {issueCode}</button>}
    </div>
  </section>
}
