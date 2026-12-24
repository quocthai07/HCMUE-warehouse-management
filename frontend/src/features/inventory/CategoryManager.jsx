import { useEffect, useState } from 'react'
import Modal from '../../Modal.jsx'
import { createCategory, listCategories, updateCategory } from './itemApi.js'

const blank = { id: null, name: '', description: '' }
const byName = list => [...list].sort((a, b) => a.name.localeCompare(b.name, 'vi'))

// BM01 · nhóm hàng: danh sách nhóm và form thêm/sửa trong cùng hộp thoại.
export default function CategoryManager({ onClose, onSaved }) {
  const [categories, setCategories] = useState(null)
  const [form, setForm] = useState(blank)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    listCategories(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) setCategories(byName(data)) })
      .catch(err => { if (!controller.signal.aborted) { setCategories([]); setError(err.message) } })
    return () => controller.abort()
  }, [])

  const edit = key => event => { setForm(value => ({ ...value, [key]: event.target.value })); setError('') }

  async function submit(event) {
    event.preventDefault()
    const name = form.name.trim()
    if (!name) { setError('Vui lòng nhập tên nhóm.'); return }
    const body = { name, description: form.description.trim() || null }
    setBusy(true); setNotice('')
    try {
      const saved = form.id ? await updateCategory(form.id, body) : await createCategory(body)
      setCategories(list => byName([...list.filter(category => category.id !== saved.id), saved]))
      setNotice(form.id ? `Đã cập nhật nhóm ${saved.name}.` : `Đã thêm nhóm ${saved.name}.`)
      setForm(blank)
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return <Modal title="Nhóm hàng" onClose={onClose}>
    {notice && <p className="notice success" role="status">{notice}</p>}
    {!categories ? <p className="empty-state">Đang tải nhóm hàng…</p>
      : categories.length ? <div className="table-scroll"><table className="data-table">
        <thead><tr><th scope="col">Tên nhóm</th><th scope="col">Mô tả</th><th scope="col">Thao tác</th></tr></thead>
        <tbody>{categories.map(category => <tr key={category.id}>
          <td>{category.name}</td><td>{category.description ?? '—'}</td>
          <td><button type="button" className="table-link" disabled={busy}
            onClick={() => { setForm({ id: category.id, name: category.name, description: category.description ?? '' }); setError(''); setNotice('') }}>Sửa</button></td>
        </tr>)}</tbody>
      </table></div>
      : <p className="empty-state">Chưa có nhóm hàng nào.</p>}

    <form className="item-form" onSubmit={submit} noValidate>
      <h3>{form.id ? `Sửa nhóm ${categories?.find(category => category.id === form.id)?.name ?? ''}` : 'Thêm nhóm mới'}</h3>
      <div className="form-grid">
        <label className="field">Tên nhóm
          <input value={form.name} onChange={edit('name')} maxLength={120} disabled={busy} required placeholder="Ví dụ: Văn phòng phẩm" />
        </label>
        <label className="field">Mô tả (không bắt buộc)
          <input value={form.description} onChange={edit('description')} maxLength={250} disabled={busy} />
        </label>
      </div>
      {error && <p className="error-banner" role="alert">{error}</p>}
      <div className="request-actions">
        {form.id ? <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setForm(blank); setError('') }}>Hủy sửa</button>
          : <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Đóng</button>}
        <button type="submit" className="btn btn-primary" disabled={busy || !categories}>{busy ? 'Đang lưu…' : form.id ? 'Lưu nhóm' : 'Thêm nhóm'}</button>
      </div>
    </form>
  </Modal>
}
