import { useState } from 'react'
import Modal from '../../Modal.jsx'
import { deactivateItem, reactivateItem } from './itemApi.js'

// BM01: ngưng hoặc áp dụng lại đều phải ghi lý do.
export default function ItemStatusDialog({ item, onClose, onSaved }) {
  const deactivating = item.isActive !== false
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    if (!reason.trim()) { setError('Vui lòng nhập lý do.'); return }
    setBusy(true)
    try {
      const saved = await (deactivating ? deactivateItem : reactivateItem)(item.sku, reason.trim())
      onSaved(deactivating, saved, reason.trim())
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return <Modal title={`${deactivating ? 'Ngưng áp dụng' : 'Áp dụng lại'} ${item.sku}`} onClose={onClose}>
    <form className="item-form" onSubmit={submit} noValidate>
      <p className="muted">{deactivating
        ? `${item.name} sẽ không còn chọn được khi lập phiếu mới. Chứng từ cũ được giữ nguyên.`
        : `${item.name} sẽ chọn được trở lại khi lập phiếu mới.`}</p>
      <div className="form-grid">
        <label className="field span-2">Lý do
          <input value={reason} onChange={event => { setReason(event.target.value); setError('') }} maxLength={250} disabled={busy} required />
        </label>
      </div>
      {error && <p className="error-banner" role="alert">{error}</p>}
      <div className="request-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Hủy</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Đang lưu…' : deactivating ? 'Ngưng áp dụng' : 'Áp dụng lại'}</button>
      </div>
    </form>
  </Modal>
}
