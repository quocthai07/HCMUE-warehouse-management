import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import PageHeader from './PageHeader.jsx'
import { listRequests } from './features/requests/requestApi.js'
import { REQUEST_STATUS_LABELS, documentId, formatDate, formatTime } from './features/requests/requestFormat.js'
import './dashboard.css'
import './live.css'
import './features/requests/requests.css'

const longDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeZone: 'Asia/Ho_Chi_Minh' })
const two = number => String(number).padStart(2, '0')

// Người yêu cầu · 01 · Tổng quan: số đề nghị theo trạng thái, đề nghị gần đây và lối tắt tra cứu tồn.
export default function Overview({ navigate, revision }) {
  const [requests, setRequests] = useState(null)
  const [error, setError] = useState(null)
  const [today] = useState(() => longDate.format(new Date()))

  useEffect(() => {
    const controller = new AbortController()
    listRequests(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) { setRequests(data); setError(null) } })
      .catch(err => { if (!controller.signal.aborted) setError(err) })
    return () => controller.abort()
  }, [revision])

  const count = status => (requests ?? []).filter(request => request.status === status).length
  const metrics = [
    ['Tất cả đề nghị', requests?.length ?? 0, 'Yêu cầu của bạn', ''],
    ['Chờ duyệt', count('PENDING'), 'Đang chờ Quản lý kho', 'warn'],
    ['Đã duyệt', count('APPROVED'), 'Đã giữ chỗ', ''],
    ['Hoàn tất', count('COMPLETED'), 'Đã bàn giao', 'ok'],
  ]
  const open = request => navigate('requests', documentId(request.code, 'DX'))

  return <div className="document-page">
    <PageHeader title="Tổng quan" note={today}>
      <button className="btn btn-primary" onClick={() => navigate('requests', 'new')}><Icon name="plus" size={18} />Lập đề nghị</button>
    </PageHeader>
    {error && <p className="error-banner" role="alert">{error.message}</p>}

    <section className="clerk-metrics" aria-label="Đề nghị theo trạng thái">
      {metrics.map(([label, value, note, tone]) => <button key={label} className={'panel clerk-metric ' + tone} onClick={() => navigate('requests')}>
        <span>{label}</span><strong>{requests ? two(value) : '—'}</strong><small>{note}</small>
      </button>)}
    </section>

    <section className="panel">
      <h2>Đề nghị gần đây</h2>
      {!requests && !error && <p className="empty-state">Đang tải…</p>}
      {requests && (requests.length ? <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Mã đề nghị</th><th>Mục đích</th><th>Ngày lập</th><th>Ngày cần</th><th>Tổng SL</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>{requests.slice(0, 5).map(request => <tr key={request.id}>
          <td className="code">{request.code}</td><td>{request.purpose}</td>
          <td>{formatDate(request.createdAt)}</td><td>{formatTime(request.neededOn)}</td>
          <td>{request.lines.reduce((sum, line) => sum + line.quantity, 0)}</td>
          <td><span className={'badge ' + request.status.toLowerCase()}>{REQUEST_STATUS_LABELS[request.status]}</span></td>
          <td><button className="table-link" onClick={() => open(request)}>Chi tiết</button></td>
        </tr>)}</tbody>
      </table></div> : <p className="empty-state">Bạn chưa gửi đề nghị nào.</p>)}
      <div className="request-info-actions"><button className="btn btn-secondary" onClick={() => navigate('requests')}>Xem tất cả đề nghị</button></div>
    </section>

    <section className="panel">
      <h2>Tra cứu quà lưu niệm</h2>
      <div className="request-info-actions spread">
        <span className="muted">Kiểm tra tồn khả dụng trước khi lập đề nghị cấp quà.</span>
        <button className="btn btn-secondary" onClick={() => navigate('inventory')}>Tra cứu tồn kho</button>
      </div>
    </section>
  </div>
}
