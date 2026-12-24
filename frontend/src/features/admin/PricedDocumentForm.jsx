import { useEffect, useState } from 'react'
import { readInventory } from '../../api.js'
import { usePrintPreview } from '../../useActionFeedback.js'
import { listSuppliers } from '../receipts/receiptApi.js'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import './admin.css'

const fmt = number => Number(number || 0).toLocaleString('vi-VN')
const todayText = () => new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' })
const blankLine = () => ({ sku: '', quantity: 1, price: 0 })
const COPY = {
  receipt: {
    page: 'Nhập hàng', title: 'Dự tính giá trị nhập kho', info: 'Thông tin phiếu nhập', code: 'Mã phiếu nhập', date: 'Ngày nhập',
    party: 'Nhà cung cấp', note: 'Diễn giải', lines: 'Chi tiết hàng nhập', total: 'Tổng giá trị phiếu nhập',
  },
  issue: {
    page: 'Xuất hàng', title: 'Dự tính giá trị xuất kho', info: 'Thông tin phiếu xuất', code: 'Mã phiếu xuất', date: 'Ngày xuất',
    party: 'Khách hàng / Đơn vị nhận', note: 'Người nhận / Diễn giải', lines: 'Chi tiết hàng xuất', total: 'Tổng giá trị phiếu xuất',
  },
}

// Quản lý kho · 03 Nhập hàng / 04 Xuất hàng: phiếu có đơn giá theo bản thiết kế.
export default function PricedDocumentForm({ type, user, onBack }) {
  const copy = COPY[type]
  const print = usePrintPreview()
  const [suppliers, setSuppliers] = useState([])
  const [items, setItems] = useState([])
  const [error, setError] = useState('')
  const [draft, setDraft] = useState(() => ({ party: '', note: '', lines: [blankLine()] }))

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    Promise.all([readInventory(signal), type === 'receipt' ? listSuppliers(signal) : []])
      .then(([data, partners]) => {
        if (controller.signal.aborted) return
        setItems(data.filter(item => item.isActive !== false))
        setSuppliers(partners.filter(row => row.isActive))
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [type])

  const reset = () => setDraft({ party: '', note: '', lines: [blankLine()] })
  const setLine = (index, patch) => setDraft(current => ({ ...current, lines: current.lines.map((line, i) => i === index ? { ...line, ...patch } : line) }))
  const units = draft.lines.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0)
  const value = draft.lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.price) || 0), 0)

  return <form className="document-page priced-form" onSubmit={event => event.preventDefault()}>
    <PageHeader title={copy.page} note={copy.title}>
      <button type="button" className="btn btn-secondary" onClick={reset}><Icon name="plus" size={18} />Phiếu mới</button>
      <button type="button" className="btn btn-secondary" onClick={print}><Icon name="report" size={18} />In bản dự tính</button>
      <button type="button" className="btn btn-primary" onClick={onBack}><Icon name="approve" size={18} />Xét duyệt phiếu</button>
    </PageHeader>

    <p className="notice warning" id="priced-unsupported">Bản dự tính chỉ dùng để tính giá và in. Thủ kho lập chứng từ chính thức để quản lý xét duyệt.</p>
    {error && <p className="error-banner" role="alert">{error}</p>}

    <section className="panel">
      <h2>{copy.info}</h2>
      <div className="form-grid">
        <label className="field">{copy.code}<input readOnly value="Bản dự tính" /></label>
        <label className="field">{copy.date}<input readOnly value={todayText()} /></label>
        <label className="field">Nhân viên lập<input readOnly value={user.username} /></label>
        <label className="field">{copy.party}
          {type === 'receipt'
            ? <select value={draft.party} onChange={e => setDraft({ ...draft, party: e.target.value })}>
              <option value="">Chọn nhà cung cấp</option>
              {suppliers.map(row => <option key={row.id} value={row.id}>{row.name} · {row.code}</option>)}
            </select>
            : <input value={draft.party} onChange={e => setDraft({ ...draft, party: e.target.value })} />}
        </label>
        <label className="field span-2">{copy.note}<input value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} /></label>
      </div>
    </section>

    <section className="panel">
      <div className="panel-heading"><h2>{copy.lines}</h2>
        <button type="button" className="btn btn-secondary" onClick={() => setDraft({ ...draft, lines: [...draft.lines, blankLine()] })}><Icon name="plus" size={18} />Thêm dòng hàng</button>
      </div>
      <div className="table-scroll"><table className="data-table priced-table">
        <thead><tr><th>Mặt hàng</th><th>ĐVT</th><th>Số lượng</th><th>Đơn giá (đ)</th><th>Thành tiền (đ)</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>{draft.lines.map((line, index) => {
          const item = items.find(entry => entry.sku === line.sku)
          return <tr key={index}>
            <td><select aria-label={`Mặt hàng dòng ${index + 1}`} value={line.sku} onChange={e => setLine(index, { sku: e.target.value })}>
              <option value="">Chọn mặt hàng</option>
              {items.map(entry => <option key={entry.sku} value={entry.sku}>{entry.name} · {entry.sku}</option>)}
            </select></td>
            <td>{item?.unit ?? '—'}</td>
            <td><input className="qty-input" type="number" min="1" aria-label={`Số lượng dòng ${index + 1}`} value={line.quantity} onChange={e => setLine(index, { quantity: e.target.value })} /></td>
            <td><input className="qty-input" type="number" min="0" step="1000" aria-label={`Đơn giá dòng ${index + 1}`} value={line.price} onChange={e => setLine(index, { price: e.target.value })} /></td>
            <td className="code">{fmt((Number(line.quantity) || 0) * (Number(line.price) || 0))}</td>
            <td><button type="button" className="table-link" disabled={draft.lines.length === 1}
              onClick={() => setDraft({ ...draft, lines: draft.lines.filter((_, i) => i !== index) })}>Bỏ</button></td>
          </tr>
        })}</tbody>
      </table></div>
      <div className="priced-summary">
        <span className="muted">{draft.lines.length} dòng hàng · {fmt(units)} sản phẩm</span>
        <div><span>{copy.total}</span><strong>{fmt(value)} đ</strong></div>
      </div>
      <div><button type="button" className="btn btn-secondary" onClick={reset}>Hủy thay đổi</button></div>
    </section>
  </form>
}
