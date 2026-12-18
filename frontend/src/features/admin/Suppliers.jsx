import { usePrintPreview } from '../../useActionFeedback.js'
import { useEffect, useState } from 'react'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import { listReceipts } from '../receipts/receiptApi.js'
import { supplierRows } from './managerStats.js'
import '../requests/requests.css'
import './admin.css'

// Quản lý kho · 05 · Nhà cung cấp: danh sách bên trái, thông tin đối tác bên phải.
// shortcut: máy chủ chưa có danh mục nhà cung cấp; danh sách dựng từ tên NCC trên phiếu nhập và các nút ghi bị khóa, mở khi có API /suppliers.
export default function Suppliers() {
  const printPreview = usePrintPreview()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    listReceipts(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(receipts => { if (!controller.signal.aborted) setRows(supplierRows(receipts)) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [])

  const text = search.trim().toLowerCase()
  const shown = (rows ?? []).filter(row => (row.code + ' ' + row.name).toLowerCase().includes(text))
  const supplier = rows?.find(row => row.code === selected) ?? shown[0]

  return <div className="document-page">
    <PageHeader title="Nhà cung cấp" note={rows ? `${rows.length} nhà cung cấp trong danh sách` : 'Đang tải danh sách…'}>
      <button className="btn btn-secondary" onClick={printPreview}><Icon name="report" size={18} />In danh sách</button>
      <button className="btn btn-primary" disabled aria-describedby="supplier-unsupported"><Icon name="plus" size={18} />Thêm nhà cung cấp</button>
    </PageHeader>
    <p className="notice warning" id="supplier-unsupported">Máy chủ chưa lưu hồ sơ nhà cung cấp. Danh sách lấy từ tên nhà cung cấp trên phiếu nhập; chưa thêm, sửa hay xóa được.</p>
    {error && <p className="error-banner" role="alert">{error}</p>}

    <div className="request-split">
      <section className="panel request-picker" aria-label="Danh sách nhà cung cấp">
        <label className="search-pill"><Icon name="search" size={18} /><span className="sr-only">Tìm nhà cung cấp</span>
          <input type="search" placeholder="Tìm theo tên, mã hoặc điện thoại" value={search} onChange={e => setSearch(e.target.value)} /></label>
        {!rows && !error && <p className="empty-state">Đang tải…</p>}
        {rows && !shown.length && <p className="empty-state">{rows.length ? 'Không có nhà cung cấp phù hợp.' : 'Chưa có phiếu nhập nào ghi nhà cung cấp.'}</p>}
        <ul>{shown.map(row => <li key={row.code}>
          <button className={'request-card' + (row === supplier ? ' selected' : '')} aria-current={row === supplier || undefined} onClick={() => setSelected(row.code)}>
            <span className="doc-icon receipt"><Icon name="warehouse" size={18} /></span>
            <span className="request-card-main"><b>{row.name}</b><small>{row.code}</small></span>
            <span className="request-card-side"><small>{row.receipts} phiếu nhập</small></span>
          </button>
        </li>)}</ul>
      </section>

      {supplier ? <section className="panel request-info" aria-labelledby="supplier-title">
        <div className="panel-heading"><h2 id="supplier-title">Thông tin đối tác</h2><span className="badge ok">Đang hợp tác</span></div>
        <fieldset className="unstyled form-grid two" disabled>
          <label className="field">Tên nhà cung cấp<input value={supplier.name} readOnly /></label>
          <label className="field">Mã nhà cung cấp<input value={supplier.code} readOnly /></label>
          <label className="field">Điện thoại<input placeholder="Chưa có dữ liệu" /></label>
          <label className="field">Email<input type="email" placeholder="Chưa có dữ liệu" /></label>
          <label className="field span-2">Địa chỉ<input placeholder="Chưa có dữ liệu" /></label>
        </fieldset>
        <p className="muted">Lần nhập gần nhất: {supplier.lastDate} · {supplier.receipts} phiếu nhập</p>
        <div className="request-info-actions">
          <button className="btn btn-secondary danger-text" disabled aria-describedby="supplier-unsupported">Xóa</button>
          <button className="btn btn-primary" disabled aria-describedby="supplier-unsupported"><Icon name="save" size={18} />Lưu thay đổi</button>
        </div>
      </section> : rows && <section className="panel"><h2>Thông tin đối tác</h2><p className="empty-state">Chọn một nhà cung cấp để xem thông tin.</p></section>}
    </div>
  </div>
}
