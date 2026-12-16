import { useState } from 'react'
import { STATUS_LABELS, isLow, today, visibleDocuments } from './warehouse.js'
import Icon from './Icon.jsx'
import Modal from './Modal.jsx'
import { Plot } from './features/admin/ManagerOverview.jsx'
import './dashboard.css'

const docs = {
  issue: ['issues', 'outbound'], receipt: ['receipts', 'inbox'],
  request: ['requests', 'request'], count: ['stocktake', 'clipboard'],
}
const longDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeZone: 'Asia/Ho_Chi_Minh' })
const shortDate = value => value.split('-').reverse().join('/')
const fmt = number => number.toLocaleString('vi-VN')
const art = { 'HCM-SO-01': 'notebook', 'HCM-LY-01': 'cup', 'HCM-AO-01': 'shirt', 'HCM-MK-01': 'keyring' }

export default function Dashboard({ state, actor, navigate, openSearch }) {
  const requester = actor.role === 'requester'
  const documents = visibleDocuments(state, actor).filter(doc => !requester || doc.type === 'request')
    .sort((a, b) => b.date.localeCompare(a.date))
  const items = state.items.filter(item => item.active)
  const count = type => documents.filter(doc => doc.type === type).length
  const status = key => documents.filter(doc => doc.status === key).length
  const pending = status('pending')
  const low = items.filter(isLow).length
  const metrics = [
    ['Tổng mặt hàng', items.length, requester ? 'Đang sử dụng' : low + ' mặt hàng tồn thấp', 'products', 'inventory'],
    ...(requester ? [
      ['Đề xuất', count('request'), 'Đã gửi', 'inbound', 'requests'],
      ['Chờ duyệt', pending, 'Đang xử lý', 'outbound', 'requests', 'pending'],
      ['Hoàn tất', status('completed'), 'Đã bàn giao', 'shop', 'requests', 'completed'],
    ] : [
      ['Phiếu nhập', count('receipt'), 'Đã lập', 'inbound', 'receipts'],
      ['Phiếu xuất', count('issue'), 'Đã lập', 'outbound', 'issues'],
      ['Chờ duyệt', pending, 'Chứng từ', 'shop', actor.role === 'manager' ? 'approvals' : 'pending'],
    ]),
  ]
  const actions = actor.role === 'keeper' ? [
    ['Tạo phiếu xuất', 'outbound', 'issues', 'new'], ['Tạo phiếu nhập', 'plus', 'receipts', 'new'],
  ] : requester ? [
    ['Xem danh mục', 'box', 'inventory'], ['Tạo đề xuất', 'plus', 'requests', 'new'],
  ] : [
    ['Xem phiếu xuất', 'outbound', 'issues'], ['Xét duyệt', 'approve', 'approvals'],
  ]

  return <div className="dashboard">
    <header className="page-header">
      <div><h1>Tổng quan</h1><p><Icon name="calendar" size={17}/><span>{longDate.format(Date.parse(today()))}</span></p></div>
      <div className="page-actions">
        {actions.map(([title, icon, page, mode], i) => <button className={'btn ' + (i ? 'btn-primary' : 'btn-secondary')}
          key={page} onClick={() => navigate(page, mode)}><Icon name={icon} size={19}/>{title}</button>)}
      </div>
    </header>
    <section className="metric-grid" aria-label="Chỉ số kho">
      {metrics.map(([name, value, note, illustration, page, mode]) =>
        <button className="panel metric-card" key={name} onClick={() => page === 'pending' ? openSearch('pending') : navigate(page, mode)}>
          <span>{name}</span><strong>{fmt(value)}</strong><small>{note}</small>
          <img alt="" width="86" height="86" src={'/warehouse/' + illustration + '.svg'}/>
        </button>)}
    </section>
    {!requester && <Activity state={state} navigate={navigate}/>}
    <section className="panel recent-panel">
      <div className="panel-heading"><h2>{requester ? 'Đề xuất gần đây' : 'Chứng từ gần đây'}</h2>
        <button className="btn" onClick={() => openSearch('documents')}>Xem tất cả<Icon name="chevron" size={16}/></button>
      </div>
      {documents.length ? <>
        <div className="recent-row recent-header"><span>Mã chứng từ</span><span>Nội dung</span><span>Ngày lập</span><span>Số dòng</span><span>Trạng thái</span></div>
        {documents.slice(0, 5).map(doc => <button className="recent-row" key={doc.id}
          onClick={() => navigate(docs[doc.type][0], 'detail-' + doc.id)}>
          <span className="recent-code"><span className={'doc-icon ' + doc.type}><Icon name={docs[doc.type][1]} size={18}/></span>{doc.id}</span>
          <span>{doc.title}</span><span>{shortDate(doc.date)}</span><span>{doc.lines.length}</span>
          <span className={'badge ' + doc.status}>{STATUS_LABELS[doc.status]}</span><Icon name="chevron" size={16}/>
        </button>)}
      </> : <p className="empty-state">Chưa có chứng từ.</p>}
    </section>
  </div>
}

function Activity({ state, navigate }) {
  const [days, setDays] = useState(7)
  const [table, setTable] = useState(false)
  const currentDate = Date.parse(today())
  const series = Array.from({ length: days }, (_, i) => {
    const date = new Date(currentDate - (days - 1 - i) * 86400000).toISOString().slice(0, 10)
    return { date, receipt: 0, issue: 0 }
  })
  const byDate = new Map(series.map(row => [row.date, row]))
  const totals = new Map()
  for (const move of state.movements) {
    const day = byDate.get(move.date)
    if (!day || !['receipt', 'issue'].includes(move.type)) continue
    day[move.type] += move.qty
    if (move.type === 'issue') totals.set(move.sku, (totals.get(move.sku) || 0) + move.qty)
  }
  const top = [...totals].sort((a,b) => b[1] - a[1]).slice(0,4)
  return <div className="insights">
    <section className="panel chart">
      <div className="panel-heading"><h2>Hoạt động nhập xuất</h2>
        <label className="period"><Icon name="calendar" size={16}/>
          <select aria-label="Khoảng thời gian" value={days} onChange={e => setDays(Number(e.target.value))}>
            {[7,14,30].map(n => <option value={n} key={n}>{n} ngày qua</option>)}
          </select><Icon name="dropdown" size={15}/>
        </label>
      </div>
      <div className="legend"><span>Nhập kho</span><span>Xuất kho</span>
        <button className="btn" onClick={() => setTable(true)}><Icon name="grid" size={16}/>Số lượng</button>
      </div>
      <Plot key={days} series={series}/>
      {table && <Modal title="Số lượng nhập xuất" onClose={() => setTable(false)}>
        <table className="data-table">
          <thead><tr><th>Ngày</th><th>Nhập kho</th><th>Xuất kho</th></tr></thead>
          <tbody>{series.map(row => <tr key={row.date}><td>{shortDate(row.date)}</td><td>{fmt(row.receipt)}</td><td>{fmt(row.issue)}</td></tr>)}</tbody>
        </table>
      </Modal>}
    </section>
    <section className="panel popular">
      <div className="panel-heading"><h2>Mặt hàng xuất nhiều</h2>
        <button className="icon-button" aria-label="Xem phiếu xuất" onClick={() => navigate('issues')}><Icon name="chevron"/></button>
      </div>
      <p className="muted">{shortDate(series[0].date)} – {shortDate(series.at(-1).date)}</p>
      {top.map(([sku, quantity]) => <button className="rank" key={sku} onClick={() => navigate('inventory', 'sku-' + sku)}>
        <span className="thumbnail"><img width="35" height="35" alt="" src={'/warehouse/' + (art[sku] || 'products') + '.svg'}/></span>
        <span>{state.items.find(item => item.sku === sku)?.name}<small>{sku}</small></span><b>{fmt(quantity)}</b>
      </button>)}
      {!top.length && <p className="empty-state">Chưa có hàng xuất trong kỳ.</p>}
    </section>
  </div>
}

