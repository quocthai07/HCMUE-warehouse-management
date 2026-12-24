import { usePrintPreview } from '../../useActionFeedback.js'
import { useEffect, useState } from 'react'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import { createSupplier, listReceipts, listSuppliers, updateSupplier } from '../receipts/receiptApi.js'
import { vietnamDate } from './managerStats.js'
import '../requests/requests.css'
import './admin.css'

const blank = { name: '', contactName: '', phone: '', address: '' }
const toDraft = supplier => ({ name: supplier.name, contactName: supplier.contactName, phone: supplier.phone ?? '', address: supplier.address ?? '' })

// Số phiếu nhập và ngày nhập gần nhất của từng nhà cung cấp.
function receiptStats(receipts) {
  const stats = {}
  for (const receipt of receipts) {
    if (receipt.supplierId == null) continue
    const row = stats[receipt.supplierId] ??= { receipts: 0, last: '', history: [] }
    row.receipts += 1
    row.history.push(receipt)
    if (receipt.createdAt > row.last) row.last = receipt.createdAt
  }
  return stats
}

// Quản lý kho · 05 · Nhà cung cấp: danh sách bên trái, thông tin đối tác bên phải.
export default function Suppliers({ navigate }) {
  const print = usePrintPreview()
  const [suppliers, setSuppliers] = useState(null)
  const [stats, setStats] = useState({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    listSuppliers(signal)
      .then(data => { if (!controller.signal.aborted) setSuppliers(data) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    listReceipts(signal)
      .then(data => { if (!controller.signal.aborted) setStats(receiptStats(data)) })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  const text = search.trim().toLowerCase()
  const shown = (suppliers ?? []).filter(row => `${row.code} ${row.name} ${row.contactName} ${row.phone ?? ''}`.toLowerCase().includes(text))
  const supplier = creating ? null : shown.find(row => row.id === selected) ?? shown[0]
  const active = suppliers?.filter(row => row.isActive).length ?? 0

  function saved(next, message) {
    setSuppliers(list => (list.some(row => row.id === next.id) ? list.map(row => (row.id === next.id ? next : row)) : [...list, next]))
    setSearch(''); setSelected(next.id); setCreating(false); setError(''); setNotice(message)
  }
  const pick = id => { setSelected(id); setCreating(false); setNotice(''); setError('') }

  return <div className="document-page">
    <PageHeader title="Nhà cung cấp" note={suppliers ? `${suppliers.length} nhà cung cấp · ${active} đang hợp tác` : 'Đang tải danh sách…'}>
      <button className="btn btn-secondary" onClick={print} disabled={!shown.length}><Icon name="report" size={18} />In danh sách</button>
      <button className="btn btn-primary" disabled={!suppliers} onClick={() => { setCreating(true); setNotice(''); setError('') }}>
        <Icon name="plus" size={18} />Thêm nhà cung cấp</button>
    </PageHeader>
    {notice && <p className="notice success" role="status">{notice}</p>}
    {error && <p className="error-banner" role="alert">{error}</p>}

    <div className="request-split">
      <section className="panel request-picker" aria-label="Danh sách nhà cung cấp">
        <label className="search-pill"><Icon name="search" size={18} /><span className="sr-only">Tìm nhà cung cấp</span>
          <input type="search" placeholder="Tìm theo tên, mã hoặc điện thoại" value={search} onChange={e => setSearch(e.target.value)} /></label>
        {!suppliers && !error && <p className="empty-state">Đang tải…</p>}
        {suppliers && !shown.length && <p className="empty-state">{suppliers.length ? 'Không có nhà cung cấp phù hợp.' : 'Chưa có nhà cung cấp nào.'}</p>}
        <ul>{shown.map(row => <li key={row.id}>
          <button className={'request-card' + (row === supplier ? ' selected' : '')} aria-current={row === supplier || undefined} onClick={() => pick(row.id)}>
            <span className="doc-icon receipt"><Icon name="warehouse" size={18} /></span>
            <span className="request-card-main"><b>{row.name}</b><small>{row.code}</small></span>
            <span className="request-card-side"><small>{row.isActive ? `${stats[row.id]?.receipts ?? 0} phiếu nhập` : 'Ngừng hợp tác'}</small></span>
          </button>
        </li>)}</ul>
      </section>

      {creating || supplier
        ? <SupplierForm key={creating ? 'new' : supplier.id} supplier={supplier} stats={supplier && stats[supplier.id]}
            onCancel={creating ? () => setCreating(false) : null} onSaved={saved} onError={message => { setNotice(''); setError(message) }} />
        : suppliers && <section className="panel"><h2>Thông tin đối tác</h2><p className="empty-state">Chọn một nhà cung cấp để xem thông tin.</p></section>}
    </div>
    {supplier && stats[supplier.id] && <section className="panel">
      <h2>Phiếu nhập liên quan · {supplier.name}</h2>
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Mã phiếu</th><th>Tên trên phiếu</th><th>Chứng từ giao</th><th>Ngày giao</th></tr></thead>
        <tbody>{stats[supplier.id].history.map(row => <tr key={row.id}>
          <td><button className="table-link" onClick={() => navigate('receipts',String(row.id))}>{row.code}</button></td>
          <td>{row.supplierName}</td><td>{row.deliveryNote}</td><td>{row.deliveredOn?.split('-').reverse().join('/') || '—'}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
  </div>
}

function SupplierForm({ supplier, stats, onCancel, onSaved, onError }) {
  const [draft, setDraft] = useState(() => (supplier ? toDraft(supplier) : blank))
  const [busy, setBusy] = useState(false)
  const edit = key => event => setDraft({ ...draft, [key]: event.target.value })
  const body = isActive => ({
    name: draft.name.trim(), contactName: draft.contactName.trim(),
    phone: draft.phone.trim() || null, address: draft.address.trim() || null, isActive,
  })

  async function save(run, message) {
    setBusy(true)
    try {
      const next = await run()
      onSaved(next, message(next))
    } catch (err) {
      onError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function submit(event) {
    event.preventDefault()
    if (!draft.name.trim() || !draft.contactName.trim()) { onError('Vui lòng nhập tên nhà cung cấp và người liên hệ.'); return }
    save(supplier ? () => updateSupplier(supplier.id, body(supplier.isActive)) : () => createSupplier(body(true)),
      next => (supplier ? `Đã lưu ${next.code}.` : `Đã thêm ${next.code} · ${next.name}.`))
  }

  return <form className="panel request-info" aria-labelledby="supplier-title" onSubmit={submit} noValidate>
    <div className="panel-heading">
      <h2 id="supplier-title">{supplier ? 'Thông tin đối tác' : 'Thêm nhà cung cấp'}</h2>
      {supplier && <span className={'badge ' + (supplier.isActive ? 'ok' : 'rejected')}>{supplier.isActive ? 'Đang hợp tác' : 'Ngừng hợp tác'}</span>}
    </div>
    <fieldset className="unstyled form-grid two" disabled={busy}>
      <label className="field">Tên nhà cung cấp *<input value={draft.name} onChange={edit('name')} maxLength={120} required /></label>
      <label className="field">Mã nhà cung cấp<input value={supplier?.code ?? 'Tự động cấp khi lưu'} readOnly /></label>
      <label className="field">Người liên hệ *<input value={draft.contactName} onChange={edit('contactName')} maxLength={120} required /></label>
      <label className="field">Điện thoại<input type="tel" value={draft.phone} onChange={edit('phone')} maxLength={20} placeholder="Chưa có dữ liệu" /></label>
      <label className="field span-2">Địa chỉ<input value={draft.address} onChange={edit('address')} maxLength={250} placeholder="Chưa có dữ liệu" /></label>
    </fieldset>
    {supplier && <p className="muted">{stats
      ? `Lần nhập gần nhất: ${vietnamDate(stats.last).split('-').reverse().join('/')} · ${stats.receipts} phiếu nhập`
      : 'Chưa có phiếu nhập nào từ nhà cung cấp này.'}</p>}
    <div className="request-info-actions">
      {onCancel && <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>Hủy</button>}
      {supplier && <button type="button" className={'btn btn-secondary' + (supplier.isActive ? ' danger-text' : '')} disabled={busy}
        onClick={() => save(() => updateSupplier(supplier.id, { ...savedBody(supplier), isActive: !supplier.isActive }),
          next => (next.isActive ? `${next.code} đã hợp tác lại.` : `${next.code} đã ngừng hợp tác, không còn chọn được khi lập phiếu nhập.`))}>
        {supplier.isActive ? 'Ngừng hợp tác' : 'Hợp tác lại'}</button>}
      <button type="submit" className="btn btn-primary" disabled={busy}><Icon name="save" size={18} />{supplier ? 'Lưu thay đổi' : 'Thêm nhà cung cấp'}</button>
    </div>
  </form>
}

// Đổi trạng thái giữ nguyên hồ sơ đã lưu, không gửi kèm chỗ đang sửa dở.
const savedBody = supplier => ({ name: supplier.name, contactName: supplier.contactName, phone: supplier.phone, address: supplier.address })
