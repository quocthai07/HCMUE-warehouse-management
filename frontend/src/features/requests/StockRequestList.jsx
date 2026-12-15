import { useState } from 'react'
import {
  REQUEST_STATUS_LABELS,
  documentId,
  formatIssueCode,
  formatTime,
} from './requestFormat.js'
import RequestError from './RequestError.jsx'
import './requests.css'

const STATUS_OPTIONS = [
  ['ALL', 'Tất cả trạng thái'],
  ['PENDING', REQUEST_STATUS_LABELS.PENDING],
  ['APPROVED', REQUEST_STATUS_LABELS.APPROVED],
  ['REJECTED', REQUEST_STATUS_LABELS.REJECTED],
  ['COMPLETED', REQUEST_STATUS_LABELS.COMPLETED],
]

export default function StockRequestList({
  requests = [],
  loading = false,
  error = null,
  role,
  onSelect,
  onCreate,
  onRefresh,
  onOpenIssue,
}) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('ALL')

  const keyword = query.trim().toLowerCase()
  const filtered = requests.filter(req => {
    if (status !== 'ALL' && req.status !== status) return false
    if (!keyword) return true
    const text = [
      req.code,
      req.department,
      req.receiver,
      req.purpose,
      ...(req.lines ?? []).map(line => `${line.sku} ${line.name}`),
    ]
      .join(' ')
      .toLowerCase()
    return text.includes(keyword)
  })

  const canOpenIssue = role === 'CLERK' || role === 'MANAGER'

  return (
    <section className="panel request-panel">
      <div className="panel-heading">
        <div>
          <h2>Danh sách đề xuất cấp quà (BM02)</h2>
          <p className="muted">Hiển thị {filtered.length}/{requests.length} đề xuất trong phạm vi quyền.</p>
        </div>
        <div className="page-actions">
          {onRefresh && (
            <button type="button" className="btn btn-secondary" disabled={loading} onClick={onRefresh}>
              {loading ? 'Đang tải…' : 'Làm mới'}
            </button>
          )}
          {role === 'REQUESTER' && onCreate && (
            <button type="button" className="btn btn-primary" onClick={onCreate}>
              + Lập đề xuất (BM02)
            </button>
          )}
        </div>
      </div>

      <div className="request-filters">
        <label className="field">
          Tìm kiếm
          <input
            type="search"
            placeholder="Tìm theo mã DX, đơn vị, người nhận, SKU…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </label>
        <label className="field">
          Trạng thái
          <select value={status} onChange={e => setStatus(e.target.value)}>
            {STATUS_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <RequestError error={error} />

      {loading && requests.length === 0 ? (
        <p role="status" className="empty-state">Đang tải danh sách đề xuất…</p>
      ) : filtered.length === 0 ? (
        <p className="empty-state">
          {requests.length === 0
            ? 'Chưa có đề xuất cấp quà nào trong phạm vi xem.'
            : 'Không tìm thấy đề xuất phù hợp với bộ lọc.'}
        </p>
      ) : (
        <div className="table-scroll">
          <table className="data-table request-list-table">
            <thead>
              <tr>
                <th>Mã đề xuất</th>
                <th>Đơn vị · Người nhận</th>
                <th>Ngày cần</th>
                <th className="doc-number">Số lượng</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(req => {
                const totalUnits = (req.lines ?? []).reduce((sum, line) => sum + line.quantity, 0)
                const issueCode = formatIssueCode(req.issueId)
                const reqId = documentId(req.code, 'DX')
                return (
                  <tr key={reqId}>
                    <td>
                      <button
                        type="button"
                        className="doc-link"
                        onClick={() => onSelect?.(reqId)}
                      >
                        {req.code}
                      </button>
                      <small className="doc-cell-sub">{formatTime(req.createdAt)}</small>
                    </td>
                    <td>
                      <b>{req.department}</b>
                      <small className="doc-cell-sub">
                        {req.receiver} · {req.purpose}
                      </small>
                    </td>
                    <td>{formatTime(req.neededOn)}</td>
                    <td className="doc-number">
                      {totalUnits}
                      <small className="doc-cell-sub">{req.lines?.length ?? 0} dòng hàng</small>
                    </td>
                    <td>
                      <span className={'badge ' + req.status.toLowerCase()}>
                        {REQUEST_STATUS_LABELS[req.status] ?? req.status}
                      </span>
                    </td>
                    <td>
                      <div className="page-actions">
                        <button
                          type="button"
                          className="btn btn-secondary doc-small-btn"
                          onClick={() => onSelect?.(reqId)}
                        >
                          Chi tiết
                        </button>
                        {canOpenIssue && issueCode && (
                          onOpenIssue ? (
                            <button
                              type="button"
                              className="btn btn-secondary doc-small-btn"
                              onClick={() => onOpenIssue(req.issueId)}
                            >
                              {issueCode}
                            </button>
                          ) : (
                            <a
                              className="btn btn-secondary doc-small-btn"
                              href={'#issues/' + req.issueId}
                            >
                              {issueCode}
                            </a>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
