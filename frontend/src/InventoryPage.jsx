import { PrintItem } from './features/print/Forms.jsx'
import { useEffect, useState } from 'react'
import { useActionFeedback } from './useActionFeedback.js'
import DeleteItemDialog from './features/inventory/DeleteItemDialog.jsx'
import { readInventory } from './api.js'
import Icon from './Icon.jsx'
import PageHeader from './PageHeader.jsx'
import ItemForm from './features/inventory/ItemForm.jsx'
import CategoryManager from './features/inventory/CategoryManager.jsx'
import ItemStatusDialog from './features/inventory/ItemStatusDialog.jsx'
import './management.css'
import './features/inventory/inventory.css'

const fmt = value => Number(value || 0).toLocaleString('vi-VN')
// Tìm không phân biệt dấu: "so tay" vẫn khớp "Sổ tay".
const fold = value => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim()

// view "catalog" = Danh mục quà (BM01: ngưỡng, trạng thái áp dụng); view "inventory" = Tra cứu tồn kho.
export default function InventoryPage({ view = 'inventory', role, user, navigate, mode, initialSearch = '', lowOnly = false }) {
  const catalog = view === 'catalog'
  // Cảnh báo tồn thấp và ghi danh mục (API /items, /categories) dành cho thủ kho và quản lý kho.
  const staff = role === 'CLERK' || role === 'MANAGER'
  const [lastChange, setLastChange] = useState(null)
  function record(action, before, after, reason) {
    setLastChange({ action, entityKey: after.sku, actorName: user.fullName || user.username,
      occurredAt: new Date().toISOString(), before, after, reason })
  }
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const [reload, setReload] = useState(0)
  // Bộ lọc chỉ áp dụng khi bấm Tìm kiếm, như bản thiết kế.
  const [filters, setFilters] = useState({ search: initialSearch, category: '', status: catalog ? 'active' : staff && lowOnly ? 'low' : '' })
  const notify = useActionFeedback()
  const [deleting, setDeleting] = useState(null)
  const [toggling, setToggling] = useState(null) // mặt hàng đang ngưng hoặc áp dụng lại
  const [managingCategories, setManagingCategories] = useState(false)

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

  const categories = [...new Set(all.map(item => item.category))].sort((a, b) => a.localeCompare(b, 'vi'))
  const { search, category, status } = filters
  const rows = all.filter(item => {
    const text = fold(`${item.sku} ${item.name} ${item.category}`).includes(fold(search))
    const state = !status
      || (status === 'active' && item.isActive !== false)
      || (status === 'inactive' && item.isActive === false)
      || (status === 'low' && item.isActive && item.isLowStock)
      || (status === 'damaged' && item.damaged > 0)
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
    : [['', 'Tất cả'], ['available', 'Còn khả dụng'], ['empty', 'Hết khả dụng'], ...(staff ? [['low', 'Tồn thấp'], ['damaged', 'Có hàng lỗi']] : [])]

  const closeEditor = () => navigate('catalog')
  const statusDialog = toggling && <ItemStatusDialog item={toggling} onClose={() => setToggling(null)}
    onSaved={(deactivated, saved, reason) => {
      record(deactivated ? 'DEACTIVATE' : 'REACTIVATE', toggling, saved, reason)
      notify(deactivated ? `Đã ngưng áp dụng ${toggling.sku}. Lịch sử chứng từ được giữ nguyên.` : `Đã áp dụng lại ${toggling.sku}.`)
      setToggling(null)
      if (mode) closeEditor()
      refresh()
    }} />

  if (catalog && staff && (mode === 'new' || mode?.startsWith('edit-'))) {
    const editing = mode === 'new' ? null : all.find(item => item.sku === mode.slice(5))
    if (mode !== 'new' && !editing) {
      if (!items && !error) return <p role="status">Đang tải mặt hàng…</p>
      return <div className="notice" role="alert">{error?.message || 'Không tìm thấy mặt hàng.'}
        <button className="btn" onClick={closeEditor}>Về danh mục</button>
      </div>
    }
    return <>
      <ItemForm key={mode} item={editing} units={[...new Set(all.map(item => item.unit))]}
        onClose={closeEditor} onToggle={() => setToggling(editing)}
        onSaved={(saved, created, reason) => {
          record(created ? 'CREATE' : 'UPDATE', editing, saved, reason)
          closeEditor()
          notify(created ? `Đã thêm ${saved.sku} · ${saved.name}.` : `Đã cập nhật ${saved.sku}.`)
          refresh()
        }} />
      {statusDialog}
    </>
  }

  return <div className="management-page inventory-page">
    {catalog
      ? <PageHeader title="Danh mục quà lưu niệm" note="BM01 · Quản lý mã SKU, nhóm hàng, đơn vị tính và ngưỡng tồn">
        {staff && <>
          <button className="btn btn-secondary" onClick={() => { setManagingCategories(true) }}><Icon name="grid" size={18} />Nhóm hàng</button>
          <button className="btn btn-primary" onClick={() => navigate('catalog', 'new')}><Icon name="plus" size={18} />Thêm mặt hàng</button>
        </>}
      </PageHeader>
      : <PageHeader title="Tra cứu tồn kho" note="Tra cứu theo mã SKU, tên và nhóm quà lưu niệm" />}

    {catalog && lastChange && <div className="notice wh-buttons">
      Đã ghi nhận thay đổi cho {lastChange.entityKey}. <PrintItem entry={lastChange}/>
    </div>}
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


    <section className="panel" aria-labelledby="stock-table-title">
      <h2 id="stock-table-title">{catalog ? 'Danh sách mặt hàng' : 'Kết quả tra cứu'}</h2>
      {!catalog && items && <p className="panel-caption">{fmt(rows.length)} mặt hàng · Tồn khả dụng = Tồn thực tế − Tổng lượng giữ chỗ</p>}
      {error && <p className="error-banner" role="alert">{error.message}</p>}
      {!items && !error && <p className="empty-state">Đang tải tồn kho…</p>}
      {items && (rows.length
        ? <div className="table-scroll"><table className="data-table mg-stock-table wh-records">
          <thead><tr>
            <th scope="col">Mã SKU</th><th scope="col">Tên mặt hàng</th><th scope="col">Nhóm</th><th scope="col">ĐVT</th>
            {catalog ? <>
              <th scope="col">Ngưỡng tối thiểu</th><th scope="col">Trạng thái</th>
              {staff && <th scope="col">Thao tác</th>}
            </> : <>
              <th scope="col">Tồn thực tế</th><th scope="col">Giữ chỗ</th><th scope="col">Khả dụng</th>{staff && <><th scope="col">Hàng lỗi</th><th scope="col">Cảnh báo</th></>}
            </>}
          </tr></thead>
          <tbody>{rows.map(item => <tr key={item.sku}>
            <td data-label="Mã SKU" className="code">{item.sku}</td>
            <td data-label="Tên mặt hàng">{item.name}</td>
            <td data-label="Nhóm">{item.category}</td>
            <td data-label="ĐVT">{item.unit}</td>
            {catalog ? <>
              <td data-label="Ngưỡng tối thiểu">{fmt(item.minimumStock)}</td>
              <td data-label="Trạng thái">{item.isActive === false ? <span className="badge">Ngưng áp dụng</span> : <span className="badge ok">Đang áp dụng</span>}</td>
              {staff && <td className="mg-row-actions">
                {role === 'MANAGER' && <button className="table-link" onClick={() => navigate('audit','sku-' + item.sku)}>Lịch sử / In</button>}
                <button className="table-link" onClick={() => navigate('catalog', 'edit-' + item.sku)}>Sửa</button>
                {role === 'MANAGER' && <button className="table-link" onClick={() => setToggling(item)}>
                  {item.isActive === false ? 'Áp dụng lại' : 'Ngưng'}
                </button>}
                {role === 'MANAGER' && <button type="button" className="table-link mg-text-danger" onClick={() => setDeleting(item)}>Xóa</button>}
              </td>}
            </> : <>
              <td data-label="Tồn thực tế">{fmt(item.onHand)}</td>
              <td data-label="Giữ chỗ">{fmt(item.reserved)}</td>
              <td data-label="Khả dụng" className={item.available <= 0 ? 'mg-text-danger' : ''}>{fmt(item.available)}</td>
              {staff && <td data-label="Hàng lỗi">{fmt(item.damaged)}</td>}
              {staff && <td data-label="Cảnh báo">{item.isActive === false ? <span className="badge">Ngưng áp dụng</span>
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

    {role === 'MANAGER' && deleting && <DeleteItemDialog item={deleting} onClose={() => setDeleting(null)}
      onSaved={archived => {
        notify(archived ? 'Đã ngưng áp dụng ' + deleting.sku + ' để giữ lịch sử kho.' : 'Đã xóa mặt hàng ' + deleting.sku + '.')
        setDeleting(null)
        refresh()
      }} />}

    {managingCategories && <CategoryManager onClose={() => setManagingCategories(false)} onSaved={refresh} />}

    {statusDialog}
  </div>
}
