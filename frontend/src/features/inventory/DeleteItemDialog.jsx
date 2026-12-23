import { useState } from 'react'
import Modal from '../../Modal.jsx'
import { deleteItem } from './itemApi.js'

export default function DeleteItemDialog({ item, onClose, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function confirm() {
    if (busy) return
    setBusy(true)
    try {
      onSaved(await deleteItem(item.sku))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return <Modal title={'Xóa mặt hàng ' + item.sku} onClose={() => { if (!busy) onClose() }}>
    <div className="item-form">
      <p><strong>{item.name}</strong> sẽ bị xóa vĩnh viễn nếu chưa phát sinh giao dịch và không còn tồn.</p>
      <p className="notice warning">Nếu mặt hàng đã có tồn hoặc lịch sử, hệ thống sẽ ngưng áp dụng và giữ lại chứng từ.</p>
      {error && <p className="error-banner" role="alert">{error}</p>}
      <div className="request-actions">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Hủy</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={confirm}>{busy ? 'Đang xử lý…' : 'Xác nhận xóa'}</button>
      </div>
    </div>
  </Modal>
}
