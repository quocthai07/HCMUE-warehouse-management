import { useState } from 'react'
import Modal from './Modal.jsx'

export default function Suppliers({ state, dispatch }) {
  const [editor, setEditor] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const rows = state.suppliers.filter(row => [row.name, row.contact, row.phone].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const open = supplier => { setError(''); setEditor(supplier) }

  async function run(action) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await dispatch(action); setEditor(null) }
    catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  function save(event) {
    event.preventDefault()
    const supplier = { id: editor.id, ...Object.fromEntries(new FormData(event.currentTarget)) }
    run({ kind: 'saveSupplier', supplier })
  }

  return <section className="panel issue-panel">
    <div className="panel-heading">
      <label className="field">Tra cứu nhà cung cấp<input type="search" placeholder="Tên, liên hệ, điện thoại" value={query} onChange={e => setQuery(e.target.value)}/></label>
      <button className="btn btn-primary" onClick={() => open({})}>+ Thêm nhà cung cấp</button>
    </div>
    {!editor && error && <div className="error-banner" role="alert">{error}</div>}
    {rows.length ? <div className="table-scroll"><table className="data-table" style={{ minWidth: 685 }}>
      <thead><tr><th>Đơn vị</th><th>Liên hệ</th><th>Điện thoại</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td><b>{row.name}</b><small className="doc-cell-sub">{row.address}</small></td>
        <td>{row.contact || '—'}</td><td>{row.phone || '—'}</td>
        <td><span className={'badge ' + (row.active ? 'completed' : '')}>{row.active ? 'Đang hợp tác' : 'Ngừng hợp tác'}</span></td>
        <td><button className="btn btn-secondary" onClick={() => open(row)}>Sửa</button>
          <button className="btn" disabled={busy} onClick={() => run({ kind: 'toggleSupplier', id: row.id, active: !row.active })}>
            {row.active ? 'Ngừng hợp tác' : 'Kích hoạt'}
          </button>
        </td>
      </tr>)}</tbody>
    </table></div> : <p className="empty-state">{query ? 'Không có kết quả phù hợp.' : 'Thêm nhà cung cấp đầu tiên để lập phiếu nhập.'}</p>}
    {editor && <Modal title={editor.id ? 'Sửa nhà cung cấp' : 'Thêm nhà cung cấp'} onClose={() => setEditor(null)}>
      <form className="issue-panel" onSubmit={save}>
        <label className="field">Tên đơn vị *<input name="name" required maxLength={120} defaultValue={editor.name}/></label>
        <label className="field">Người liên hệ<input name="contact" maxLength={120} defaultValue={editor.contact}/></label>
        <label className="field">Điện thoại<input type="tel" name="phone" maxLength={20} defaultValue={editor.phone}/></label>
        <label className="field">Địa chỉ<input name="address" maxLength={250} defaultValue={editor.address}/></label>
        {error && <div className="error-banner" role="alert">{error}</div>}
        <button className="btn btn-primary" disabled={busy}>Lưu nhà cung cấp</button>
      </form>
    </Modal>}
  </section>
}
