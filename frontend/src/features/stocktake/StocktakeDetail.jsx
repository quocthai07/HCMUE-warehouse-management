import { useRead } from '../shared/useRead.js'
import { useState } from 'react'
import { readInventory, isStale } from '../../api.js'
import PageHeader from '../../PageHeader.jsx'
import { useActionFeedback } from '../../useActionFeedback.js'
import { listAuditEvents, ACTION_LABELS } from '../admin/adminApi.js'
import { formatTime } from '../requests/requestFormat.js'
import { FieldList, Heading, LoadState, Status } from '../shared/warehouseViews.jsx'
import { PrintStocktake } from '../print/Forms.jsx'
import { evaluateLines, locationStatus } from './countSheet.js'
import {
  approveStocktake, getStocktake, recountStocktake, rejectStocktake, requestStocktakeInfo,
  submitStocktake, STOCKTAKE_STATUS_LABELS as labels,
} from './stocktakeApi.js'

export default function StocktakeDetail({ id, user, back, revision }) {
  const query = useRead(id, signal => getStocktake(id, signal), revision)
  const [message, setMessage] = useState('')
  const doc = query.data
  function reload(text = '') {
    setMessage(text)
    query.reload()
  }
  if (!doc) return <div className="document-page">
    <PageHeader title="Biên bản kiểm kê"><button className="btn btn-secondary" onClick={back}>Quay lại</button></PageHeader>
    <LoadState query={query}/>
  </div>
  return <Round key={doc.version} doc={doc} back={back} user={user} reload={reload}
    message={query.error ? 'Đang hiển thị bản đã tải. ' + query.error.message : message}/>
}

const choices = { approve: 'Duyệt điều chỉnh', reject: 'Từ chối', info: 'Trả bổ sung', recount: 'Mở vòng đếm lại' }
const operations = { reject: rejectStocktake, info: requestStocktakeInfo, recount: recountStocktake }
const signed = n => n == null ? '—' : n > 0 ? '+' + n : n

function Round({ doc, user, back, reload, message }) {
  const owner = user.role === 'CLERK' && doc.createdById === user.id
  const editing = owner && doc.status === 'COUNTING'
  const manager = user.role === 'MANAGER'
  const reviewing = manager && doc.status === 'PENDING' && doc.createdById !== user.id
  const key = ['bm05',user.id,doc.id,doc.version].join(':')
  const [draft, setDraft] = useState(() => {
    try { return editing && JSON.parse(sessionStorage.getItem(key)) || {} } catch { return {} }
  })
  const [op, setOp] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)
  const notify = useActionFeedback()
  const inventory = useRead(editing || reviewing ? doc.id : null, readInventory)
  const reserved = new Map(inventory.data?.map(i => [i.sku, i.reserved]))
  const lines = editing ? evaluateLines(doc.lines, draft.rows || {}, reserved) : doc.lines
  const diff = lines.filter(l => l.difference).length
  const adjustments = lines.filter(l => l.proposedQuantity != null && l.proposedQuantity !== l.bookQuantity).length
  const invalid = lines.find(l => l.problem)
  const missingScope = reviewing && lines.find(l => l.difference && l.allLocationsCounted !== true)
  const ready = !invalid && !missingScope && !!inventory.data && !busy
  const note = editing ? draft.note || '' : doc.proposedAction
  const stale = error?.code === 'STOCKTAKE_STALE'
  const mayRecount = owner && (doc.status === 'NEEDS_INFO' || editing && (stale || lines.some(l => l.bookQuantity < reserved.get(l.sku))))
  function update(sku, field, value) {
    const record = { ...draft.rows?.[sku], [field]: value }
    if (field === 'count') record.proposed = value
    if (field === 'count' || field === 'proposed') record.allLocationsCounted = false
    setDraft({ ...draft, rows: { ...draft.rows, [sku]: record } })
    setSaved(false)
  }
  function save() {
    try {
      sessionStorage.setItem(key, JSON.stringify(draft))
      setSaved(true)
      notify('Đã lưu số đếm trong thẻ này.', { refresh: false })
    } catch { setError(new Error('Không lưu được bản nháp trên trình duyệt.')) }
  }
  async function submit(event) {
    event.preventDefault()
    if (busy || stale && !op) return
    const reason = String(new FormData(event.currentTarget).get('reason') || '').trim()
    if (operations[op] && !reason) return setError(new Error('Vui lòng ghi lý do.'))
    if (!op && (!editing || !ready)) return
    if (op === 'approve' && (!reviewing || !ready)) return
    setBusy(true)
    setError(null)
    try {
      let next
      if (!op) next = await submitStocktake(doc.id, {
        proposedAction: note.trim() || null,
        lines: lines.map(({ sku, countedQuantity, proposedQuantity, reason, allLocationsCounted }) =>
          ({ sku, countedQuantity, proposedQuantity, reason, allLocationsCounted })),
      }, doc.version)
      else if (op === 'approve') next = await approveStocktake(doc.id, doc.version)
      else next = await operations[op](doc.id, reason, doc.version)
      try { sessionStorage.removeItem(key) } catch { /* Bản nháp cũ không được dùng cho phiên bản mới. */ }
      notify(next.code + ' · ' + labels[next.status] + ' · Vòng ' + next.roundNumber)
      reload()
    } catch (err) {
      setBusy(false)
      if (err.status === 412 || (isStale(err) && op !== 'recount')) {
        reload('Biên bản đã thay đổi. Đã tải lại dữ liệu mới nhất, hãy đối chiếu trước khi tiếp tục.')
      } else {
        setError(err)
        if (err.status === 409) { setOp(''); inventory.reload() }
      }
    }
  }
  const change = action => { setOp(action); if (!stale) setError(null) }
  return <form className="document-page wh-page stocktake-page" onSubmit={submit}>
    <PageHeader title={editing ? 'Lập biên bản kiểm kê' : 'Kiểm kê ' + doc.code}
      note={'BM05 · ' + (editing ? 'Đối chiếu số kho và số thực đếm' : labels[doc.status]) + ' · Vòng ' + doc.roundNumber}>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={back}>Quay lại</button>
      {editing && <button type="button" className="btn btn-secondary" onClick={save} disabled={busy}>Lưu nháp</button>}
      {!editing && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => reload()}>Làm mới</button>}
      <PrintStocktake doc={{ ...doc, lines, proposedAction: note }}/>
      {!op && editing && !stale && <button type="submit" className="btn btn-primary" disabled={!ready}>
        {diff ? 'Gửi đề nghị điều chỉnh' : 'Gửi kết quả kiểm kê'}</button>}
    </PageHeader>
    {message && <p className="notice warning" role="status">{message}</p>}
    <section className="panel"><div className="panel-heading"><h2>Thông tin đợt kiểm kê</h2><Status value={doc.status}>{labels[doc.status]}</Status></div>
      <FieldList entries={[['Mã biên bản',doc.code], ['Phạm vi',doc.area], ['Mốc kiểm kê',formatTime(doc.countedAt)], ['Người lập','#' + doc.createdById],
        ['Thành phần',doc.participants], ...(doc.reviewedAt ? [['Người xử lý','#' + doc.reviewedById],['Thời điểm xử lý',formatTime(doc.reviewedAt)]] : []),
        ...(doc.appliedAt ? [['Đã cập nhật tồn','#' + doc.appliedById + ' · ' + formatTime(doc.appliedAt)]] : [])]}/>
      {doc.status === 'COUNTING' && !editing && <p className="notice">Thủ kho lập biên bản đang kiểm đếm.</p>}
      {doc.rejectionReason && <p className="notice warning">Ý kiến quản lý · {doc.rejectionReason}</p>}
    </section>
    <section className="panel"><h2>Kết quả kiểm kê</h2>
      {editing && <p className="table-footnote">Cộng số lượng ở mọi vị trí của từng SKU trong kho. Nếu còn kệ chưa đếm, hãy lưu nháp.</p>}
      <LoadState query={inventory}/>
      <div className="table-scroll"><table className="data-table wh-table wh-count">
        <thead><tr><th>Mã SKU</th><th>Tên mặt hàng</th><th>Tồn sổ</th><th>Thực đếm</th><th>Chênh lệch</th><th>Tồn đề xuất</th>
          {(editing || reviewing) && <th>Giữ chỗ</th>}<th>Lý do chênh lệch</th></tr></thead>
        <tbody>{lines.map(l => {
          const field = (name, label) => <input aria-label={label + ' ' + l.sku} inputMode="numeric" autoComplete="off"
            disabled={busy} value={draft.rows?.[l.sku]?.[name] ?? ''} placeholder="—" maxLength={10}
            onChange={e => update(l.sku,name,e.target.value)}/>
          return <tr key={l.sku} className={l.difference ? 'wh-diff' : ''}>
            <td data-label="Mã SKU"><b>{l.sku}</b></td>
            <td data-label="Tên mặt hàng"><span>{l.name} · {l.unit}</span></td>
            <td data-label="Tồn sổ">{l.bookQuantity}</td>
            <td data-label="Thực đếm">{editing ? field('count','Thực đếm') : l.countedQuantity ?? '—'}</td>
            <td data-label="Chênh lệch"><b>{signed(l.difference)}</b></td>
            <td data-label="Tồn đề xuất">{editing && !!l.difference ? field('proposed','Tồn đề xuất') : l.proposedQuantity ?? '—'}</td>
            {(editing || reviewing) && <td data-label="Giữ chỗ">{reserved.get(l.sku) ?? '—'}</td>}
            <td data-label="Lý do">{editing && !!l.difference ? <div className="wh-count-reason">
              <input disabled={busy} className="wh-reason" aria-label={'Lý do ' + l.sku} value={draft.rows?.[l.sku]?.reason || ''} maxLength={250}
                placeholder="Giải trình *" onChange={e => update(l.sku,'reason',e.target.value)}/>
              <label className="wh-scope">
                <input type="checkbox" disabled={busy} checked={l.allLocationsCounted}
                  aria-label={'Đã đếm đủ mọi vị trí ' + l.sku}
                  onChange={e => update(l.sku,'allLocationsCounted',e.target.checked)}/>
                Đã đếm đủ mọi vị trí
              </label>
            </div> : <>{l.reason || '—'}{!!l.difference && <small>{locationStatus(l)}</small>}</>}</td>
          </tr>
        })}</tbody>
      </table></div>
      {editing ? <label className="field field-below">Đề xuất xử lý
        <textarea rows={2} maxLength={250} disabled={busy} value={note} onChange={e => { setDraft({ ...draft, note: e.target.value }); setSaved(false) }}/>
      </label> : note && <p>Đề xuất xử lý · {note}</p>}
      {editing && <p className="table-footnote">{saved ? 'Đã lưu nháp. ' : ''}Bản nháp chỉ lưu trong thẻ này. Nhập 0 nếu không còn hàng.</p>}
    </section>
    {invalid && <p className="notice warning" role="status">{invalid.sku} · {invalid.problem}</p>}
    {missingScope && <p className="notice warning" role="alert">{missingScope.sku} · Chưa có xác nhận đếm đủ mọi vị trí. Hãy trả bổ sung để thủ kho đếm lại.</p>}
    {!invalid && !missingScope && (editing || reviewing) && <p className={'notice' + (diff ? ' warning' : '')}>{diff ?
      diff + ' dòng chênh lệch. Chỉ cập nhật mức tồn đề xuất sau khi quản lý duyệt.' :
      'Mọi dòng đều khớp sổ. Gửi kết quả để đóng biên bản.'}</p>}
    {error && <div className="error-banner" role="alert">{error.message}
      {error.items?.map(i => <div key={i.sku}>{i.sku} · {i.currentOnHand != null ? 'Tồn mới ' + i.currentOnHand : 'Giữ chỗ ' + i.reserved}</div>)}</div>}
    <div className="wh-buttons wh-end">
      {!op && mayRecount && <button className="btn btn-primary" type="button" onClick={() => change('recount')}>Đếm lại</button>}
      {!op && reviewing && ['info','reject','approve'].map(action =>
        <button key={action} className={'btn ' + (action === 'approve' ? 'btn-primary' : 'btn-secondary')} type="button"
          disabled={busy || (action === 'approve' && (stale || !ready))} onClick={() => change(action)}>{choices[action]}</button>)}
    </div>
    {op && <section className="panel"><h2>{choices[op]}</h2>
      {op === 'approve' ? <p>Có {diff} dòng lệch. Xác nhận cập nhật {adjustments} mặt hàng theo mức tồn đề xuất?</p> :
        <label className="field">Lý do *<textarea autoFocus required rows={2} name="reason" maxLength={250}/></label>}
      <div className="wh-buttons wh-end"><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => change('')}>Hủy</button>
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Đang xử lý…' : 'Xác nhận ' + choices[op].toLowerCase()}</button></div>
    </section>}
    {manager && <RoundHistory id={doc.id}/>}
  </form>
}

function RoundHistory({ id }) {
  const history = useRead(id, async signal => {
    const filter = { entityType: 'STOCKTAKE', entityKey: String(id) }
    const first = await listAuditEvents(filter, 1, signal)
    const events = [...first.items]
    for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page++) {
      events.push(...(await listAuditEvents(filter, page, signal)).items)
    }
    return events
  })
  return <section className="panel"><Heading icon="history">Lịch sử các vòng đếm</Heading><LoadState query={history}/>
    {history.data?.map(event => {
      const snapshot = event.action === 'RECOUNT' ? event.before : event.after
      return <details className="wh-history" key={event.id}><summary>
        {snapshot?.roundNumber && 'Vòng ' + snapshot.roundNumber + ' · '}{ACTION_LABELS[event.action] || event.action} · {event.actorName} · {formatTime(event.occurredAt)}
      </summary>
        <p>{event.reason || 'Không có ghi chú'}</p>
        {snapshot?.lines?.map(l => <p key={l.sku}><b>{l.sku}</b> · Sổ {l.bookQuantity} · Đếm {l.countedQuantity ?? '—'} · Đề xuất {l.proposedQuantity ?? '—'} {l.reason}{!!l.difference && ' · ' + locationStatus(l)}</p>)}
      </details>
    })}
  </section>
}
