import { useEffect, useState } from 'react'
import { listInventory } from '../requests/requestApi.js'
import { createReceipt, receiptLineProblem } from './receiptApi.js'

const blankLine = () => ({ sku: '', documentQuantity: '', acceptedQuantity: '', damagedQuantity: '0' })

export default function ReceiptForm({ onCreated, onCancel }) {
  const [items, setItems] = useState(null)
  const [supplierName, setSupplierName] = useState('')
  const [deliveryNote, setDeliveryNote] = useState('')
  const [isolationArea, setIsolationArea] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState([blankLine()])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    // listInventory đã bỏ mặt hàng ngưng áp dụng.
    listInventory(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) setItems(data) })
      .catch(err => { if (!controller.signal.aborted) { setItems([]); setError(err.message) } })
    return () => controller.abort()
  }, [])

  const editLine = (index, key) => event => {
    setLines(lines.map((line, i) => (i === index ? { ...line, [key]: event.target.value } : line)))
    setError('')
  }
  const hasDamaged = lines.some(line => Number(line.damagedQuantity) > 0)

  async function submit(event) {
    event.preventDefault()
    if (!supplierName.trim() || !deliveryNote.trim()) { setError('Vui lòng nhập nhà cung cấp và số chứng từ giao hàng.'); return }
    const seen = new Set()
    for (const line of lines) {
      const problem = receiptLineProblem(line) || (seen.has(line.sku) ? `Mã hàng ${line.sku} bị trùng trong phiếu.` : '')
      if (problem) { setError(problem); return }
      seen.add(line.sku)
    }
    if (hasDamaged && !isolationArea.trim()) { setError('Có hàng lỗi thì phải ghi khu cách ly.'); return }
    setBusy(true)
    try {
      onCreated(await createReceipt({
        supplierName: supplierName.trim(),
        deliveryNote: deliveryNote.trim(),
        isolationArea: isolationArea.trim() || null,
        notes: notes.trim() || null,
        lines: lines.map(line => ({
          sku: line.sku,
          documentQuantity: Number(line.documentQuantity),
          acceptedQuantity: Number(line.acceptedQuantity),
          damagedQuantity: Number(line.damagedQuantity),
        })),
      }))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return <form className="document-page" onSubmit={submit} noValidate>
    <section className="panel request-panel">
      <div className="panel-heading"><h2>Thông tin phiếu nhập kho</h2></div>
      <div className="form-grid">
        <label className="field">Nhà cung cấp
          <input value={supplierName} onChange={e => { setSupplierName(e.target.value); setError('') }} maxLength={120} disabled={busy} required />
        </label>
        <label className="field">Số chứng từ giao hàng
          <input value={deliveryNote} onChange={e => { setDeliveryNote(e.target.value); setError('') }} maxLength={60} disabled={busy} required placeholder="Ví dụ: PGH-2026-015" />
        </label>
        <label className="field">Khu cách ly hàng lỗi
          <input value={isolationArea} onChange={e => { setIsolationArea(e.target.value); setError('') }} maxLength={120} disabled={busy} required={hasDamaged} />
          <small>{hasDamaged ? 'Bắt buộc vì phiếu có hàng lỗi.' : 'Chỉ cần khi có hàng lỗi.'}</small>
        </label>
        <label className="field">Ghi chú
          <input value={notes} onChange={e => setNotes(e.target.value)} maxLength={500} disabled={busy} />
        </label>
      </div>
    </section>

    <section className="panel request-panel">
      <div className="panel-heading">
        <h2>Đối chiếu chứng từ</h2>
        <button type="button" className="btn btn-secondary" disabled={busy || !items?.length} onClick={() => setLines([...lines, blankLine()])}>+ Thêm dòng hàng</button>
      </div>
      {!items && <p role="status" className="muted">Đang tải danh mục mặt hàng…</p>}
      <div className="table-scroll">
        <table className="data-table doc-edit-table">
          <thead><tr>
            <th>Mặt hàng</th><th>Theo chứng từ</th><th>Đạt chuẩn</th><th>Lỗi</th>
            <th className="doc-number">Thực nhận</th><th className="doc-number">Thiếu</th><th aria-label="Xóa dòng" />
          </tr></thead>
          <tbody>{lines.map((line, i) => {
            const received = (Number(line.acceptedQuantity) || 0) + (Number(line.damagedQuantity) || 0)
            const short = (Number(line.documentQuantity) || 0) - received
            return <tr key={i}>
              <td data-label="Mặt hàng">
                <select aria-label={'Mặt hàng dòng ' + (i + 1)} value={line.sku} onChange={editLine(i, 'sku')} disabled={busy || !items} required>
                  <option value="">-- Chọn mặt hàng --</option>
                  {items?.map(item => <option key={item.sku} value={item.sku}>{item.sku} · {item.name} ({item.unit})</option>)}
                </select>
              </td>
              {['documentQuantity', 'acceptedQuantity', 'damagedQuantity'].map((key, k) =>
                <td key={key} data-label={['Theo chứng từ', 'Đạt chuẩn', 'Lỗi'][k]}>
                  <input type="number" min={key === 'documentQuantity' ? 1 : 0} step="1" aria-label={['Theo chứng từ', 'Đạt chuẩn', 'Lỗi'][k] + ' dòng ' + (i + 1)}
                    value={line[key]} onChange={editLine(i, key)} disabled={busy} required />
                </td>)}
              <td data-label="Thực nhận" className="doc-number">{received}</td>
              <td data-label="Thiếu" className={'doc-number' + (short < 0 ? ' mg-text-danger' : '')}>{short}</td>
              <td><button type="button" className="doc-remove" aria-label={'Xóa dòng ' + (i + 1)} disabled={busy || lines.length === 1}
                onClick={() => setLines(lines.filter((_, j) => j !== i))}>Xóa</button></td>
            </tr>
          })}</tbody>
        </table>
      </div>
      <p className="muted">Thực nhận = Đạt chuẩn + Lỗi. Tồn kho chỉ cộng số đạt chuẩn khi quản lý duyệt phiếu; hàng lỗi được ghi riêng ở khu cách ly.</p>
      {error && <p className="error-banner" role="alert">{error}</p>}
      <div className="request-actions">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>Hủy</button>
        <button type="submit" className="btn btn-primary" disabled={busy || !items}>{busy ? 'Đang lưu…' : 'Lập phiếu nhập'}</button>
      </div>
    </section>
  </form>
}
