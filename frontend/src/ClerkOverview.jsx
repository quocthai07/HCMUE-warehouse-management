import { useEffect, useState } from 'react'
import { readInventory } from './api.js'
import Icon from './Icon.jsx'
import PageHeader from './PageHeader.jsx'
import { loadIssueRows } from './features/issues/issueRows.js'
import { listReceipts } from './features/receipts/receiptApi.js'
import { documentId, formatTime } from './features/requests/requestFormat.js'
import './dashboard.css'

const longDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeZone: 'Asia/Ho_Chi_Minh' })
const shortDate = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' })
const two = number => String(number).padStart(2, '0')

// Tổng quan của thủ kho theo frame "Thủ kho · 01 · Tổng quan": việc cần làm và cảnh báo tồn.
export default function ClerkOverview({ navigate, revision }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [today] = useState(() => longDate.format(new Date()))

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    Promise.all([loadIssueRows(signal), listReceipts(signal), readInventory(signal)])
      .then(([issues, receipts, items]) => { if (!controller.signal.aborted) { setData({ issues, receipts, items }); setError(null) } })
      .catch(err => { if (!controller.signal.aborted) setError(err) })
    return () => controller.abort()
  }, [revision])

  const waiting = (data?.issues ?? []).filter(row => !row.issue && row.request.issueId == null && row.request.status === 'APPROVED')
  const ready = (data?.issues ?? []).filter(row => row.issue?.status === 'READY')
  const pendingReceipts = (data?.receipts ?? []).filter(receipt => receipt.status === 'PENDING')
  const low = (data?.items ?? []).filter(item => item.isActive !== false && item.isLowStock)

  const metrics = [
    ['Đề nghị đã duyệt', waiting.length, 'Cần lập phiếu xuất', '', () => navigate('requests')],
    ['Chờ bàn giao', ready.length, 'Phiếu xuất đã duyệt', 'warn', () => navigate('issues')],
    ['Phiếu nhập chờ duyệt', pendingReceipts.length, 'Chưa ghi tăng tồn', 'warn', () => navigate('receipts')],
    ['Mặt hàng tồn thấp', low.length, 'Cần theo dõi', 'danger', () => navigate('inventory', 'low')],
  ]
  const tasks = [
    ...(data?.issues ?? []).filter(row => row.issue?.status === 'NEEDS_INFO').map(({ request, issue }) => ({
      code: issue.code, work: 'Bổ sung phiếu xuất', party: request.department, date: formatTime(request.neededOn),
      badge: 'needs_info', status: 'Chờ bổ sung', action: 'Bổ sung', go: () => navigate('issues', String(issue.id)),
    })),
    ...(data?.receipts ?? []).filter(r => r.status === 'NEEDS_INFO').map(receipt => ({
      code: receipt.code, work: 'Bổ sung phiếu nhập', party: receipt.supplierName, date: shortDate.format(new Date(receipt.createdAt)),
      badge: 'needs_info', status: 'Chờ bổ sung', action: 'Bổ sung', go: () => navigate('receipts', String(receipt.id)),
    })),
    ...waiting.map(({ request }) => ({ code: request.code, work: 'Lập phiếu xuất', party: request.department, date: formatTime(request.neededOn),
      badge: 'approved', status: 'Đã duyệt', action: 'Lập phiếu', go: () => navigate('issues', 'from-' + request.id) })),
    ...ready.map(({ request, issue }) => ({ code: issue.code, work: 'Bàn giao', party: request.department, date: formatTime(request.neededOn),
      badge: 'approved', status: 'Đã duyệt', action: 'Bàn giao', go: () => navigate('issues', String(issue.id)) })),
    ...pendingReceipts.map(receipt => ({ code: receipt.code, work: 'Kiểm nhận', party: receipt.supplierName, date: shortDate.format(new Date(receipt.createdAt)),
      badge: 'pending', status: 'Chờ duyệt', action: 'Chi tiết', go: () => navigate('receipts', documentId(receipt.code, 'PN')) })),
  ]

  return <div className="dashboard">
    <PageHeader title="Tổng quan" note={today.charAt(0).toUpperCase() + today.slice(1)}>
      <button className="btn btn-primary" onClick={() => navigate('receipts', 'new')}><Icon name="plus" size={18} />Lập phiếu nhập</button>
      <button className="btn btn-secondary" onClick={() => navigate('requests', 'new')}>Lập đề nghị hộ</button>
    </PageHeader>

    {error && <p className="error-banner" role="alert">{error.message}</p>}

    <section className="clerk-metrics" aria-label="Chỉ số kho">
      {metrics.map(([name, count, note, tone, go]) => <button className={'panel clerk-metric ' + tone} key={name} onClick={go}>
        <span>{name}</span><strong>{data ? two(count) : '—'}</strong><small>{data ? note : 'Đang tải…'}</small>
      </button>)}
    </section>

    <section className="panel">
      <h2>Công việc cần xử lý</h2>
      {!data && !error && <p className="empty-state">Đang tải…</p>}
      {data && (tasks.length ? <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Mã chứng từ</th><th>Nghiệp vụ</th><th>Bộ phận / Nhà cung cấp</th><th>Ngày cần</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>{tasks.map(task => <tr key={task.code}>
          <td className="code">{task.code}</td><td>{task.work}</td><td>{task.party}</td><td>{task.date}</td>
          <td><span className={'badge ' + task.badge}>{task.status}</span></td>
          <td><button className="table-link" onClick={task.go}>{task.action}</button></td>
        </tr>)}</tbody>
      </table></div> : <p className="empty-state">Không có công việc nào đang chờ xử lý.</p>)}
    </section>

    <section className="panel">
      <h2>Cảnh báo tồn kho</h2>
      {data && (low.length ? <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Mã SKU</th><th>Mặt hàng</th><th>Tồn thực tế</th><th>Ngưỡng tối thiểu</th><th>Khả dụng</th><th>Trạng thái</th></tr></thead>
        <tbody>{low.map(item => <tr key={item.sku}>
          <td className="code">{item.sku}</td><td>{item.name}</td><td>{item.onHand}</td><td>{item.minimumStock}</td><td>{item.available}</td>
          <td><span className="badge low">Tồn thấp</span></td>
        </tr>)}</tbody>
      </table></div> : <p className="empty-state">Không có mặt hàng nào tồn thấp.</p>)}
    </section>
  </div>
}
