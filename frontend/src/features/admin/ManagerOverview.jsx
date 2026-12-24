import { useRead } from '../shared/useRead.js'
import { listApprovals } from '../reports/reportApi.js'
import { useEffect, useState } from 'react'
import { readInventory } from '../../api.js'
import Icon from '../../Icon.jsx'
import Modal from '../../Modal.jsx'
import { listIssues } from '../issues/issueApi.js'
import { ISSUE_STATUS_LABELS } from '../issues/issueFormat.js'
import { RECEIPT_STATUS_LABELS, listReceipts, listSuppliers } from '../receipts/receiptApi.js'
import { documentId } from '../requests/requestFormat.js'
import { dailyMoves, monthChange, vietnamDate } from './managerStats.js'
import '../../dashboard.css'
import './admin.css'

const longDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeZone: 'Asia/Ho_Chi_Minh' })
const monthTitle = new Intl.DateTimeFormat('vi-VN', { month: 'long', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' })
const shortDate = value => value.split('-').reverse().join('/')
const fmt = number => Number(number || 0).toLocaleString('vi-VN')
const total = (lines, key) => lines.reduce((sum, line) => sum + (line[key] ?? 0), 0)
const badge = { NEEDS_INFO: 'needs_info', PENDING: 'pending', APPROVED: 'approved', REJECTED: 'rejected', READY: 'approved', COMPLETED: 'completed' }

function art(name) {
  const text = name.toLowerCase()
  if (text.includes('ly') || text.includes('cốc')) return 'cup'
  if (text.includes('sổ')) return 'notebook'
  if (text.includes('áo')) return 'shirt'
  if (text.includes('móc')) return 'keyring'
  return 'products'
}

// Quản lý kho · 02 · Tổng quan: số liệu, biểu đồ nhập xuất và chứng từ gần đây lấy từ phiếu thật.
export default function ManagerOverview({ navigate, revision }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const pending = useRead(revision, signal => listApprovals({ page: 1, pageSize: 1 }, signal))
  const [now] = useState(() => new Date())

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    Promise.all([readInventory(signal), listReceipts(signal), listIssues(signal), listSuppliers(signal)])
      .then(([items, receipts, issues, suppliers]) => {
        if (controller.signal.aborted) return
        setData({ items, receipts, issues, suppliers })
        setError(null)
      })
      .catch(err => { if (!controller.signal.aborted) setError(err) })
    return () => controller.abort()
  }, [revision])

  const today = vietnamDate(now)
  const items = data?.items ?? []
  const receipts = data?.receipts ?? []
  const issues = data?.issues ?? []
  const change = dates => {
    const { percent, month } = monthChange(dates, today)
    return percent == null ? null : { percent, month }
  }
  const metrics = [
    ['Tổng mặt hàng', items.length, null, `${items.filter(item => item.isActive && item.isLowStock).length} mặt hàng tồn thấp`, 'catalog'],
    ['Phiếu nhập', receipts.length, change(receipts.map(receipt => receipt.createdAt)), 'Chưa có phiếu tháng trước', 'receipts'],
    ['Phiếu xuất', issues.length, change(issues.map(issue => issue.createdAt)), 'Chưa có phiếu tháng trước', 'issues'],
    ['Nhà cung cấp', data?.suppliers.length ?? 0, null, 'Trong danh mục', 'suppliers'],
  ]
  const recent = [
    ...receipts.map(receipt => ({
      key: receipt.code, code: receipt.code, type: 'receipt', page: 'receipts', id: documentId(receipt.code, 'PN'),
      title: 'Nhập từ ' + receipt.supplierName, createdAt: receipt.createdAt,
      quantity: total(receipt.lines, 'acceptedQuantity'), status: receipt.status, label: RECEIPT_STATUS_LABELS[receipt.status],
    })),
    ...issues.map(issue => ({
      key: issue.code, code: issue.code, type: 'issue', page: 'issues', id: String(issue.id),
      title: issue.purpose, createdAt: issue.createdAt,
      quantity: total(issue.lines, issue.status === 'COMPLETED' ? 'issuedQuantity' : 'approvedQuantity'), status: issue.status, label: ISSUE_STATUS_LABELS[issue.status],
    })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5)

  return <div className="dashboard">
    <header className="page-header">
      <div><h1>Tổng quan</h1><p><Icon name="calendar" size={17} /><span>{longDate.format(now)}</span></p></div>
      <div className="page-actions">
        <button className="btn btn-secondary" onClick={() => navigate('approvals')}><Icon name="approve" size={19}/>Hàng chờ xét duyệt{pending.data && ' (' + pending.data.total + ')'}</button>
        <button className="btn btn-secondary" onClick={() => navigate('issues', 'new')}><Icon name="outbound" size={19} />Dự tính xuất</button>
        <button className="btn btn-primary" onClick={() => navigate('receipts', 'new')}><Icon name="plus" size={19} />Dự tính nhập</button>
      </div>
    </header>

    {error && <p className="error-banner" role="alert">{error.message}</p>}

    <section className="metric-grid" aria-label="Chỉ số kho">
      {metrics.map(([name, value, delta, fallback, page], i) =>
        <button className="panel metric-card" key={name} onClick={() => navigate(page)}>
          <span>{name}</span><strong>{data ? fmt(value) : '—'}</strong>
          <small className={delta ? 'metric-delta ' + (delta.percent < 0 ? 'down' : 'up') : ''}>
            {!data ? 'Đang tải…' : delta ? `${delta.percent < 0 ? '▼' : '▲'} ${fmt(Math.abs(Math.round(delta.percent * 10) / 10))}% so với T${delta.month}` : fallback}
          </small>
          <img alt="" width="86" height="86" src={'/warehouse/' + ['products', 'inbound', 'outbound', 'shop'][i] + '.svg'} />
        </button>)}
    </section>

    <Activity receipts={receipts} issues={issues} today={today} now={now} navigate={navigate} />

    <section className="panel recent-panel">
      <div className="panel-heading"><h2>Chứng từ gần đây</h2>
        <button className="btn" onClick={() => navigate('receipts')}>Xem tất cả<Icon name="chevron" size={16} /></button>
      </div>
      {recent.length ? <>
        <div className="recent-row recent-header"><span>Mã chứng từ</span><span>Nội dung</span><span>Ngày lập</span><span>Số lượng</span><span>Trạng thái</span></div>
        {recent.map(doc => <button className="recent-row" key={doc.key} onClick={() => navigate(doc.page, doc.id)}>
          <span className="recent-code"><span className={'doc-icon ' + doc.type}><Icon name={doc.type === 'receipt' ? 'inbox' : 'outbound'} size={18} /></span>{doc.code}</span>
          <span>{doc.title}</span><span>{shortDate(vietnamDate(doc.createdAt))}</span><span>{fmt(doc.quantity)}</span>
          <span className={'badge ' + badge[doc.status]}>{doc.label}</span><Icon name="chevron" size={16} />
        </button>)}
      </> : <p className="empty-state">{data ? 'Chưa có chứng từ.' : 'Đang tải…'}</p>}
    </section>
  </div>
}

function Activity({ receipts, issues, today, now, navigate }) {
  const [days, setDays] = useState(7)
  const [table, setTable] = useState(false)
  const { series } = dailyMoves(receipts, issues, today, days)
  // "Mặt hàng xuất nhiều" tính theo tháng hiện tại như bản thiết kế.
  const { top } = dailyMoves([], issues, today, Number(today.slice(8)))
  return <div className="insights">
    <section className="panel chart">
      <div className="panel-heading"><h2>Hoạt động nhập xuất</h2>
        <label className="period"><Icon name="calendar" size={16} />
          <select aria-label="Khoảng thời gian" value={days} onChange={e => setDays(Number(e.target.value))}>
            {[7, 14, 30].map(n => <option value={n} key={n}>{n} ngày qua</option>)}
          </select><Icon name="dropdown" size={15} />
        </label>
      </div>
      <div className="legend"><span>Nhập kho</span><span>Xuất kho</span>
        <button className="btn" onClick={() => setTable(true)}><Icon name="grid" size={16} />Số lượng</button>
      </div>
      <Plot key={days} series={series} />
      {table && <Modal title="Số lượng nhập xuất" onClose={() => setTable(false)}>
        <table className="data-table">
          <thead><tr><th>Ngày</th><th>Nhập kho</th><th>Xuất kho</th></tr></thead>
          <tbody>{series.map(row => <tr key={row.date}><td>{shortDate(row.date)}</td><td>{fmt(row.receipt)}</td><td>{fmt(row.issue)}</td></tr>)}</tbody>
        </table>
      </Modal>}
    </section>
    <section className="panel popular">
      <div className="panel-heading"><h2>Mặt hàng xuất nhiều</h2>
        <button className="icon-button" aria-label="Xem phiếu xuất" onClick={() => navigate('issues')}><Icon name="chevron" /></button>
      </div>
      <p className="muted">{monthTitle.format(now).replace(/^./, c => c.toUpperCase())}</p>
      {top.map(item => <button className="rank" key={item.sku} onClick={() => navigate('inventory', 'sku-' + item.sku)}>
        <span className="thumbnail"><img width="35" height="35" alt="" src={'/warehouse/' + art(item.name) + '.svg'} /></span>
        <span>{item.name}<small>{item.sku}</small></span><b>{fmt(item.quantity)}</b>
      </button>)}
      {!top.length && <p className="empty-state">Chưa có hàng xuất trong tháng.</p>}
    </section>
  </div>
}

// Biểu đồ đường hai chuỗi nhập/xuất, mỗi điểm có chú thích khi rê chuột hoặc focus.
export function Plot({ series }) {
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
    <div className="axis">{[4, 3, 2, 1, 0].map(n => <span key={n}>{fmt(ceiling * n / 4)}</span>)}</div>
    <div className="graph">
      <svg viewBox="0 0 600 180" preserveAspectRatio="none" aria-hidden="true">
        {[0, 45, 90, 135, 180].map(n => <path key={n} d={'M0 ' + n + 'H600'} stroke="#dce3ef" strokeDasharray="4 4" />)}
        {['receipt', 'issue'].map(key => <g key={key} color={key === 'issue' ? '#10b79b' : 'var(--primary)'}>
          <defs><linearGradient id={key} x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".22" /><stop offset="1" stopColor="currentColor" stopOpacity=".01" /></linearGradient></defs>
          <path d={line(key) + 'V180H0Z'} fill={'url(#' + key + ')'} />
          <path d={line(key)} stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke" fill="none" />
        </g>)}
      </svg>
      {series.map(({ date, issue, receipt }, i) => <div key={date} className={'point' + (steps > 6 ? ' compact' : '')}
        style={{ left: i / steps * 100 + '%', width: 100 / steps + '%' }} tabIndex={0} role="img"
        aria-label={shortDate(date) + ', nhập ' + fmt(receipt) + ', xuất ' + fmt(issue)}>
        <i style={{ bottom: receipt / ceiling * 100 + '%' }} /><i style={{ bottom: issue / ceiling * 100 + '%' }} />
        {(steps === 6 || [0, 1, 2, 3, 4].some(part => Math.round(part * steps / 4) === i)) &&
          <span className="tick">{shortDate(date).slice(0, 5)}</span>}
        <span className={'tip' + (i >= steps / 2 ? ' right' : '')}>{shortDate(date)}<br />Nhập kho · {fmt(receipt)}<br />Xuất kho · {fmt(issue)}</span>
      </div>)}
    </div>
  </div>
}
