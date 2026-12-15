import { useEffect, useState } from 'react'
import { readInventory } from './api.js'
import Icon from './Icon.jsx'
import ItemForm from './features/inventory/ItemForm.jsx'
import { deleteItem, reactivateItem } from './features/inventory/itemApi.js'
import './management.css'
import './live.css'

const fmt = value => Number(value || 0).toLocaleString('vi-VN')
// Tìm không phân biệt dấu: "so tay" vẫn khớp "Sổ tay".
const fold = value => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim()

function Metric({ label, value, note, tone = '' }) {
  return <div className={`panel mg-metric ${tone}`}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>
}

export default function InventoryPage({ role, initialSearch = '', lowOnly = false }) {
  // Cảnh báo tồn thấp chỉ dành cho thủ kho và quản lý kho.
  const staff = role === 'CLERK' || role === 'MANAGER'
  const manager = role === 'MANAGER'
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)
  const [search, setSearch] = useState(initialSearch)
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState(staff && lowOnly ? 'low' : '')
  const [editing, setEditing] = useState(null) // null | 'new' | mặt hàng đang sửa
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [busySku, setBusySku] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    readInventory(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) { setItems(data); setError(null) } })
      .catch(err => { if (!controller.signal.aborted) setError(err) })
    return () => controller.abort()
  }, [reload])

  // Người yêu cầu không thấy mặt hàng ngưng áp dụng; thủ kho, quản lý vẫn thấy để tra lịch sử.
  const all = (items ?? []).filter(item => staff || item.isActive !== false)
  const refresh = () => { setItems(null); setReload(value => value + 1) }

  async function toggleActive(item) {
    const deactivating = item.isActive !== false
    if (deactivating && !window.confirm(`Ngưng áp dụng ${item.sku} · ${item.name}? Mặt hàng chưa phát sinh chứng từ và không còn tồn sẽ bị xóa hẳn.`)) return
    setBusySku(item.sku); setActionError(''); setNotice('')
    try {
      if (!deactivating) {
        await reactivateItem(item.sku)
        setNotice(`Đã áp dụng lại ${item.sku}.`)
      } else if (await deleteItem(item.sku) === null) {
        setNotice(`Đã xóa ${item.sku} vì chưa phát sinh chứng từ nào.`)
      } else {
        setNotice(`Đã ngưng áp dụng ${item.sku}. Lịch sử chứng từ được giữ nguyên.`)
      }
      refresh()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setBusySku('')
    }
  }
  const categories = [...new Set(all.map(item => item.category))].sort((a, b) => a.localeCompare(b, 'vi'))
  const low = all.filter(item => item.isLowStock)
  const rows = all.filter(item => {
    const text = fold(`${item.sku} ${item.name} ${item.category}`).includes(fold(search))
    const state = !status
      || (status === 'low' && item.isLowStock)
      || (status === 'empty' && item.available <= 0)
      || (status === 'available' && item.available > 0)
      || (status === 'inactive' && item.isActive === false)
    return text && (!category || item.category === category) && state
  })

  return <div className="management-page">
    <div className="mg-metrics">
      <Metric label="Tổng mặt hàng" value={items ? fmt(all.length) : '—'} note="Tại Kho Trung tâm CS1" />
      {staff
        ? <Metric label="Sắp hết hàng" value={items ? fmt(low.length) : '—'} note="Tồn thực tế chạm ngưỡng cảnh báo" tone="mg-warning" />
        : <Metric label="Có thể đề xuất" value={items ? fmt(all.filter(item => item.available > 0).length) : '—'} note="Mặt hàng còn số lượng khả dụng" />}
      <Metric label="Hết khả dụng" value={items ? fmt(all.filter(item => item.available <= 0).length) : '—'} note="Đã giữ chỗ hết cho đề xuất đã duyệt" />
      <Metric label="Đang giữ chỗ" value={items ? fmt(all.reduce((sum, item) => sum + item.reserved, 0)) : '—'} note="Chờ bàn giao theo phiếu xuất" />
    </div>

    {staff && low.length > 0 && <p className="mg-low-banner" role="status">
      <Icon name="alert" size={18} />
      <span><strong>{low.length} mặt hàng tồn thấp:</strong> {low.map(item => `${item.name} (còn ${fmt(item.onHand)}/${fmt(item.minimumStock)})`).join(', ')}.</span>
    </p>}

    <section className="panel" aria-labelledby="stock-table-title">
      <div className="mg-section-heading">
        <div><h2 id="stock-table-title">Danh mục và số lượng tồn</h2><p className="muted">Khả dụng = Tồn thực tế − Giữ chỗ. Số liệu đọc trực tiếp từ máy chủ.</p></div>
        <div className="mg-actions">
          {manager && <button className="btn btn-primary" onClick={() => { setNotice(''); setEditing('new') }}>
            <Icon name="plus" size={18} />Thêm mặt hàng
          </button>}
          <button className="btn btn-secondary" onClick={refresh} disabled={!items && !error}>
            <Icon name="history" size={18} />Tải lại
          </button>
        </div>
      </div>
      <div className="mg-filters">
        <label className="field mg-search">Tìm kiếm mặt hàng
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Mã SKU, tên hoặc nhóm mặt hàng" />
        </label>
        <label className="field">Nhóm mặt hàng
          <select value={category} onChange={event => setCategory(event.target.value)}>
            <option value="">Tất cả nhóm</option>
            {categories.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label className="field">Tình trạng
          <select value={status} onChange={event => setStatus(event.target.value)}>
            <option value="">Tất cả tình trạng</option>
            <option value="available">Còn khả dụng</option>
            <option value="empty">Hết khả dụng</option>
            {staff && <option value="low">Sắp hết hàng</option>}
            {staff && <option value="inactive">Ngưng áp dụng</option>}
          </select>
        </label>
      </div>

      {notice && <p className="doc-info-note" role="status">{notice}</p>}
      {actionError && <p className="error-banner" role="alert">{actionError}</p>}
      {error && <p className="error-banner" role="alert">{error.message}</p>}
      {!items && !error && <p className="empty-state">Đang tải tồn kho…</p>}
      {items && (rows.length
        ? <div className="table-scroll"><table className="data-table mg-stock-table">
          <thead><tr>
            <th scope="col">Mã / Tên mặt hàng</th><th scope="col">Nhóm</th><th scope="col">ĐVT</th>
            <th scope="col" className="mg-number">Tồn thực tế</th><th scope="col" className="mg-number">Giữ chỗ</th>
            <th scope="col" className="mg-number">Khả dụng</th>
            {staff && <th scope="col" className="mg-number">Ngưỡng</th>}
            <th scope="col">Tình trạng</th>
            {manager && <th scope="col"><span className="sr-only">Thao tác</span></th>}
          </tr></thead>
          <tbody>{rows.map(item => <tr key={item.sku}>
            <td><strong className="mg-item-name">{item.name}</strong><span className="mg-code">{item.sku}</span></td>
            <td>{item.category}</td><td>{item.unit}</td>
            <td className="mg-number">{fmt(item.onHand)}</td>
            <td className="mg-number">{fmt(item.reserved)}</td>
            <td className="mg-number"><strong className={item.available <= 0 ? 'mg-text-danger' : ''}>{fmt(item.available)}</strong></td>
            {staff && <td className="mg-number">{fmt(item.minimumStock)}</td>}
            <td>{item.isActive === false
              ? <span className="badge badge-neutral">Ngưng áp dụng</span>
              : staff && item.isLowStock
              ? <span className="badge badge-warning">Sắp hết hàng</span>
              : item.available <= 0
                ? <span className="badge badge-danger">Hết khả dụng</span>
                : <span className="badge badge-success">Còn khả dụng</span>}</td>
            {manager && <td className="mg-row-actions">
              <button className="btn btn-secondary doc-small-btn" onClick={() => { setNotice(''); setEditing(item) }} disabled={busySku === item.sku}>Sửa</button>
              <button className="btn btn-secondary doc-small-btn" onClick={() => toggleActive(item)} disabled={busySku === item.sku}>
                {item.isActive === false ? 'Áp dụng lại' : 'Ngưng áp dụng'}
              </button>
            </td>}
          </tr>)}</tbody>
        </table></div>
        : <div className="empty-state"><strong>{all.length ? 'Không tìm thấy mặt hàng' : 'Kho chưa có mặt hàng'}</strong>
          {all.length > 0 && <p>Thử đổi từ khóa hoặc bộ lọc để tìm mặt hàng phù hợp.</p>}</div>)}
      {items && <div className="mg-table-footer"><span>{fmt(rows.length)} / {fmt(all.length)} mặt hàng</span><span>Khả dụng = Tồn thực tế − Giữ chỗ</span></div>}
    </section>
    {editing && <ItemForm item={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
      onSaved={(saved, created) => {
        setEditing(null)
        setNotice(created ? `Đã thêm ${saved.sku} · ${saved.name}.` : `Đã cập nhật ${saved.sku}.`)
        refresh()
      }} />}
  </div>
}
