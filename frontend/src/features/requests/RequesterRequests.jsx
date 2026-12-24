import { PrintRequest } from '../print/Forms.jsx'
import { useEffect, useState } from 'react'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import { getRequest, resubmitRequest } from './requestApi.js'
import { REQUEST_STATUS_LABELS, documentId, formatDate, formatTime, requestProgress } from './requestFormat.js'
import CreateStockRequestForm from './CreateStockRequestForm.jsx'
import RequestError from './RequestError.jsx'
import './requests.css'

const units = request => request.lines.reduce((sum, line) => sum + line.quantity, 0)
const badge = request => <span className={'badge ' + request.status.toLowerCase()}>{REQUEST_STATUS_LABELS[request.status]}</span>

// Người yêu cầu · 05 · Đề nghị của tôi: danh sách thẻ bên trái, thông tin tóm tắt bên phải.
export function MyRequests({ requests, loading, error, onCreate, onOpen }) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(null)
  const keyword = query.trim().toLowerCase()
  const shown = requests.filter(request => !keyword || [request.code, request.purpose, REQUEST_STATUS_LABELS[request.status]]
    .join(' ').toLowerCase().includes(keyword))
  const selected = shown.find(request => request.id === picked) ?? shown[0]

  return <div className="document-page">
    <PageHeader title="Đề nghị của tôi" note={loading ? 'Đang tải…' : `${requests.length} đề nghị trong danh sách`}>
      <button className="btn btn-primary" onClick={onCreate}><Icon name="plus" size={18} />Lập đề nghị</button>
    </PageHeader>
    <RequestError error={error} />
    <div className="request-split">
      <section className="panel request-picker" aria-label="Danh sách đề nghị">
        <label className="search-pill"><Icon name="search" size={18} /><span className="sr-only">Tìm đề nghị</span>
          <input type="search" placeholder="Tìm mã, mục đích hoặc trạng thái..." value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        {loading && !requests.length && <p className="empty-state">Đang tải danh sách đề nghị…</p>}
        {!loading && !shown.length && <p className="empty-state">{requests.length ? 'Không có đề nghị phù hợp.' : 'Bạn chưa gửi đề nghị nào.'}</p>}
        <ul>{shown.map(request => <li key={request.id}>
          <button className={'request-card' + (request === selected ? ' selected' : '')} aria-current={request === selected || undefined} onClick={() => setPicked(request.id)}>
            <span className={'doc-icon status-' + request.status.toLowerCase()}><Icon name="request" size={18} /></span>
            <span className="request-card-main"><b>{request.code}</b><small>{request.purpose}</small></span>
            <span className="request-card-side">{badge(request)}<small>{formatDate(request.createdAt)}</small></span>
          </button>
        </li>)}</ul>
      </section>
      {selected ? <section className="panel request-info" aria-labelledby="request-info-title">
        <div className="panel-heading"><h2 id="request-info-title">Thông tin đề nghị</h2>{badge(selected)}</div>
        <div className="form-grid two">
          <label className="field span-2">Mã đề nghị<input readOnly value={selected.code} /></label>
          <label className="field span-2">Mục đích sử dụng<input readOnly value={selected.purpose} /></label>
          <label className="field">Ngày lập<input readOnly value={formatDate(selected.createdAt)} /></label>
          <label className="field">Ngày cần hàng<input readOnly value={formatTime(selected.neededOn)} /></label>
          <label className="field span-2">Người nhận hàng<input readOnly value={selected.receiver} /></label>
        </div>
        <div className="request-info-actions spread">
          <span className="muted">{selected.lines.length} dòng hàng · {units(selected)} sản phẩm</span>
          <button className="btn btn-primary" onClick={() => onOpen(documentId(selected.code, 'DX'))}>Xem chi tiết</button>
        </div>
      </section> : !loading && <section className="panel"><h2>Thông tin đề nghị</h2><p className="empty-state">Chọn một đề nghị để xem thông tin.</p></section>}
    </div>
  </div>
}

// Người yêu cầu · 06 Chi tiết đề nghị, Chờ bổ sung và 09 Đề nghị bị từ chối.
export function RequesterDetail({ request, onBack, onCreate, onResubmitted, onReloadRequest }) {
  const [editing, setEditing] = useState(false)
  const { approved, steps, lines } = requestProgress(request)
  const rejected = request.status === 'REJECTED'
  const needsInfo = request.status === 'NEEDS_INFO'

  if (editing && needsInfo) {
    return (
      <CreateStockRequestForm
        initialRequest={request}
        submit={body => resubmitRequest(request.id, body, request.version)}
        onCancel={() => setEditing(false)}
        onReloadLatest={() => {
          setEditing(false)
          onReloadRequest?.()
        }}
        onCreated={updated => {
          setEditing(false)
          onResubmitted?.(updated)
        }}
      />
    )
  }

  return <div className="document-page">
    <PageHeader title="Chi tiết đề nghị" note={'BM02 · ' + request.code}>
      <button className="btn btn-secondary" onClick={onBack}><Icon name="back" size={18} />Quay lại</button>
      <PrintRequest doc={request}/>
      {needsInfo && <button className="btn btn-primary" onClick={() => setEditing(true)}>Sửa và gửi lại</button>}
    </PageHeader>
    {needsInfo && request.rejectionReason && (
      <div className="request-rejection-note" role="note">
        <b>Yêu cầu bổ sung từ Quản lý kho:</b> {request.rejectionReason}
      </div>
    )}
    <section className="panel" aria-labelledby="detail-info-title">
      <div className="panel-heading"><h2 id="detail-info-title">Thông tin đề nghị</h2>{badge(request)}</div>
      <div className="form-grid">
        <label className="field">Mã đề nghị<input readOnly value={request.code} /></label>
        <label className="field">Bộ phận<input readOnly value={request.department} /></label>
        <label className="field">Ngày cần hàng<input readOnly value={formatTime(request.neededOn)} /></label>
      </div>
      <p className="detail-facts"><b>Người nhận: {request.receiver}</b><span>Mục đích: {request.purpose}</span></p>
    </section>
    <section className="panel">
      <h2>{approved ? 'Danh sách quà đã duyệt' : 'Danh sách quà yêu cầu'}</h2>
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Mã SKU</th><th>Tên mặt hàng</th><th>ĐVT</th><th>SL yêu cầu</th><th>SL đã duyệt</th><th>Giữ chỗ</th></tr></thead>
        <tbody>{lines.map(line => <tr key={line.sku}>
          <td className="code">{line.sku}</td><td>{line.name}</td><td>{line.unit}</td><td>{line.quantity}</td>
          <td>{line.approvedQuantity ?? '—'}</td><td>{line.reserved}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
    {rejected ? <section className="panel review-result">
      <h2>Kết quả xét duyệt</h2>
      <p className="mg-text-danger"><b>{formatDate(request.reviewedAt)} · Quản lý kho từ chối đề nghị</b></p>
      <p>Lý do: {request.rejectionReason || 'Không ghi lý do.'}</p>
      <p className="muted">Không có hàng được giữ chỗ. Bạn có thể lập đề nghị mới với số lượng phù hợp.</p>
    </section> : <section className="panel">
      <h2>Tiến trình xử lý</h2>
      <ol className="request-timeline">{steps.map(step => <li key={step.label}>
        <span className={'badge ' + step.tone}>{step.label}</span><span>{step.text}</span>
      </li>)}</ol>
    </section>}
    {rejected && <div className="request-info-actions"><button className="btn btn-primary" onClick={onCreate}><Icon name="plus" size={18} />Lập đề nghị mới</button></div>}
  </div>
}

// Người yêu cầu · 08 · Gửi đề nghị thành công (#requests/sent-{id}).
export function RequestSent({ requestId, onList, onOpen }) {
  const [request, setRequest] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    getRequest(requestId, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) setRequest(data) })
      .catch(err => { if (!controller.signal.aborted) setError(err) })
    return () => controller.abort()
  }, [requestId])

  return <div className="document-page">
    <PageHeader title="Gửi đề nghị thành công" note="BM02 · Phiếu đề nghị đã được ghi nhận">
      <button className="btn btn-primary" onClick={onList}>Đề nghị của tôi</button>
    </PageHeader>
    <RequestError error={error} />
    {!request && !error && <p className="empty-state">Đang tải đề nghị vừa gửi…</p>}
    {request && <>
      <section className="panel request-sent" aria-labelledby="sent-title">
        <h2 id="sent-title">Thông tin xác nhận</h2>
        <div>{badge(request)}</div>
        <strong className="request-sent-code">{request.code}</strong>
        <b>{request.lines.length} dòng hàng · {units(request)} sản phẩm · Ngày cần hàng: {formatTime(request.neededOn)}</b>
        <p className="muted">Quản lý kho sẽ xét duyệt sau khi kiểm tra lại tồn khả dụng.</p>
      </section>
      <p className="notice">Đề nghị đã gửi chưa làm thay đổi tồn thực tế hoặc lượng giữ chỗ.</p>
      <div className="request-info-actions"><button className="btn btn-secondary" onClick={onOpen}>Xem đề nghị vừa gửi</button></div>
    </>}
  </div>
}
