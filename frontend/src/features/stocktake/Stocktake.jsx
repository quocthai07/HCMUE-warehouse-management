import { useRead } from '../shared/useRead.js'
import { useState } from 'react'
import { newRequestKey, readInventory } from '../../api.js'
import { useActionFeedback } from '../../useActionFeedback.js'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import Pager from '../../Pager.jsx'
import { formatTime } from '../requests/requestFormat.js'
import { Heading, LoadState, Status } from '../shared/warehouseViews.jsx'
import { readDrafts } from './countSheet.js'
import { createStocktake, listStocktakes, STOCKTAKE_STATUS_LABELS as labels } from './stocktakeApi.js'
import StocktakeDetail from './StocktakeDetail.jsx'

export default function Stocktake({ mode, navigate, user, query, revision }) {
  const back = () => navigate('stocktake' + (query ? '?' + query : ''))
  const open = id => navigate('stocktake', id + (query ? '?' + query : ''))
  if (mode === 'new' && user.role === 'CLERK') return <OpenRound user={user} back={back} open={open}/>
  if (mode) return <StocktakeDetail revision={revision} id={mode} user={user} back={back}/>
  return <CountList user={user} query={query} open={open} navigate={navigate} revision={revision}/>
}

function CountList({ user, query, open, navigate, revision }) {
  const list = useRead(revision, signal => listStocktakes('', signal))
  const params = new URLSearchParams(query)
  const search = params.get('search') || ''
  const status = params.get('status') || ''
  const area = params.get('area') || ''
  const rows = (list.data || []).filter(d => (!status || d.status === status) && (!area || d.area === area)
    && d.code.toLowerCase().includes(search.trim().toLowerCase()))
  const page = Math.min(Math.ceil(rows.length / 15) || 1, Math.max(1, parseInt(params.get('page')) || 1))
  const items = rows.slice((page - 1) * 15, page * 15)
  function apply(event) {
    event.preventDefault()
    const next = new URLSearchParams(new FormData(event.currentTarget)).toString()
    if (next === query) list.reload()
    else navigate('stocktake?' + next)
  }
  return <div className="document-page wh-page stocktake-page">
    <PageHeader title="Kiểm kê" note="Lịch sử kiểm kê và theo dõi đề nghị điều chỉnh tồn">
      {user.role === 'CLERK' && <button className="btn btn-primary" onClick={() => open('new')}><Icon name="plus" size={18}/>Lập biên bản</button>}
    </PageHeader>
    <section className="panel"><Heading>Bộ lọc</Heading>
      <form key={query + !!list.data} className="wh-filters" onSubmit={apply}>
        <label className="field">Tìm kiếm<input name="search" type="search" defaultValue={search} placeholder="Mã biên bản kiểm kê…"/></label>
        <label className="field">Phạm vi<select name="area" defaultValue={area}><option value="">Tất cả</option>
          {[...new Set(list.data?.map(d => d.area))].map(a => <option key={a}>{a}</option>)}</select></label>
        <label className="field">Trạng thái<select name="status" defaultValue={status}><option value="">Tất cả</option>
          {Object.entries(labels).map(([value,text]) => <option key={value} value={value}>{text}</option>)}</select></label>
        <div className="wh-buttons"><button className="btn btn-primary">Lọc</button>
          <button className="table-link" type="reset" onClick={() => navigate('stocktake')}>Xóa lọc</button></div>
      </form>
    </section>
    <section className="panel"><Heading>Danh sách biên bản</Heading>
      <LoadState query={list}/>
      {list.data && (rows.length ? <div className="table-scroll"><table className="data-table wh-table wh-records">
        <thead><tr><th>Mã biên bản</th><th>Mốc kiểm kê</th><th>Phạm vi</th><th>Dòng lệch</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>{items.map(d => <tr key={d.code}>
          <td data-label="Mã biên bản"><b>{d.code}</b><small>Vòng {d.roundNumber}</small></td><td data-label="Mốc kiểm kê">{formatTime(d.countedAt)}</td><td data-label="Phạm vi">{d.area}</td>
          <td data-label="Dòng lệch">{d.status === 'COUNTING' ? '—' : d.lines.filter(l => l.difference).length}</td>
          <td data-label="Trạng thái"><Status value={d.status}>{labels[d.status]}</Status></td>
          <td><button className="table-link" onClick={() => open(d.id)}>Chi tiết</button></td>
        </tr>)}</tbody>
      </table></div> : <p className="empty-state">Không có biên bản phù hợp.</p>)}
      <Pager label="biên bản" data={{ page, items, total: rows.length, pageSize: 15 }}
        onPage={n => { params.set('page', n); navigate('stocktake?' + params) }}/>
      <p className="table-footnote">Khi tất cả mặt hàng khớp sổ, hệ thống đóng biên bản ngay sau khi gửi.</p>
    </section>
  </div>
}

function OpenRound({ user, back, open }) {
  const inventory = useRead('new', readInventory)
  const items = inventory.data?.filter(i => i.isActive) || []
  const [scope, setScope] = useState('all')
  const [selected, setSelected] = useState([])
  const [search, setSearch] = useState('')
  const [clientRequestId] = useState(newRequestKey)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [legacy] = useState(() => {
    try { return readDrafts('warehouse-count-drafts:' + user.id) } catch { return [] }
  })
  const notify = useActionFeedback()
  async function create(event) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const doc = await createStocktake({ area: form.get('area').trim(), participants: form.get('participants').trim(),
        skus: scope === 'all' ? null : selected, clientRequestId })
      notify('Đã mở biên bản ' + doc.code + '. Hãy nhập số lượng thực đếm.')
      open(doc.id)
    } catch (err) { setBusy(false); setError(err.message) }
  }
  return <form className="document-page wh-page stocktake-page" onSubmit={create}>
    <PageHeader title="Lập biên bản kiểm kê" note="BM05 · Hệ thống ghi nhận tồn sổ tại thời điểm mở đợt.">
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={back}>Quay lại</button>
      <button className="btn btn-primary" disabled={busy || !items.length || (scope !== 'all' && !selected.length)}>
        {busy ? 'Đang mở…' : 'Mở đợt kiểm kê'}</button>
    </PageHeader>
    {error && <p className="error-banner" role="alert">{error}</p>}
    <section className="panel"><Heading>Thông tin đợt kiểm kê</Heading>
      <div className="wh-filters">
        <label className="field">Khu vực *<input required name="area" maxLength={120} defaultValue="Kho Trung tâm CS1"/></label>
        <label className="field">Thành phần tham gia *<input name="participants" required maxLength={250} placeholder="Họ tên người tham gia"/></label>
        <label className="field">Phạm vi<select value={scope} onChange={e => setScope(e.target.value)}>
          <option value="all">Tất cả mặt hàng đang áp dụng</option><option value="some">Chọn theo mã hàng</option>
        </select></label>
      </div>
    </section>
    <section className="panel"><Heading icon="box">Danh sách kiểm kê · {scope === 'all' ? items.length : selected.length} mặt hàng</Heading>
      <LoadState query={inventory}/>
      {inventory.data && !items.length && <p className="notice">Chưa có mặt hàng đang áp dụng.</p>}
      <label className="field">Tìm mặt hàng<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Mã SKU hoặc tên mặt hàng"/></label>
      <div className="wh-pick">{items.filter(i => (i.sku + ' ' + i.name).toLowerCase().includes(search.toLowerCase())).map(i =>
        <label key={i.sku}><input type="checkbox" disabled={scope === 'all'} checked={scope === 'all' || selected.includes(i.sku)}
          onChange={e => setSelected(e.target.checked ? [...selected,i.sku] : selected.filter(s => s !== i.sku))}/>
          <b>{i.sku}</b> {i.name} · {i.unit}</label>)}</div>
    </section>
    {legacy.length > 0 && <details className="panel"><summary>Bản nháp cũ trong thẻ này · Chỉ dùng để đối chiếu</summary>
      {legacy.map(d => <p key={d.id}>{d.code} · {d.countedAt} · {d.items.map(i => i.sku + ' ' + (d.counted[i.sku] || '—')).join(', ')} · {d.reason}</p>)}</details>}
  </form>
}
