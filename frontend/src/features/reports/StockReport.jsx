import { getUser } from '../admin/adminApi.js'
import { linkToSource, useRead } from '../shared/useRead.js'
import { useEffect, useRef, useState } from 'react'
import PageHeader from '../../PageHeader.jsx'
import Icon from '../../Icon.jsx'
import { DOCUMENTS } from '../../alerts.js'
import { useActionFeedback } from '../../useActionFeedback.js'
import { DateFields, Heading, LoadState } from '../shared/warehouseViews.jsx'
import { formatTime, vietnamToday } from '../requests/requestFormat.js'
import { exportStockReport, getStockReport, getStockReportMovements } from './reportApi.js'
import { PrintReport } from '../print/Forms.jsx'
import { balanced, safeName, signed, number, reportRoute } from './reportFormat.js'

const metrics = [['opening','Tồn đầu'],['received','Nhập'],['issued','Xuất'],['adjustment','Điều chỉnh'],['closing','Tồn cuối']]
const kinds = { OPENING: 'Mở sổ', ISSUE: 'Xuất hàng', RECEIPT: 'Nhập hàng', ADJUSTMENT: 'Điều chỉnh tồn' }

export default function StockReport({ user, query, navigate }) {
  const params = new URLSearchParams(query)
  const today = vietnamToday()
  const filters = { from: params.get('from') || today, to: params.get('to') || today,
    warehouse: 'HCMUE', sku: params.get('sku') || '' }
  const key = reportRoute(filters)
  const [error, setError] = useState('')
  const report = useRead(key, signal => getStockReport(filters, signal))
  function apply(event) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    if (!fields.from || !fields.to || fields.from > fields.to) return setError('Chọn đủ hai ngày, ngày bắt đầu không sau ngày kết thúc.')
    setError('')
    const next = reportRoute({ ...filters, ...fields, sku: fields.sku.trim().toUpperCase() })
    if (next === key) report.reload()
    navigate(next)
  }
  return <div className="document-page wh-page">
    <PageHeader title="Báo cáo nhập – xuất – tồn" note="BM06 · Biến động theo ngày ghi sổ tại Việt Nam">
      <button className="btn btn-secondary" onClick={report.reload}>Làm mới dữ liệu</button>
    </PageHeader>
    <section className="panel">
      <Heading>Bộ lọc</Heading>
      <form key={key} className="wh-filters" onSubmit={apply}>
        <DateFields filters={filters}/>
        <label className="field">Kho<select name="warehouse"><option value="HCMUE">HCMUE</option></select></label>
        <label className="field">Mã SKU<input type="search" name="sku" maxLength={32} placeholder="Tất cả mặt hàng" defaultValue={filters.sku}/></label>
        <div className="wh-buttons"><button className="btn btn-primary">Xem báo cáo</button>
          <button className="table-link" type="reset" onClick={() => { setError(''); navigate('reports') }}>Hôm nay</button>
        </div>
      </form>
      {error && <p className="error-banner" role="alert">{error}</p>}
    </section>
    <LoadState query={report}/>
    {report.data && <Results key={key} report={report.data} user={user} navigate={navigate}
      selected={params.get('line')} reload={report.reload}/>}
  </div>
}

function Results({ report, user, navigate, selected, reload }) {
  const { lines, filters, totals, dataVersion } = report
  const [remarks, setRemarks] = useState('')
  const profile = useRead(user.id, signal => getUser(user.id, signal))
  const [issued, setIssued] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const notify = useActionFeedback()
  const active = useRef(null)
  useEffect(() => () => active.current?.abort(), [])
  const valid = balanced(report)
  const blocked = !valid || !lines.length || busy || error?.status === 409
  const current = issued?.remarks === remarks.trim() ? issued : null
  async function download(format) {
    if (blocked) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError(null)
    try {
      const file = await exportStockReport({ ...filters, dataVersion, format, remarks: remarks.trim() },
        AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      if (controller.signal.aborted) return
      if (file.dataVersion !== dataVersion || !file.blob.size) throw new Error('Tệp rỗng hoặc sai phiên bản, vui lòng tải lại báo cáo.')
      const link = document.createElement('a')
      const url = URL.createObjectURL(file.blob)
      try {
        link.href = url
        link.download = safeName(file.fileName, format)
        document.body.appendChild(link)
        link.click()
      } finally {
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 30000)
      }
      setIssued({ number: file.reportNumber, date: new Date().toISOString(), remarks: remarks.trim() })
      notify('Đã phát hành ' + file.reportNumber + ' · ' + format.toUpperCase(), { refresh: false })
    } catch (err) {
      if (!controller.signal.aborted) setError(err)
    } finally { setBusy(false) }
  }
  async function verify() {
    try {
      const latest = await getStockReport(filters)
      if (latest.dataVersion !== dataVersion) throw Object.assign(new Error('Số liệu đã thay đổi. Hãy tải lại trước khi in.'), { status: 409 })
      return true
    } catch (err) { setError(err); return false }
  }
  function drill(sku) {
    navigate(reportRoute({ ...filters, ...(sku && { line: sku }) }))
  }
  return <>
    <section className="panel">
      <Heading icon="report">Kho {filters.warehouse} · {formatTime(filters.from)} – {formatTime(filters.to)} · {filters.sku || 'Tất cả mặt hàng'}</Heading>
      <div className="wh-metrics">{metrics.map(([k,label]) => <div key={k}>{label}
        <strong>{k === 'adjustment' ? signed(totals[k]) : number(totals[k])}</strong></div>)}</div>
      <p className="table-footnote">Tồn cuối = Tồn đầu + Nhập − Xuất + Điều chỉnh. Phiếu đang giữ chỗ chưa tính là xuất.</p>
    </section>
    <section className="panel"><Heading icon="box">Chi tiết theo mặt hàng · {lines.length}</Heading>
      {lines.length ? <div className="table-scroll"><table className="data-table wh-table wh-numbers">
        <thead><tr><th>Mã SKU / Tên hàng</th><th>ĐVT</th>{metrics.map(([k,label]) => <th key={k}>{label}</th>)}<th>Truy nguồn</th></tr></thead>
        <tbody>{lines.map(l => <tr key={l.sku} className={selected === l.sku ? 'wh-selected' : ''}>
          <td><b>{l.sku}</b><small>{l.name}</small></td><td>{l.unit}</td>
          {metrics.map(([k]) => <td key={k}>{k === 'adjustment' ? signed(l[k]) : number(l[k])}</td>)}
          <td><button className="table-link" aria-label={'Biến động ' + l.sku} onClick={() => drill(l.sku)}>Biến động</button></td>
        </tr>)}</tbody></table></div> : <p className="empty-state">Không tìm thấy mặt hàng trong phạm vi này.</p>}
      {!valid && <p role="alert" className="error-banner">Số dư chưa khớp với các dòng chi tiết. Hãy đối soát lại trước khi phát hành.</p>}
    </section>
    {selected && lines.some(l => l.sku === selected) &&
      <Movements key={selected} report={report} sku={selected} close={() => drill('')} navigate={navigate} reload={reload}/>}
    <section className="panel"><Heading icon="download">Phát hành báo cáo</Heading>
      <label className="field">Nhận xét<textarea maxLength={500} rows={3} value={remarks} disabled={busy}
        placeholder="Ghi chú về số liệu trong kỳ" onChange={e => setRemarks(e.target.value)}/></label>
      <p className="table-footnote">{current?.number ? 'Số báo cáo ' + current.number + ' · ' + formatTime(current.date)
        : 'Xuất CSV hoặc Excel để nhận số báo cáo chính thức. Trước khi xuất, bản in được đánh dấu là bản nháp.'}</p>
      {error && <p role="alert" className="error-banner">{error.message} {error.status === 409 &&
        <button className="table-link" onClick={reload}>Tải lại báo cáo</button>}</p>}
      <div className="wh-buttons wh-end">
        <PrintReport report={report} issued={current} author={profile.data?.fullName || user.username} remarks={remarks} verify={verify} disabled={blocked}/>
        <button className="btn btn-secondary" disabled={blocked} onClick={() => download('csv')}>Xuất CSV</button>
        <button className="btn btn-primary" disabled={blocked} onClick={() => download('xlsx')}><Icon name="download" size={18}/>Xuất Excel</button>
      </div>
    </section>
  </>
}

function Movements({ report, sku, navigate, close, reload }) {
  const { filters, dataVersion } = report
  const ref = useRef(null)
  useEffect(() => { ref.current?.scrollIntoView({ block: 'nearest' }) }, [])
  const moves = useRead(sku, signal => getStockReportMovements({ ...filters, movementSku: sku, dataVersion }, signal))
  return <section ref={ref} className="panel"><div className="panel-heading"><Heading icon="history">Biến động · {sku}</Heading>
    <button className="table-link" onClick={close}>Đóng chi tiết</button></div>
    {moves.error?.status === 409 ? <p className="error-banner" role="alert">{moves.error.message}{' '}
      <button className="table-link" onClick={reload}>Tải lại báo cáo</button></p> : <LoadState query={moves}/>}
    {moves.data && (moves.data.length ? <div className="table-scroll"><table className="data-table wh-table">
      <thead><tr><th>Thời điểm</th><th>Nghiệp vụ</th><th>Thay đổi</th><th>Chứng từ nguồn</th></tr></thead>
      <tbody>{moves.data.map(m => {
        const doc = DOCUMENTS[m.sourceType]
        return <tr key={m.id}><td>{formatTime(m.postedAt)}</td><td>{kinds[m.kind] || m.kind}</td><td>{signed(m.quantityDelta)}</td>
          <td>{doc ? <button type="button" className="table-link" onClick={() =>
            navigate(doc.page, linkToSource(m.sourceId, reportRoute({ ...filters, line: sku })))}>{m.sourceCode}</button>
            : m.sourceType === 'OPENING' ? 'Số dư mở sổ' : m.sourceCode}</td></tr>
      })}</tbody></table></div> : <p className="empty-state">Không có biến động trong kỳ.</p>)}
  </section>
}
