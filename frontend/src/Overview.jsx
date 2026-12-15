import { useEffect, useState } from 'react'
import { readInventory } from './api.js'
import Icon from './Icon.jsx'
import { listRequests } from './features/requests/requestApi.js'
import { REQUEST_STATUS_LABELS } from './features/requests/requestFormat.js'
import './dashboard.css'
import './live.css'

const longDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeZone: 'Asia/Ho_Chi_Minh' })
const shortDate = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' })
const fmt = number => Number(number || 0).toLocaleString('vi-VN')
const STATUSES = ['PENDING', 'APPROVED', 'COMPLETED', 'REJECTED']

// Hình minh họa theo tên mặt hàng, giống khối "Mặt hàng xuất nhiều" của bản thiết kế.
function art(name) {
  const text = name.toLowerCase()
  if (text.includes('ly') || text.includes('cốc')) return 'cup'
  if (text.includes('sổ')) return 'notebook'
  if (text.includes('áo')) return 'shirt'
  if (text.includes('móc')) return 'keyring'
  return 'products'
}

export default function Overview({ user, navigate }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [today] = useState(() => longDate.format(new Date()))
  const staff = user.role !== 'REQUESTER'

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    Promise.all([readInventory(signal), listRequests(signal)])
      .then(([items, requests]) => { if (!controller.signal.aborted) setData({ items, requests }) })
      .catch(err => { if (!controller.signal.aborted) setError(err) })
    return () => controller.abort()
  }, [])

  const items = data?.items ?? []
  const requests = data?.requests ?? []
  const count = status => requests.filter(request => request.status === status).length
  const low = items.filter(item => item.isLowStock)
  const value = number => data ? fmt(number) : '—'

  const metrics = [
    ['Tổng mặt hàng', value(items.length), staff ? `${low.length} mặt hàng tồn thấp` : `${items.filter(item => item.available > 0).length} còn khả dụng`, 'products', 'inventory', staff && low.length ? 'low' : undefined],
    [staff ? 'Đề xuất chờ duyệt' : 'Đề xuất của tôi', value(staff ? count('PENDING') : requests.length), staff ? 'Cần quản lý xét duyệt' : 'Đã gửi', 'inbound', 'requests'],
    ['Đã duyệt · chờ xuất', value(count('APPROVED')), 'Đang giữ chỗ trong kho', 'outbound', 'requests'],
    ['Hoàn tất', value(count('COMPLETED')), 'Đã bàn giao đủ hàng', 'shop', 'requests'],
  ]
  const actions = user.role === 'REQUESTER'
    ? [['Xem tồn kho', 'box', 'inventory'], ['Lập đề xuất', 'plus', 'requests', 'new']]
    : user.role === 'CLERK'
      ? [['Xem tồn kho', 'box', 'inventory'], ['Lập phiếu xuất', 'outbound', 'issues', 'new']]
      : [['Xem tồn kho', 'box', 'inventory'], ['Xét duyệt đề xuất', 'approve', 'requests']]
  const attention = staff
    ? [...low].sort((a, b) => a.onHand - a.minimumStock - (b.onHand - b.minimumStock))
    : [...items].filter(item => item.available > 0).sort((a, b) => b.available - a.available)
  const recent = requests.slice(0, 5)
  const largest = Math.max(1, ...STATUSES.map(count))

  return <div className="dashboard">
    <header className="page-header">
      <div><h1>Tổng quan</h1><p><Icon name="calendar" size={17} /><span>{today}</span></p></div>
      <div className="page-actions">
        {actions.map(([title, icon, page, mode], i) => <button className={'btn ' + (i ? 'btn-primary' : 'btn-secondary')}
          key={title} onClick={() => navigate(page, mode)}><Icon name={icon} size={19} />{title}</button>)}
      </div>
    </header>

    {error && <p className="error-banner" role="alert">{error.message}</p>}

    <section className="metric-grid" aria-label="Chỉ số kho">
      {metrics.map(([name, number, note, illustration, page, mode]) =>
        <button className={'panel metric-card' + (!staff ? ' metric-neutral' : '')} key={name} onClick={() => navigate(page, mode)}>
          <span>{name}</span><strong>{number}</strong><small>{data ? note : 'Đang tải…'}</small>
          <img alt="" width="86" height="86" src={'/warehouse/' + illustration + '.svg'} />
        </button>)}
    </section>

    <div className="insights">
      <section className="panel chart">
        <div className="panel-heading"><h2>{staff ? 'Tình trạng đề xuất cấp quà' : 'Đề xuất của tôi theo trạng thái'}</h2></div>
        <p className="muted live-caption">{user.role === 'MANAGER' ? `Tổng ${value(requests.length)} đề xuất trong kho.`
          : user.role === 'CLERK' ? `${value(requests.length)} đề xuất đã duyệt hoặc hoàn tất.`
            : `${value(requests.length)} đề xuất bạn đã gửi.`}</p>
        <div className="status-bars">
          {STATUSES.filter(status => user.role !== 'CLERK' || ['APPROVED', 'COMPLETED'].includes(status)).map(status => <button key={status} className="status-bar" onClick={() => navigate('requests')}>
            <span className={'badge ' + status.toLowerCase()}>{REQUEST_STATUS_LABELS[status]}</span>
            <span className="status-track"><i className={status.toLowerCase()} style={{ width: (data ? count(status) / largest * 100 : 0) + '%' }} /></span>
            <b>{value(count(status))}</b>
          </button>)}
        </div>
      </section>

      <section className="panel popular">
        <div className="panel-heading"><h2>{staff ? 'Tồn kho cần chú ý' : 'Mặt hàng còn khả dụng'}</h2>
          <button className="icon-button" aria-label="Xem tồn kho" onClick={() => navigate('inventory', staff && low.length ? 'low' : undefined)}><Icon name="chevron" /></button>
        </div>
        <p className="muted">{staff ? 'Tồn thực tế chạm ngưỡng cảnh báo' : 'Số lượng còn có thể đề xuất'}</p>
        {attention.slice(0, 4).map(item => <button className="rank" key={item.sku} onClick={() => navigate('inventory', 'sku-' + item.sku)}>
          <span className="thumbnail"><img width="35" height="35" alt="" src={'/warehouse/' + art(item.name) + '.svg'} /></span>
          <span>{item.name}<small>{item.sku}{staff ? ` · ngưỡng ${fmt(item.minimumStock)}` : ''}</small></span>
          <b className={staff ? 'live-danger' : ''}>{fmt(staff ? item.onHand : item.available)}</b>
        </button>)}
        {data && !attention.length && <p className="empty-state">{staff ? 'Không có mặt hàng nào tồn thấp.' : 'Chưa có mặt hàng khả dụng.'}</p>}
      </section>
    </div>

    <section className="panel recent-panel">
      <div className="panel-heading"><h2>Đề xuất gần đây</h2>
        <button className="btn" onClick={() => navigate('requests')}>Xem tất cả<Icon name="chevron" size={16} /></button>
      </div>
      {recent.length ? <>
        <div className="recent-row recent-header"><span>Mã chứng từ</span><span>Mục đích</span><span>Ngày lập</span><span>Số dòng</span><span>Trạng thái</span></div>
        {recent.map(request => <button className="recent-row" key={request.id} onClick={() => navigate('requests', String(request.id))}>
          <span className="recent-code"><span className="doc-icon request"><Icon name="request" size={18} /></span>{request.code}</span>
          <span>{request.purpose}</span><span>{shortDate.format(new Date(request.createdAt))}</span><span>{request.lines.length}</span>
          <span className={'badge ' + request.status.toLowerCase()}>{REQUEST_STATUS_LABELS[request.status]}</span><Icon name="chevron" size={16} />
        </button>)}
      </> : <p className="empty-state">{data ? 'Chưa có đề xuất nào.' : 'Đang tải…'}</p>}
    </section>
  </div>
}
