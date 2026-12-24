import Icon from '../../Icon.jsx'
import { AUDIT_STATUS_LABELS } from '../admin/adminApi.js'

export function LoadState({ query }) {
  if (query.loading) return <p role="status" className="notice">Đang tải dữ liệu…</p>
  return query.error && <p className="error-banner" role="alert">{query.error.message}{' '}
    <button type="button" className="table-link" onClick={query.reload}>Thử lại</button></p>
}

export function Heading({ children, icon = 'clipboard' }) {
  return <h2 className="wh-title"><Icon name={icon} size={20}/>{children}</h2>
}

export function Status({ value, children }) {
  const tone = { REJECTED: 'rejected', PENDING: 'pending', NEEDS_INFO: 'pending', CLOSED: 'ok', COMPLETED: 'ok' }
  return <span className={'badge ' + (tone[value] || 'approved')}>{children || AUDIT_STATUS_LABELS[value] || value}</span>
}

export function DateFields({ filters }) {
  return <>
    <label className="field">Từ ngày<input type="date" name="from" defaultValue={filters.from} max="9999-12-30"/></label>
    <label className="field">Đến ngày<input type="date" name="to" defaultValue={filters.to} max="9999-12-30"/></label>
  </>
}

export function FieldList({ entries }) {
  return <dl className="wh-list">{entries.map(([key,value]) => <div key={key}><dt>{key}</dt><dd>{value ?? '—'}</dd></div>)}</dl>
}
