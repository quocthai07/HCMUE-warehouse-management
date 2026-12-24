import { useEffect, useState } from 'react'
import Modal from '../../Modal.jsx'
import PageHeader from '../../PageHeader.jsx'
import { createItem, itemDetailsProblem, itemProblem, listCategories, updateItem } from './itemApi.js'

function itemFields(item) {
  return {
    sku: item?.sku ?? '', name: item?.name ?? '', categoryId: String(item?.categoryId ?? ''),
    unit: item?.unit ?? '', specification: item?.specification ?? '', minimumStock: String(item?.minimumStock ?? 0),
  }
}

export default function ItemForm({ item, units, onSaved, onClose, onToggle }) {
  const creating = !item
  const [form, setForm] = useState(() => itemFields(item))
  const [categories, setCategories] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [reason, setReason] = useState('')
  const original = itemFields(item)
  const dirty = Object.keys(original).some(key => form[key] !== original[key])
  const active = item?.isActive !== false
  const toggleLabel = active ? 'Ngưng áp dụng' : 'Áp dụng lại'
  const saveLabel = creating ? 'Lưu mặt hàng' : 'Lưu thay đổi'

  useEffect(() => {
    const controller = new AbortController()
    listCategories(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) setCategories(data) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [])

  const field = key => ({
    value: form[key],
    onChange: event => { setForm({ ...form, [key]: event.target.value }); setError('') },
  })

  function confirm(event) {
    event.preventDefault()
    const problem = itemDetailsProblem(form, creating)
    setError(problem)
    if (!problem) setConfirming(true)
  }

  // BM01 lưu lý do vào nhật ký. Đổi trạng thái là một giao dịch riêng.
  function toggle() {
    if (dirty) { setError('Hãy lưu hoặc hoàn tác thay đổi trước khi đổi trạng thái.'); return }
    onToggle()
  }

  async function submit(event) {
    event.preventDefault()
    const problem = itemProblem({ ...form, reason }, creating)
    if (problem) { setError(problem); return }
    const body = {
      name: form.name.trim(), categoryId: Number(form.categoryId), unit: form.unit.trim(),
      specification: form.specification.trim() || null, minimumStock: Number(form.minimumStock), reason: reason.trim(),
    }
    setBusy(true)
    setError('')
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

  function cancelConfirm() {
    if (!busy) { setConfirming(false); setError('') }
  }

  return <>
    <form className="management-page inventory-page item-form" onSubmit={confirm} noValidate>
      <PageHeader title={creating ? 'Thêm mặt hàng' : 'Cập nhật mặt hàng'}
        note={'BM01 · ' + (creating ? 'Tạo mã SKU mới trong danh mục quà lưu niệm' : item.sku)}>
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Hủy</button>
        <button type="submit" className="btn btn-primary" disabled={busy || !categories}>
          <img alt="" src="/warehouse/material/save.svg" />{saveLabel}
        </button>
      </PageHeader>
      <section className="panel">
        <h2>Thông tin mặt hàng</h2>
        <div className="form-grid">
          <label className="field">Mã SKU *
            <input {...field('sku')} disabled={!creating} required maxLength={32} placeholder="VD: SO-HCMUE-02" />
          </label>
          <label className="field span-2">Tên mặt hàng *
            <input {...field('name')} maxLength={120} required placeholder="Nhập tên quà lưu niệm..." />
          </label>
          <label className="field">Nhóm hàng *
            <select {...field('categoryId')} disabled={!categories} required>
              <option value="">{categories ? 'Chọn nhóm hàng' : 'Đang tải nhóm…'}</option>
              {categories?.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          <label className="field">Đơn vị tính *
            <input {...field('unit')} list="item-units" required maxLength={20} placeholder="Chọn đơn vị tính" />
            <datalist id="item-units">{units.map(unit => <option value={unit} key={unit}/>)}</datalist>
          </label>
          <label className="field">Ngưỡng tối thiểu *
            <input type="number" min="0" step="1" {...field('minimumStock')} required placeholder="Nhập số lượng" />
          </label>
          <label className="field span-2">Quy cách
            <input {...field('specification')} maxLength={250} placeholder="Nhập quy cách..." />
          </label>
          <label className="field">Trạng thái
            {creating ? <input value="Đang áp dụng" readOnly /> :
              <select value={active ? 'active' : 'inactive'} onChange={toggle}>
                <option value="active">Đang áp dụng</option><option value="inactive">Ngưng áp dụng</option>
              </select>}
          </label>
        </div>
        {error && !confirming && <p className="error-banner" role="alert">{error}</p>}
        {!creating && <button type="button" className={'btn item-status ' + (active ? 'btn-danger' : 'btn-secondary')} onClick={toggle}>
          {active && <img alt="" src="/warehouse/material/stop.svg" />}{toggleLabel}
        </button>}
      </section>
      <p className="notice">{creating ? 'Mã SKU phải duy nhất. Số tồn chỉ thay đổi thông qua chứng từ kho hợp lệ.'
        : 'Mặt hàng đã có giao dịch không được xóa. Ngưng áp dụng vẫn giữ nguyên lịch sử chứng từ.'}</p>
    </form>
    {confirming && <Modal title={saveLabel} onClose={cancelConfirm} busy={busy}>
      <form className="item-form" onSubmit={submit} noValidate>
        <p>{form.sku.trim().toUpperCase()} · {form.name}</p>
        <label className="field">Lý do {creating ? 'thêm' : 'sửa'} *
          <input value={reason} onChange={event => { setReason(event.target.value); setError('') }} maxLength={250} disabled={busy} required />
        </label>
        {error && <p className="error-banner" role="alert">{error}</p>}
        <div className="request-actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={cancelConfirm}>Quay lại</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Xác nhận lưu'}</button>
        </div>
      </form>
    </Modal>}
  </>
}
