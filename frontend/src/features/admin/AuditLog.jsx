import { PrintItem } from '../print/Forms.jsx'
import { DOCUMENTS } from '../../alerts.js'
import { useEffect, useState } from 'react'
import Modal from '../../Modal.jsx'
import PageHeader from '../../PageHeader.jsx'
import Pager from '../../Pager.jsx'
import { formatTime } from '../requests/requestFormat.js'
import { ACTION_LABELS, AUDIT_STATUS_LABELS, ENTITY_LABELS, auditChanges, entityCode, listAuditEvents } from './adminApi.js'
import '../requests/requests.css'
import './admin.css'

const blank = { entityType: '', entityKey: '', action: '', from: '', to: '' }
const status = value => AUDIT_STATUS_LABELS[value] ?? value ?? '—'
const options = labels => <>
  <option value="">Tất cả</option>
  {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
</>

// Nhật ký quản trị: chỉ đọc, chỉ dành cho quản lý kho.
export default function AuditLog({ navigate, sku }) {
  const [view, setView] = useState({ filters: sku ? { ...blank, entityKey: sku, entityType: 'ITEM' } : blank, page: 1 })
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [opened, setOpened] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    listAuditEvents(view.filters, view.page, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(next => { if (!controller.signal.aborted) { setData(next); setError('') } })
      .catch(err => { if (!controller.signal.aborted) { setData(null); setError(err.message) } })
    return () => controller.abort()
  }, [view])

  function applyFilters(event) {
    event.preventDefault()
    const filters = Object.fromEntries(new FormData(event.currentTarget))
    if (filters.from && filters.to && filters.from > filters.to) { setError('Ngày bắt đầu không được sau ngày kết thúc.'); return }
    setView({ filters, page: 1 })
  }

  return <div className="document-page">
    <PageHeader title="Nhật ký" note="Các thao tác đã ghi nhận trên phiếu, mặt hàng và tài khoản" />
    <section className="panel">
      <h2>Bộ lọc</h2>
      <form className="form-grid" onSubmit={applyFilters} onReset={() => sku ? navigate('audit') : setView({ filters: blank, page: 1 })}>
        <label className="field">Loại<select name="entityType" defaultValue={sku ? 'ITEM' : ''}>{options(ENTITY_LABELS)}</select></label>
        <label className="field">Mã phiếu, SKU hoặc mã số tài khoản<input type="search" name="entityKey" defaultValue={sku} maxLength={64} placeholder="Ví dụ: PX-0001" /></label>
        <label className="field">Thao tác<select name="action">{options(ACTION_LABELS)}</select></label>
        <label className="field">Từ ngày<input type="date" name="from" /></label>
        <label className="field">Đến ngày<input type="date" name="to" /></label>
        <div className="request-info-actions audit-actions">
          <button type="reset" className="btn btn-secondary">Xóa bộ lọc</button>
          <button className="btn btn-primary">Lọc</button>
        </div>
      </form>
    </section>

    <section className="panel">
      <h2>Danh sách thao tác</h2>
      {error && <p className="error-banner" role="alert">{error}</p>}
      {!data && !error && <p className="empty-state">Đang tải nhật ký…</p>}
      {data && data.total === 0 && <p className="empty-state">{Object.values(view.filters).some(Boolean) ? 'Không có thao tác phù hợp bộ lọc.' : 'Chưa có thao tác nào.'}</p>}
      {data && data.items.length > 0 && <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Đối tượng</th><th>Thao tác</th><th>Trạng thái</th><th>Lý do</th><th>Chi tiết</th></tr></thead>
        <tbody>{data.items.map(entry => <tr key={entry.id}>
          <td>{formatTime(entry.occurredAt)}</td>
          <td>{entry.actorName}</td>
          <td>{ENTITY_LABELS[entry.entityType] ?? entry.entityType}<small className="doc-cell-sub">
            {Object.hasOwn(DOCUMENTS, entry.entityType)
              ? <button type="button" className="table-link" onClick={() => navigate(DOCUMENTS[entry.entityType].page, String(entry.entityKey))}>{entityCode(entry.entityType, entry.entityKey)}</button>
              : entry.entityType === 'USER' && /^[1-9]\d*$/.test(entry.entityKey)
                ? <button type="button" className="table-link" onClick={() => navigate('users', String(entry.entityKey))}>Tài khoản #{entry.entityKey}</button>
                : entry.entityType === 'ITEM'
                  ? <button type="button" className="table-link" onClick={() => navigate('inventory', 'sku-' + entry.entityKey)}>{entry.entityKey}</button>
                  : entityCode(entry.entityType, entry.entityKey)}
          </small></td>
          <td>{ACTION_LABELS[entry.action] ?? entry.action}</td>
          <td>{entry.oldStatus && entry.oldStatus !== entry.newStatus ? `${status(entry.oldStatus)} → ${status(entry.newStatus)}` : status(entry.newStatus)}</td>
          <td>{entry.reason ?? '—'}</td>
          <td>{entry.entityType === 'ITEM' && <PrintItem entry={entry}/>}{entry.before || entry.after
            ? <button type="button" className="table-link" aria-label={`Xem trước và sau của ${entityCode(entry.entityType, entry.entityKey)}`} onClick={() => setOpened(entry)}>Trước / sau</button>
            : '—'}</td>
        </tr>)}</tbody>
      </table></div>}
      {data && <Pager data={data} label="thao tác" onPage={page => setView({ ...view, page })} />}
    </section>
    {opened && <AuditDetail entry={opened} onClose={() => setOpened(null)} />}
  </div>
}

function AuditDetail({ entry, onClose }) {
  return <Modal title={`${ACTION_LABELS[entry.action] ?? entry.action} · ${entityCode(entry.entityType, entry.entityKey)}`} onClose={onClose}>
    <p className="muted">{entry.actorName} · {formatTime(entry.occurredAt)}</p>
    <div className="table-scroll"><table className="data-table audit-changes">
      <thead><tr><th scope="col">Trường</th><th scope="col">Trước</th><th scope="col">Sau</th></tr></thead>
      <tbody>{auditChanges(entry.before, entry.after).map(row => <tr key={row.label} className={row.changed ? 'changed' : ''}>
        <th scope="row">{row.label}{row.changed && <span className="sr-only"> (có thay đổi)</span>}</th><td>{row.before}</td><td>{row.after}</td>
      </tr>)}</tbody>
    </table></div>
  </Modal>
}
