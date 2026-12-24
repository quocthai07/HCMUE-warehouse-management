import { useEffect, useState } from 'react'
import Modal from '../../Modal.jsx'
import { createItem, itemProblem, listCategories, updateItem } from './itemApi.js'

// Thêm mới khi không có `item`; sửa thì khóa SKU vì SKU là khóa của các chứng từ.
export default function ItemForm({ item, onSaved, onClose }) {
  const creating = !item
  const [form, setForm] = useState(() => ({
    sku: item?.sku ?? '',
    name: item?.name ?? '',
    categoryId: item?.categoryId ? String(item.categoryId) : '',
    unit: item?.unit ?? '',
    specification: item?.specification ?? '',
    minimumStock: item ? String(item.minimumStock) : '0',
    reason: '',
  }))
  const [categories, setCategories] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    listCategories(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) setCategories(data) })
      .catch(err => { if (!controller.signal.aborted) { setCategories([]); setError(err.message) } })
    return () => controller.abort()
  }, [])

  const edit = key => event => { setForm(value => ({ ...value, [key]: event.target.value })); setError('') }

  async function submit(event) {
    event.preventDefault()
    const problem = itemProblem(form, creating)
    if (problem) { setError(problem); return }
    const body = {
      name: form.name.trim(),
      categoryId: Number(form.categoryId),
      unit: form.unit.trim(),
      specification: form.specification.trim() || null,
      minimumStock: Number(form.minimumStock),
      reason: form.reason.trim(),
    }
    setBusy(true)
    try {
      const saved = creating
        ? await createItem({ sku: form.sku.trim().toUpperCase(), ...body })
        : await updateItem(item.sku, body)
      onSaved(saved, creating, body.reason)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return <Modal title={creating ? 'Thêm mặt hàng' : `Sửa mặt hàng ${item.sku}`} onClose={onClose}>
    <form className="item-form" onSubmit={submit} noValidate>
      <div className="form-grid">
        <label className="field">Mã SKU
          <input value={form.sku} onChange={edit('sku')} maxLength={32} disabled={!creating || busy} required placeholder="Ví dụ: BINH-NUOC" />
          {creating && <small>Không đổi được sau khi tạo.</small>}
        </label>
        <label className="field">Tên mặt hàng
          <input value={form.name} onChange={edit('name')} maxLength={120} disabled={busy} required />
        </label>
        <label className="field">Nhóm mặt hàng
          <select value={form.categoryId} onChange={edit('categoryId')} disabled={busy || !categories} required>
            <option value="">{categories ? '-- Chọn nhóm --' : 'Đang tải nhóm…'}</option>
            {categories?.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        <label className="field">Đơn vị tính
          <input value={form.unit} onChange={edit('unit')} maxLength={20} disabled={busy} required placeholder="Cái, Quyển…" />
        </label>
        <label className="field">Ngưỡng cảnh báo
          <input type="number" min="0" step="1" value={form.minimumStock} onChange={edit('minimumStock')} disabled={busy} required />
          <small>Cảnh báo khi tồn thực tế ≤ ngưỡng.</small>
        </label>
        <label className="field">Quy cách (không bắt buộc)
          <input value={form.specification} onChange={edit('specification')} maxLength={250} disabled={busy} />
        </label>
        <label className="field span-2">Lý do {creating ? 'thêm' : 'sửa'}
          <input value={form.reason} onChange={edit('reason')} maxLength={250} disabled={busy} required />
        </label>
      </div>
      {creating && <p className="muted">Mặt hàng mới có tồn bằng 0. Tồn chỉ tăng khi phiếu nhập kho được quản lý duyệt.</p>}
      {error && <p className="error-banner" role="alert">{error}</p>}
      <div className="request-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Hủy</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu mặt hàng'}</button>
      </div>
    </form>
  </Modal>
}
