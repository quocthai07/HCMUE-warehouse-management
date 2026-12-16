import { useEffect, useState } from 'react'
import { listInventory } from '../requests/requestApi.js'
import { createReceipt, receiptLineProblem } from './receiptApi.js'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'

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

  const totals = lines.reduce((sum, line) => ({
    ok: sum.ok + (Number(line.acceptedQuantity) || 0),
    bad: sum.bad + (Number(line.damagedQuantity) || 0),
  }), { ok: 0, bad: 0 })
  const itemBySku = Object.fromEntries((items ?? []).map(item => [item.sku, item]))

  return <form className="document-page" onSubmit={submit} noValidate>
    <PageHeader title="Lập phiếu nhập kho" note="BM04 · Kiểm nhận hàng từ nhà cung cấp">
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>Hủy</button>
      <button type="submit" className="btn btn-primary" disabled={busy || !items}><Icon name="upload" size={18} />{busy ? 'Đang lưu…' : 'Trình duyệt'}</button>
    </PageHeader>

    <section className="panel">
      <h2>Thông tin chứng từ giao hàng</h2>
      <div className="form-grid">
        <label className="field">Mã phiếu nhập<input readOnly value="Tự động cấp khi lập" /></label>
        <label className="field">Nhà cung cấp *
          <input value={supplierName} onChange={e => { setSupplierName(e.target.value); setError('') }} maxLength={120} disabled={busy} required placeholder="Ví dụ: Gốm sứ Minh An" />
        </label>
        <label className="field">Số chứng từ giao *
          <input value={deliveryNote} onChange={e => { setDeliveryNote(e.target.value); setError('') }} maxLength={60} disabled={busy} required placeholder="Ví dụ: PGH-2026-015" />
        </label>
        <label className="field">Vị trí cách ly hàng lỗi{hasDamaged && ' *'}
          <input value={isolationArea} onChange={e => { setIsolationArea(e.target.value); setError('') }} maxLength={120} disabled={busy} required={hasDamaged}
            placeholder={hasDamaged ? 'Bắt buộc vì có hàng lỗi' : 'Chỉ cần khi có hàng lỗi'} />
        </label>
      </div>
    </section>

    <section className="panel">
      <div className="panel-heading">
        <h2>Kết quả kiểm nhận</h2>
        <button type="button" className="btn btn-secondary" disabled={busy || !items?.length} onClick={() => setLines([...lines, blankLine()])}><Icon name="plus" size={18} />Thêm mặt hàng</button>
      </div>
      {!items && <p role="status" className="muted">Đang tải danh mục mặt hàng…</p>}
      <div className="table-scroll">
        <table className="data-table doc-edit-table">
          <thead><tr>
            <th>Mã SKU</th><th>Tên mặt hàng</th><th>Theo CT</th><th>Thực nhận</th><th>Đạt chuẩn</th><th>Lỗi/hỏng</th><th>Chênh lệch</th><th>Thao tác</th>
          </tr></thead>
          <tbody>{lines.map((line, i) => {
            const received = (Number(line.acceptedQuantity) || 0) + (Number(line.damagedQuantity) || 0)
            const diff = received - (Number(line.documentQuantity) || 0)
            const input = (key, label, min) => <td data-label={label}>
              <input className="qty-input" type="number" min={min} step="1" aria-label={label + ' dòng ' + (i + 1)}
                value={line[key]} onChange={editLine(i, key)} disabled={busy} required />
            </td>
            return <tr key={i}>
              <td data-label="Mã SKU">
                <select aria-label={'Mặt hàng dòng ' + (i + 1)} value={line.sku} onChange={editLine(i, 'sku')} disabled={busy || !items} required>
                  <option value="">-- Chọn mã --</option>
                  {items?.map(item => <option key={item.sku} value={item.sku}>{item.sku}</option>)}
                </select>
              </td>
              <td data-label="Tên mặt hàng">{itemBySku[line.sku]?.name ?? '—'}</td>
              {input('documentQuantity', 'Theo CT', 1)}
              <td data-label="Thực nhận">{received}</td>
              {input('acceptedQuantity', 'Đạt chuẩn', 0)}
              {input('damagedQuantity', 'Lỗi/hỏng', 0)}
              <td data-label="Chênh lệch" className={diff ? 'mg-text-danger' : ''}>{diff}</td>
              <td><button type="button" className="table-link" aria-label={'Bỏ dòng ' + (i + 1)} disabled={busy || lines.length === 1}
                onClick={() => setLines(lines.filter((_, j) => j !== i))}>Bỏ</button></td>
            </tr>
          })}</tbody>
        </table>
      </div>
      <label className="field field-below">Lý do chênh lệch / tình trạng lỗi
        <input value={notes} onChange={e => setNotes(e.target.value)} maxLength={500} disabled={busy} placeholder="Ví dụ: 4 ly mẻ miệng, đã chuyển khu cách ly" />
      </label>
      {error && <p className="error-banner receipt-error" role="alert">{error}</p>}
    </section>

    <p className="notice success" role="status">Thực nhận: {totals.ok + totals.bad} = {totals.ok} đạt chuẩn + {totals.bad} lỗi. Chỉ {totals.ok} sản phẩm đạt chuẩn được cộng tồn sau phê duyệt.</p>
  </form>
}
