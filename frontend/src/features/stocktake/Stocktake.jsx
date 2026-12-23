import { useEffect, useState } from 'react'
import { newRequestKey, readInventory } from '../../api.js'
import { useActionFeedback, usePrintPreview } from '../../useActionFeedback.js'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import { vietnamNowInput } from '../issues/issueFormat.js'
import { formatTime } from '../requests/requestFormat.js'
import { changedStock, countRows, readDrafts } from './countSheet.js'

const area = 'Kho Trung tâm CS1'
const storageNote = 'Bản nháp chỉ lưu trong thẻ trình duyệt này. Máy chủ chưa nhận biên bản hoặc đề nghị điều chỉnh tồn.'

export default function Stocktake({ mode, navigate, user }) {
  const key = 'warehouse-count-drafts:' + user.id
  const notify = useActionFeedback()
  const [error, setError] = useState('')
  const [drafts] = useState(() => {
    try { return readDrafts(key) } catch { return null }
  })
  if (!drafts) {
    return <p role="alert" className="error-banner">Không đọc được bản nháp. Hãy kiểm tra quyền lưu dữ liệu của trình duyệt.</p>
  }

  function save(draft) {
    try {
      sessionStorage.setItem(key, JSON.stringify([draft, ...drafts.filter(d => d.id !== draft.id)]))
    } catch {
      setError('Không lưu được bản nháp. Hãy kiểm tra dung lượng và quyền lưu của trình duyệt.')
      return
    }
    notify('Đã lưu bản nháp ' + draft.code + ' trong thẻ này.', { refresh: false })
    navigate('stocktake')
  }

  if (!mode) return <CountList drafts={drafts} open={id => navigate('stocktake', id)} />
  const draft = drafts.find(d => d.id === mode)
  const back = () => navigate('stocktake')
  if (mode !== 'new' && !draft) return <div className="document-page">
    <PageHeader title="Không tìm thấy bản nháp trong thẻ này"><button className="btn btn-secondary" onClick={back}>Quay lại</button></PageHeader>
  </div>
  return <CountSheet initial={draft} onSave={save} onCancel={back} saveError={error} />
}

function CountList({ drafts, open }) {
  const [filters, setFilters] = useState({ search: '', status: '' })
  const rows = drafts.map(draft => {
    const lines = countRows(draft.items, draft.counted)
    const incomplete = lines.some(row => row.empty || row.invalid)
    return { ...draft, differences: lines.filter(row => row.diff).length, status: incomplete ? 'Đang đếm' : 'Đã đếm' }
  }).filter(d => (!filters.status || filters.status === d.status) && d.code.includes(filters.search))

  return <div className="document-page">
    <PageHeader title="Kiểm kê" note="Lịch sử kiểm kê và theo dõi chênh lệch tồn">
      <button className="btn btn-primary" onClick={() => open('new')}><Icon name="plus" size={18} />Lập biên bản</button>
    </PageHeader>
    <section className="panel">
      <h2>Bộ lọc</h2>
      <form className="filter-bar" onSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        setFilters({ search: data.get('search').trim().toUpperCase(), status: data.get('status') })
      }}>
        <label className="field">Tìm kiếm<input type="search" name="search" placeholder="Mã bản nháp kiểm kê..." /></label>
        <label className="field">Phạm vi<select><option>{area}</option></select></label>
        <label className="field">Trạng thái<select name="status"><option value="">Tất cả</option><option>Đang đếm</option><option>Đã đếm</option></select></label>
        <button className="btn btn-primary">Lọc</button>
      </form>
    </section>
    <section className="panel">
      <h2>Danh sách bản nháp</h2>
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Mã bản nháp</th><th>Mốc kiểm kê</th><th>Phạm vi</th><th>Dòng lệch</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>{rows.map(d => <tr key={d.id}>
          <td className="code">{d.code}</td><td>{formatTime(d.countedAt + ':00+07:00')}</td><td>{area}</td>
          <td>{d.differences}</td><td><span className={'badge ' + (d.status === 'Đang đếm' ? 'pending' : 'approved')}>{d.status}</span></td>
          <td><button className="table-link" onClick={() => open(d.id)}>Chi tiết</button></td>
        </tr>)}
          {!rows.length && <tr><td colSpan="6" className="empty-state">{drafts.length ? 'Không có bản nháp phù hợp.' : 'Chưa có bản nháp kiểm kê.'}</td></tr>}
        </tbody>
      </table></div>
      <p className="table-footnote">{storageNote}</p>
    </section>
  </div>
}

function CountSheet({ initial, onCancel, onSave, saveError }) {
  const print = usePrintPreview()
  const [id] = useState(() => initial?.id ?? newRequestKey())
  const code = initial?.code ?? 'NHAP-' + id.slice(0, 8).toUpperCase()
  const [items, setItems] = useState(initial?.items ?? null)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [counted, setCounted] = useState(initial?.counted ?? {})
  const [countedAt, setCountedAt] = useState(() => initial?.countedAt ?? vietnamNowInput().slice(0, 16))
  const [reason, setReason] = useState(initial?.reason ?? '')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    readInventory(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => {
        if (controller.signal.aborted) return
        if (initial) setStale(changedStock(initial.items, data))
        else setItems(data.filter(item => item.isActive))
        setError('')
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [initial, retry])

  const rows = countRows(items ?? [], counted)
  const changed = rows.filter(row => row.diff)
  const pending = rows.filter(row => row.empty).length
  const invalid = rows.some(row => row.invalid)
  const belowReserved = rows.filter(row => row.belowReserved)
  const warning = invalid || belowReserved.length || changed.length
  const disabled = !rows.length || invalid || !countedAt || countedAt > vietnamNowInput().slice(0, 16)

  return <form className="document-page count-sheet" onSubmit={event => {
    event.preventDefault()
    if (!disabled) onSave({ id, code, items, counted, countedAt, reason })
  }}>
    <PageHeader title="Lập biên bản kiểm kê" note="BM05 · Bản nháp đối chiếu sổ kho và số thực đếm">
      <button type="button" className="btn btn-secondary" onClick={onCancel}>Quay lại</button>
      <button type="button" className="btn btn-secondary" disabled={disabled} onClick={print}><Icon name="report" size={18} />In bản nháp</button>
      <button type="submit" className="btn btn-primary" disabled={disabled}><Icon name="save" size={18} />Lưu nháp</button>
    </PageHeader>
    {error && <p className="error-banner" role="alert">{error} <button type="button" className="table-link" onClick={() => setRetry(n => n + 1)}>Thử lại</button></p>}
    {saveError && <p className="error-banner" role="alert">{saveError}</p>}
    {stale && <p className="notice warning" role="alert">Tồn kho hoặc danh mục đã thay đổi. Bản nháp này giữ số liệu cũ. Hãy lập biên bản mới và đếm lại.</p>}
    <section className="panel">
      <h2>Thông tin đợt kiểm kê</h2>
      <div className="form-grid">
        <label className="field">Mã bản nháp<input readOnly value={code} /></label>
        <label className="field">Phạm vi *<select><option>{area}</option></select></label>
        <label className="field">Mốc kiểm kê *<input type="datetime-local" required max={vietnamNowInput().slice(0, 16)} value={countedAt} onChange={e => setCountedAt(e.target.value)} /></label>
      </div>
    </section>

    <section className="panel">
      <h2>Kết quả kiểm kê</h2>
      {!items && !error && <p className="empty-state">Đang tải tồn kho…</p>}
      {items?.length === 0 && <p className="empty-state">Chưa có mặt hàng đang áp dụng.</p>}
      {rows.length > 0 && <div className="table-scroll"><table className="data-table doc-edit-table">
        <thead><tr><th>Mã SKU</th><th>Tên mặt hàng</th><th>Tồn sổ</th><th>Thực đếm</th><th>Chênh lệch</th><th>Tồn đề xuất</th><th>Giữ chỗ</th></tr></thead>
        <tbody>{rows.map(({ item, raw, count, diff, invalid, belowReserved }) => <tr key={item.sku}>
          <td className="code" data-label="Mã SKU">{item.sku}</td><td data-label="Tên mặt hàng">{item.name}</td><td data-label="Tồn sổ">{item.onHand}</td>
          <td data-label="Thực đếm"><input className="qty-input" type="number" min="0" max="2147483647" step="1" placeholder="—"
            aria-label={'Thực đếm ' + item.sku} aria-invalid={invalid || belowReserved} value={raw}
            onChange={e => setCounted({ ...counted, [item.sku]: e.target.value })} /></td>
          <td data-label="Chênh lệch" className={diff ? 'mg-text-danger' : ''}>{diff ?? '—'}</td>
          <td data-label="Tồn đề xuất">{count ?? '—'}</td><td data-label="Giữ chỗ">{item.reserved}</td>
        </tr>)}</tbody>
      </table></div>}
      <label className="field field-below">Lý do / đề xuất xử lý
        <input maxLength={250} value={reason} onChange={e => setReason(e.target.value)} placeholder="Ví dụ: Phát hiện 2 ly vỡ khi kiểm đếm, đề nghị giảm 2 ly." />
      </label>
      <p className="table-footnote">{storageNote}</p>
    </section>

    {rows.length > 0 && <p className={'notice ' + (warning ? 'warning' : pending ? '' : 'success')} role="status">
      {invalid ? 'Số thực đếm phải là số nguyên không âm, tối đa 2.147.483.647.' :
        belowReserved.length ? 'Tồn đề xuất thấp hơn lượng giữ chỗ của ' + belowReserved.map(row => row.item.sku).join(', ') + '.' :
        pending ? 'Còn ' + pending + ' mặt hàng chưa đếm.' :
        changed.length ? changed.length + ' dòng chênh lệch. Tồn đề xuất không thấp hơn lượng giữ chỗ.' : 'Mọi dòng đều khớp với sổ kho.'}
    </p>}
  </form>
}
