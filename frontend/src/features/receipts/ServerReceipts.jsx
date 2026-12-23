import { useEffect, useState } from 'react'
import { useActionFeedback } from '../../useActionFeedback.js'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import { documentId } from '../requests/requestFormat.js'
import '../requests/requests.css'
import ReceiptDetail from './ReceiptDetail.jsx'
import ReceiptForm from './ReceiptForm.jsx'
import { RECEIPT_STATUS_LABELS, listReceipts } from './receiptApi.js'

const sum = (receipt, key) => receipt.lines.reduce((total, line) => total + line[key], 0)

// #receipts: danh sách, #receipts/new: thủ kho lập phiếu, #receipts/{id}: chi tiết.
export default function ServerReceipts({ role, mode, navigate }) {
  const [receipts, setReceipts] = useState(null)
  const [error, setError] = useState('')
  const notify = useActionFeedback()
  const [reload, setReload] = useState(0)
  const [filters, setFilters] = useState({ search: '', supplier: '', status: '' })
  const creating = mode === 'new' && role === 'CLERK'
  const selectedId = /^[1-9]\d{0,17}$/.test(mode ?? '') ? mode : null
  const listing = !creating && !selectedId

  useEffect(() => {
    if (!listing) return
    const controller = new AbortController()
    listReceipts(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) { setReceipts(data); setError('') } })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [listing, reload])

  if (creating) {
    return <ReceiptForm onCancel={() => navigate('receipts')}
      onCreated={created => {
        notify(`Đã lập phiếu nhập ${created.code}. Đang chờ quản lý kho duyệt.`)
        navigate('receipts', documentId(created.code, 'PN'))
      }} />
  }
  if (selectedId) {
    return <div className="document-page">
      <ReceiptDetail key={selectedId} receiptId={selectedId} role={role}
        onBack={() => navigate('receipts')} onUpdated={() => setReload(v => v + 1)} />
    </div>
  }

  const suppliers = [...new Set((receipts ?? []).map(receipt => receipt.supplierName))].sort((a, b) => a.localeCompare(b, 'vi'))
  const keyword = filters.search.trim().toLowerCase()
  const shown = (receipts ?? []).filter(receipt =>
    (!keyword || `${receipt.code} ${receipt.deliveryNote} ${receipt.supplierName}`.toLowerCase().includes(keyword))
    && (!filters.supplier || receipt.supplierName === filters.supplier)
    && (!filters.status || receipt.status === filters.status))

  function applyFilters(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setFilters({ search: form.get('search'), supplier: form.get('supplier'), status: form.get('status') })
    setReload(v => v + 1) // Lọc cũng đọc lại trạng thái phiếu mới nhất.
  }

  return <div className="document-page">
    <PageHeader title="Nhập hàng" note="Theo dõi kết quả kiểm nhận và trạng thái chứng từ">
      {(role === 'CLERK' || role === 'MANAGER') && <button type="button" className="btn btn-primary" onClick={() => navigate('receipts', 'new')}><Icon name="plus" size={18} />{role === 'CLERK' ? 'Tạo phiếu nhập' : 'Dự tính nhập'}</button>}
    </PageHeader>

    <section className="panel">
      <h2>Bộ lọc</h2>
      <form className="filter-bar" onSubmit={applyFilters}>
        <label className="field">Tìm kiếm<input type="search" name="search" placeholder="Mã phiếu nhập hoặc số chứng từ..." /></label>
        <label className="field">Nhà cung cấp
          <select name="supplier"><option value="">Tất cả</option>{suppliers.map(name => <option key={name}>{name}</option>)}</select>
        </label>
        <label className="field">Trạng thái
          <select name="status"><option value="">Tất cả</option>
            {Object.entries(RECEIPT_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button className="btn btn-primary">Lọc</button>
      </form>
    </section>

    <section className="panel">
      <h2>Danh sách phiếu nhập</h2>
      {error && <p className="error-banner" role="alert">{error}</p>}
      {!receipts && !error && <p role="status" className="empty-state">Đang tải phiếu nhập…</p>}
      {receipts && (shown.length === 0
        ? <p className="empty-state">{receipts.length ? 'Không có phiếu nhập phù hợp bộ lọc.' : 'Chưa có phiếu nhập kho nào.'}</p>
        : <div className="table-scroll"><table className="data-table">
          <thead><tr><th>Mã phiếu</th><th>Nhà cung cấp</th><th>Thực nhận</th><th>Đạt chuẩn</th><th>Lỗi/hỏng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>{shown.map(receipt => {
            const id = documentId(receipt.code, 'PN')
            return <tr key={id}>
              <td className="code">{receipt.code}</td>
              <td>{receipt.supplierName}</td>
              <td>{sum(receipt, 'acceptedQuantity') + sum(receipt, 'damagedQuantity')}</td>
              <td>{sum(receipt, 'acceptedQuantity')}</td>
              <td>{sum(receipt, 'damagedQuantity')}</td>
              <td><span className={'badge ' + receipt.status.toLowerCase()}>{RECEIPT_STATUS_LABELS[receipt.status]}</span></td>
              <td><button type="button" className="table-link" onClick={() => navigate('receipts', id)}>
                {role === 'MANAGER' && receipt.status === 'PENDING' ? 'Duyệt phiếu'
                  : role === 'CLERK' && receipt.status === 'NEEDS_INFO' ? 'Bổ sung' : 'Chi tiết'}
              </button></td>
            </tr>
          })}</tbody>
        </table></div>)}
      <p className="table-footnote">Số đạt chuẩn chỉ được ghi tăng tồn khi phiếu nhập được duyệt.</p>
    </section>
  </div>
}
