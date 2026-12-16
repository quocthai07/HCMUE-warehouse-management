import { useEffect, useState } from 'react'
import { readInventory } from '../../api.js'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import { vietnamNowInput } from '../issues/issueFormat.js'

// shortcut: máy chủ chưa có API kiểm kê (BM05 "sau demo"), nên trang chỉ dựng giao diện và khóa nút lưu/gửi.
// Mở lại các nút khi backend có endpoint biên bản kiểm kê.
const UNSUPPORTED = 'Máy chủ chưa hỗ trợ lưu biên bản kiểm kê.'

export default function Stocktake({ mode, navigate }) {
  return mode === 'new' ? <CountSheet onCancel={() => navigate('stocktake')} /> : <CountList onCreate={() => navigate('stocktake', 'new')} />
}

function CountList({ onCreate }) {
  return <div className="document-page">
    <PageHeader title="Kiểm kê" note="Lịch sử kiểm kê và theo dõi đề nghị điều chỉnh tồn">
      <button className="btn btn-primary" onClick={onCreate}><Icon name="plus" size={18} />Lập biên bản</button>
    </PageHeader>
    <section className="panel">
      <h2>Bộ lọc</h2>
      <fieldset className="filter-bar unstyled" disabled>
        <label className="field">Tìm kiếm<input type="search" placeholder="Mã biên bản..." /></label>
        <label className="field">Phạm vi<select><option>Kho Trung tâm CS1</option></select></label>
        <label className="field">Trạng thái<select><option>Tất cả</option></select></label>
        <button className="btn btn-primary" type="button">Lọc</button>
      </fieldset>
    </section>
    <section className="panel">
      <h2>Danh sách biên bản</h2>
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Mã biên bản</th><th>Mốc kiểm kê</th><th>Phạm vi</th><th>Dòng lệch</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody><tr><td colSpan="6" className="empty-state">Chưa có biên bản kiểm kê. {UNSUPPORTED}</td></tr></tbody>
      </table></div>
      <p className="table-footnote">Không phát sinh đề nghị điều chỉnh nếu mọi dòng đều khớp.</p>
    </section>
  </div>
}

function CountSheet({ onCancel }) {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [counted, setCounted] = useState({})
  const [countedAt, setCountedAt] = useState(() => vietnamNowInput().slice(0, 16))
  const [reason, setReason] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    readInventory(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) setItems(data.filter(item => item.isActive !== false)) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [])

  const rows = (items ?? []).map(item => {
    const raw = counted[item.sku] ?? String(item.onHand)
    const count = raw.trim() === '' ? NaN : Number(raw)
    return { item, raw, count, diff: Number.isInteger(count) ? count - item.onHand : null }
  })
  const changed = rows.filter(row => row.diff)
  const belowReserved = rows.filter(row => Number.isInteger(row.count) && row.count < row.item.reserved)

  return <form className="document-page" onSubmit={event => event.preventDefault()}>
    <PageHeader title="Lập biên bản kiểm kê" note="BM05 · Đối chiếu sổ kho và số thực đếm">
      <button type="button" className="btn btn-secondary" onClick={onCancel}>Hủy</button>
      <button type="button" className="btn btn-secondary" disabled title={UNSUPPORTED}><Icon name="save" size={18} />Lưu biên bản</button>
      <button type="submit" className="btn btn-primary" disabled title={UNSUPPORTED}><Icon name="upload" size={18} />Gửi đề nghị điều chỉnh</button>
    </PageHeader>

    <section className="panel">
      <h2>Thông tin đợt kiểm kê</h2>
      <div className="form-grid">
        <label className="field">Mã biên bản<input readOnly value="Tự động cấp khi lưu" /></label>
        <label className="field">Phạm vi *<select><option>Kho Trung tâm CS1</option></select></label>
        <label className="field">Mốc kiểm kê *<input type="datetime-local" required value={countedAt} onChange={e => setCountedAt(e.target.value)} /></label>
      </div>
    </section>

    <section className="panel">
      <h2>Kết quả kiểm kê</h2>
      {error && <p className="error-banner" role="alert">{error}</p>}
      {!items && !error && <p className="empty-state">Đang tải tồn kho…</p>}
      {items && <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Mã SKU</th><th>Tên mặt hàng</th><th>Tồn sổ</th><th>Thực đếm</th><th>Chênh lệch</th><th>Tồn đề xuất</th><th>Giữ chỗ</th></tr></thead>
        <tbody>{rows.map(({ item, raw, count, diff }) => <tr key={item.sku}>
          <td className="code">{item.sku}</td><td>{item.name}</td><td>{item.onHand}</td>
          <td><input className="qty-input" type="number" min="0" step="1" required aria-label={'Thực đếm ' + item.sku}
            aria-invalid={!Number.isInteger(count) || count < item.reserved} value={raw}
            onChange={e => setCounted({ ...counted, [item.sku]: e.target.value })} /></td>
          <td className={diff ? 'mg-text-danger' : ''}>{diff ?? '—'}</td>
          <td>{Number.isInteger(count) ? count : '—'}</td><td>{item.reserved}</td>
        </tr>)}</tbody>
      </table></div>}
      <label className="field field-below">Lý do / đề xuất xử lý *
        <input required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="Ví dụ: Phát hiện 2 ly vỡ khi kiểm đếm; đề nghị giảm 2 ly." />
      </label>
    </section>

    {items && <p className={'notice ' + (belowReserved.length ? 'warning' : changed.length ? 'warning' : 'success')} role="status">
      {belowReserved.length
        ? `Tồn đề xuất của ${belowReserved.map(row => row.item.sku).join(', ')} thấp hơn lượng đang giữ chỗ. `
        : changed.length ? `${changed.length} dòng chênh lệch. Tồn đề xuất không thấp hơn lượng đang giữ chỗ. ` : 'Mọi dòng đều khớp với sổ kho. '}
      Chưa thay đổi tồn trước khi được duyệt. {UNSUPPORTED}
    </p>}
  </form>
}
