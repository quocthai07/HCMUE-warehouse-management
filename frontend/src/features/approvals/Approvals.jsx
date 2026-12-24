import { linkToSource, useRead } from '../shared/useRead.js'
import { useState } from 'react'
import PageHeader from '../../PageHeader.jsx'
import Pager from '../../Pager.jsx'
import { DOCUMENTS } from '../../alerts.js'
import { formatTime } from '../requests/requestFormat.js'
import { listApprovals } from '../reports/reportApi.js'
import { AUDIT_STATUS_LABELS } from '../admin/adminApi.js'
import { DateFields, Heading, LoadState, Status } from '../shared/warehouseViews.jsx'

export default function Approvals({ query, navigate, revision }) {
  const params = new URLSearchParams(query)
  const filters = { type: params.get('type') || '', status: params.get('status') || 'PENDING',
    from: params.get('from') || '', to: params.get('to') || '', page: Number(params.get('page')) || 1, pageSize: 15 }
  const [error, setError] = useState('')
  const queue = useRead(query + ':' + revision, signal => listApprovals(filters, signal))
  const update = values => {
    setError('')
    const next = new URLSearchParams(Object.entries(values).filter(([, v]) => v !== '')).toString()
    if (next === query) queue.reload()
    else navigate('approvals' + (next ? '?' + next : ''))
  }
  function apply(event) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    if (values.from && values.to && values.from > values.to) return setError('Từ ngày phải trước hoặc trùng với ngày kết thúc.')
    update(values)
  }
  const data = queue.data
  return <div className="document-page wh-page">
    <PageHeader title="Hàng chờ xét duyệt" note="Mở chứng từ để kiểm tra chi tiết và quyết định.">
      <button className="btn btn-secondary" onClick={queue.reload}>Làm mới</button>
    </PageHeader>
    <section className="panel"><Heading>Bộ lọc</Heading>
      <form key={query} className="wh-filters" onSubmit={apply}>
        <label className="field">Loại chứng từ<select name="type" defaultValue={filters.type}>
          <option value="">Tất cả</option>
          {Object.entries(DOCUMENTS).map(([key, doc]) => <option key={key} value={key}>{doc.label}</option>)}
        </select></label>
        <label className="field">Trạng thái<select name="status" defaultValue={filters.status}>
          {['PENDING','NEEDS_INFO','REJECTED','APPROVED','READY','COMPLETED','CLOSED'].map(s =>
            <option key={s} value={s}>{s === 'READY' ? 'Sẵn sàng giao' : AUDIT_STATUS_LABELS[s]}</option>)}
        </select></label>
        <DateFields filters={filters}/>
        <div className="wh-buttons"><button className="btn btn-primary">Lọc</button>
          <button type="reset" className="table-link" onClick={() => update({})}>Xóa lọc</button></div>
      </form>
      {error && <p className="error-banner" role="alert">{error}</p>}
    </section>
    <section className="panel"><Heading>Danh sách chứng từ {data ? ' · ' + data.total : ''}</Heading>
      <LoadState query={queue}/>
      {data && (data.items.length ? <div className="table-scroll"><table className="data-table wh-table">
        <thead><tr><th>Chứng từ</th><th>Thời điểm gửi</th><th>Nội dung</th><th>Người lập</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>{data.items.map(row => {
          const doc = DOCUMENTS[row.type]
          return <tr key={row.code}><td><b>{row.code}</b><small>{doc?.label}</small></td><td>{formatTime(row.submittedAt)}</td>
            <td>{row.summary}</td><td>#{row.createdById}</td><td><Status value={row.status}/></td>
            <td>{doc && <button type="button" className="table-link" aria-label={'Mở ' + row.code}
              onClick={() => navigate(doc.page, linkToSource(row.id, 'approvals?' + query))}>
              {row.status === 'PENDING' ? 'Xét duyệt' : 'Chi tiết'}</button>}</td></tr>
        })}</tbody></table></div> : <p className="empty-state">Không có chứng từ phù hợp trên trang này.</p>)}
      {data && <Pager data={data} label="chứng từ" onPage={page => update({ ...filters, page })}/>}
    </section>
  </div>
}
