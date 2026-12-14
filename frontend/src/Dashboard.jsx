import { useState } from 'react'
import { STATUS_LABELS, isLow, today, visibleDocuments } from './warehouse.js'
import Icon from './Icon.jsx'
import Modal from './Modal.jsx'
import './dashboard.css'

const docs = {
  issue: ['issues', 'outbound'], receipt: ['receipts', 'inbox'],
  request: ['requests', 'request'], count: ['stocktake', 'clipboard'],
}
const longDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeZone: 'Asia/Ho_Chi_Minh' })
const shortDate = value => value.split('-').reverse().join('/')
const fmt = number => number.toLocaleString('vi-VN')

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
  ] : !state.items.length && !documents.length ? [
    ['Tạo tài khoản', 'users', 'users', 'new'], ['Thêm mặt hàng', 'plus', 'inventory', 'new'],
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
        <span className="thumbnail"><img width="35" height="35" alt="" src="/warehouse/products.svg"/></span>
        <span>{state.items.find(item => item.sku === sku)?.name}<small>{sku}</small></span><b>{fmt(quantity)}</b>
      </button>)}
      {!top.length && <p className="empty-state">Chưa có hàng xuất trong kỳ.</p>}
    </section>
  </div>
}

function Plot({ series }) {
  const steps = series.length - 1
  const max = Math.max(4, ...series.flatMap(row => [row.receipt, row.issue]))
  const scale = 10 ** Math.max(0, Math.floor(Math.log10(max / 4)))
  const ceiling = 4 * scale * Math.ceil(max / (4 * scale))
  const x = i => 600 * i / steps
  const y = value => 180 * (1 - value / ceiling)
  function line(key) {
    return series.map((row, i) => i === 0 ? 'M0 ' + y(row[key]) :
      'C' + x(i - .6) + ' ' + y(series[i - 1][key]) + ' ' + x(i - .4) + ' ' + y(row[key]) + ' ' + x(i) + ' ' + y(row[key])).join(' ')
  }
  return <div className="plot">
    <div className="axis">{[4,3,2,1,0].map(n => <span key={n}>{fmt(ceiling * n / 4)}</span>)}</div>
    <div className="graph">
      <svg viewBox="0 0 600 180" preserveAspectRatio="none" aria-hidden="true">
        {[0,45,90,135,180].map(n => <path key={n} d={'M0 ' + n + 'H600'} stroke="#dce3ef" strokeDasharray="4 4"/>)}
        {['receipt','issue'].map(key => <g key={key} color={key === 'issue' ? '#10b79b' : 'var(--primary)'}>
          <defs><linearGradient id={key} x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".22"/><stop offset="1" stopColor="currentColor" stopOpacity=".01"/></linearGradient></defs>
          <path d={line(key) + 'V180H0Z'} fill={'url(#' + key + ')'}/>
          <path d={line(key)} stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke" fill="none"/>
        </g>)}
      </svg>
      {series.map(({ date, issue, receipt }, i) => <div key={date} className={'point' + (steps > 6 ? ' compact' : '')}
        style={{left: i / steps * 100 + '%', width: 100 / steps + '%'}} tabIndex={0} role="img"
        aria-label={shortDate(date) + ', nhập ' + fmt(receipt) + ', xuất ' + fmt(issue)}>
        <i style={{ bottom: receipt / ceiling * 100 + '%' }}/><i style={{ bottom: issue / ceiling * 100 + '%' }}/>
        {(steps === 6 || [0,1,2,3,4].some(part => Math.round(part * steps / 4) === i)) &&
          <span className="tick">{shortDate(date).slice(0,5)}</span>}
        <span className={'tip' + (i >= steps / 2 ? ' right' : '')}>{shortDate(date)}<br/>Nhập kho · {fmt(receipt)}<br/>Xuất kho · {fmt(issue)}</span>
      </div>)}
    </div>
  </div>
}
