import { useEffect, useState } from 'react'
import { readInventory } from './api.js'
import Icon from './Icon.jsx'
import PageHeader from './PageHeader.jsx'
import ItemForm from './features/inventory/ItemForm.jsx'
import { deleteItem, reactivateItem } from './features/inventory/itemApi.js'
import './management.css'

const fmt = value => Number(value || 0).toLocaleString('vi-VN')
// Tìm không phân biệt dấu: "so tay" vẫn khớp "Sổ tay".
const fold = value => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim()

// view "catalog" = Danh mục quà (BM01: ngưỡng, trạng thái áp dụng); view "inventory" = Tra cứu tồn kho.
export default function InventoryPage({ view = 'inventory', role, initialSearch = '', lowOnly = false }) {
  const catalog = view === 'catalog'
  // Cảnh báo tồn thấp chỉ dành cho thủ kho và quản lý kho. API /items chỉ mở cho quản lý.
  const staff = role === 'CLERK' || role === 'MANAGER'
  const manager = role === 'MANAGER'
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)
  // Bộ lọc chỉ áp dụng khi bấm Tìm kiếm, như bản thiết kế.
  const [filters, setFilters] = useState({ search: initialSearch, category: '', status: catalog ? 'active' : staff && lowOnly ? 'low' : '' })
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
  const { search, category, status } = filters
  const rows = all.filter(item => {
    const text = fold(`${item.sku} ${item.name} ${item.category}`).includes(fold(search))
    const state = !status
      || (status === 'active' && item.isActive !== false)
      || (status === 'inactive' && item.isActive === false)
      || (status === 'low' && item.isLowStock)
      || (status === 'empty' && item.available <= 0)
      || (status === 'available' && item.available > 0)
    return text && (!category || item.category === category) && state
  })

  function applyFilters(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setFilters({ search: form.get('search'), category: form.get('category'), status: form.get('status') })
    setReload(value => value + 1) // Tìm kiếm cũng đọc lại số tồn mới nhất từ máy chủ.
  }

  const statusOptions = catalog
    ? [['active', 'Đang áp dụng'], ['inactive', 'Ngưng áp dụng'], ['', 'Tất cả']]
    : [['', 'Tất cả'], ['available', 'Còn khả dụng'], ['empty', 'Hết khả dụng'], ...(staff ? [['low', 'Tồn thấp']] : [])]

  return <div className="management-page">
    {catalog
      ? <PageHeader title="Danh mục quà lưu niệm" note="BM01 · Quản lý mã SKU, nhóm hàng, đơn vị tính và ngưỡng tồn">
        {manager && <button className="btn btn-primary" onClick={() => { setNotice(''); setEditing('new') }}><Icon name="plus" size={18} />Thêm mặt hàng</button>}
      </PageHeader>
      : <PageHeader title="Tra cứu tồn kho" note="Tra cứu theo mã SKU, tên và nhóm quà lưu niệm" />}

    <section className="panel">
      <h2>Bộ lọc</h2>
      <form className="filter-bar" onSubmit={applyFilters}>
        <label className="field">Tìm kiếm
          <input type="search" name="search" defaultValue={search} placeholder="Nhập tên hoặc mã SKU..." />
        </label>
        <label className="field">Nhóm quà
          <select name="category" defaultValue={category}>
            <option value="">Tất cả nhóm</option>
            {categories.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label className="field">{catalog ? 'Trạng thái' : 'Tình trạng tồn'}
          <select name="status" defaultValue={status}>
            {statusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button className="btn btn-primary">Tìm kiếm</button>
      </form>
    </section>

    {notice && <p className="notice success" role="status">{notice}</p>}
    {actionError && <p className="error-banner" role="alert">{actionError}</p>}

    <section className="panel" aria-labelledby="stock-table-title">
      <h2 id="stock-table-title">{catalog ? 'Danh sách mặt hàng' : 'Kết quả tra cứu'}</h2>
      {!catalog && items && <p className="panel-caption">{fmt(rows.length)} mặt hàng · Tồn khả dụng = Tồn thực tế − Tổng lượng giữ chỗ</p>}
      {error && <p className="error-banner" role="alert">{error.message}</p>}
      {!items && !error && <p className="empty-state">Đang tải tồn kho…</p>}
      {items && (rows.length
        ? <div className="table-scroll"><table className="data-table mg-stock-table">
          <thead><tr>
            <th scope="col">Mã SKU</th><th scope="col">Tên mặt hàng</th><th scope="col">Nhóm</th><th scope="col">ĐVT</th>
            {catalog ? <>
              <th scope="col">Ngưỡng tối thiểu</th><th scope="col">Trạng thái</th>
              {manager && <th scope="col">Thao tác</th>}
            </> : <>
              <th scope="col">Tồn thực tế</th><th scope="col">Giữ chỗ</th><th scope="col">Khả dụng</th>{staff && <th scope="col">Cảnh báo</th>}
            </>}
          </tr></thead>
          <tbody>{rows.map(item => <tr key={item.sku}>
            <td className="code">{item.sku}</td><td>{item.name}</td><td>{item.category}</td><td>{item.unit}</td>
            {catalog ? <>
              <td>{fmt(item.minimumStock)}</td>
              <td>{item.isActive === false ? <span className="badge">Ngưng áp dụng</span> : <span className="badge ok">Đang áp dụng</span>}</td>
              {manager && <td className="mg-row-actions">
                <button className="table-link" onClick={() => { setNotice(''); setEditing(item) }} disabled={busySku === item.sku}>Sửa</button>
                <button className="table-link" onClick={() => toggleActive(item)} disabled={busySku === item.sku}>
                  {item.isActive === false ? 'Áp dụng lại' : 'Ngưng'}
                </button>
              </td>}
            </> : <>
              <td>{fmt(item.onHand)}</td><td>{fmt(item.reserved)}</td>
              <td className={item.available <= 0 ? 'mg-text-danger' : ''}>{fmt(item.available)}</td>
              {staff && <td>{item.isActive === false ? <span className="badge">Ngưng áp dụng</span>
                : staff && item.isLowStock ? <span className="badge low">Tồn thấp</span>
                  : item.available <= 0 ? <span className="badge rejected">Hết khả dụng</span>
                    : <span className="badge ok">Bình thường</span>}</td>}
            </>}
          </tr>)}</tbody>
        </table></div>
        : <div className="empty-state"><strong>{all.length ? 'Không tìm thấy mặt hàng' : 'Kho chưa có mặt hàng'}</strong>
          {all.length > 0 && <p>Thử đổi từ khóa hoặc bộ lọc để tìm mặt hàng phù hợp.</p>}</div>)}
      {items && rows.length > 0 && <p className="table-footnote">Hiển thị 1–{fmt(rows.length)} / {fmt(all.length)} mặt hàng</p>}
    </section>

    {!catalog && <p className="notice">Cấp phát toàn bộ: chỉ gửi đề nghị khi tất cả mặt hàng có đủ tồn khả dụng.</p>}

    {editing && <ItemForm item={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
      onSaved={(saved, created) => {
        setEditing(null)
        setNotice(created ? `Đã thêm ${saved.sku} · ${saved.name}.` : `Đã cập nhật ${saved.sku}.`)
        refresh()
      }} />}
  </div>
}
