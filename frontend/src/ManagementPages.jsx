import { useEffect, useRef, useState } from 'react'
import { ROLE_LABELS, available, isLow, today } from './warehouse'
import { request } from './api.js'
import './management.css'

const fmt = value => Number(value || 0).toLocaleString('vi-VN')
const fold = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim()
const roles = ['requester', 'keeper', 'manager']
const blankItem = () => ({ sku: '', name: '', category: '', unit: '', threshold: 5, active: true })
const blankUser = () => ({ name: '', username: '', department: '', role: 'requester', active: true })
const errorText = error => error instanceof Error ? error.message : 'Không thể lưu thay đổi. Vui lòng thử lại.'

function Status({ active, locked = false }) {
  return <span className={`badge ${active ? 'badge-success' : 'badge-neutral'}`}>{active ? 'Đang hoạt động' : locked ? 'Đã khóa' : 'Ngừng sử dụng'}</span>
}

function Empty({ title = 'Không tìm thấy kết quả', children }) {
  return <div className="empty-state"><strong>{title}</strong>{children && <p>{children}</p>}</div>
}

function Metric({ label, value, note, tone = '' }) {
  return <div className={`panel mg-metric ${tone}`}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>
}

function ConfirmAction({ title, children, onConfirm, onCancel, confirmLabel, danger = true }) {
  const dialog = useRef(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => { if (node.open) node.close() }
  }, [])
  async function submit() {
    try { await onConfirm() } catch (cause) { setError(errorText(cause)) }
  }
  return <dialog ref={dialog} className="mg-confirm" onCancel={event => { event.preventDefault(); onCancel() }} aria-labelledby="confirm-title">
    <h2 id="confirm-title">{title}</h2><div className="muted">{children}</div>
    {error && <p className="error-banner" role="alert">{error}</p>}
    <div className="mg-form-actions"><button className="btn btn-secondary" onClick={onCancel} autoFocus>Hủy</button><button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={submit}>{confirmLabel}</button></div>
  </dialog>
}

function InventoryPage({ state, actor, dispatch, initialMode }) {
  const canEdit = actor.role === 'keeper' || actor.role === 'manager'
  const [search, setSearch] = useState(initialMode?.startsWith('sku-') ? initialMode.slice(4) : '')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState(canEdit && initialMode === 'low' ? 'low' : '')
  const [editor, setEditor] = useState(initialMode === 'new' && canEdit ? { item: blankItem(), originalSku: null } : null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(null)
  const nameInput = useRef(null)
  const editorFocusKey = editor ? (editor.originalSku || '__new__') : ''
  const visibleItems = state.items.filter(item => actor.role !== 'requester' || item.active)
  const activeItems = visibleItems.filter(item => item.active)
  const categories = [...new Set([...state.categories.map(c => c.name), ...visibleItems.map(i => i.category)])].sort((a, b) => a.localeCompare(b, 'vi'))
  const rows = visibleItems.filter(item => {
    const matchText = fold(`${item.sku} ${item.name} ${item.category}`).includes(fold(search))
    const matchStatus = !status || (status === 'active' && item.active) || (status === 'inactive' && !item.active) || (status === 'low' && isLow(item)) || (status === 'empty' && item.active && available(item) <= 0)
    return matchText && (!category || category === item.category) && matchStatus
  })
  useEffect(() => { if (editorFocusKey) nameInput.current?.focus() }, [editorFocusKey])
  function openEditor(item) {
    setError('')
    setEditor({ item: item ? { ...item } : blankItem(), originalSku: item?.sku || null })
  }
  function field(name, value) { setEditor(current => ({ ...current, item: { ...current.item, [name]: value } })) }
  async function save(event) {
    event.preventDefault()
    setError('')
    const item = { ...editor.item, sku: editor.item.sku.trim().toUpperCase(), name: editor.item.name.trim(), category: editor.item.category.trim(), unit: editor.item.unit.trim(), threshold: Number(editor.item.threshold) }
    if (!item.sku || !item.name || !item.category || !item.unit) { setError('Vui lòng điền đầy đủ mã, tên, nhóm và đơn vị tính.'); return }
    if (!Number.isInteger(item.threshold) || item.threshold < 0) { setError('Ngưỡng cảnh báo phải là số nguyên từ 0 trở lên.'); return }
    try {
      await dispatch({ kind: 'saveItem', item, ...(editor.originalSku ? { originalSku: editor.originalSku } : {}) })
      setEditor(null)
    } catch (cause) { setError(errorText(cause)) }
  }
  async function toggle(item) {
    setError('')
    if (item.active) { setPending(item); return }
    try { await dispatch({ kind: 'toggleItem', sku: item.sku }) } catch (cause) { setError(errorText(cause)) }
  }
  return <div className="management-page">
    <div className="mg-metrics">
      <Metric label="Danh mục đang sử dụng" value={fmt(activeItems.length)} note="Mặt hàng tại Kho Trung tâm CS1" />
      {canEdit ? <Metric label="Sắp hết hàng" value={fmt(activeItems.filter(isLow).length)} note="Tồn thực tế chạm ngưỡng cảnh báo" tone="mg-warning" /> : <Metric label="Có thể cấp phát" value={fmt(activeItems.filter(item => available(item) > 0).length)} note="Mặt hàng còn số lượng khả dụng" />}
      <Metric label="Hết khả dụng" value={fmt(activeItems.filter(item => available(item) <= 0).length)} note="Không còn số lượng có thể cấp" />
      <Metric label="Nhóm mặt hàng" value={fmt(new Set(activeItems.map(item => item.category)).size)} note="Đang được quản lý trong kho" />
    </div>
    {editor && canEdit && <section className="panel mg-editor" aria-labelledby="item-editor-title">
      <div className="mg-section-heading"><div><h2 id="item-editor-title">{editor.originalSku ? 'Cập nhật danh mục mặt hàng' : 'Thêm mặt hàng mới'}</h2><p className="muted">Thông tin danh mục và ngưỡng cảnh báo tồn kho.</p></div><button className="btn btn-secondary" type="button" onClick={() => { setEditor(null); setError('') }}>Đóng</button></div>
      <form onSubmit={save}>
        <div className="form-grid mg-item-form">
          <label className="field">Mã mặt hàng *<input ref={nameInput} readOnly={!!editor.originalSku} required maxLength={32} value={editor.item.sku} onChange={event => field('sku', event.target.value)} placeholder="VD: ST-HCMUE-01" autoComplete="off" /></label>
          <label className="field">Tên mặt hàng *<input required maxLength={120} value={editor.item.name} onChange={event => field('name', event.target.value)} placeholder="Tên quà lưu niệm hoặc mặt hàng" /></label>
          <label className="field">Nhóm mặt hàng *<input required list="item-categories" maxLength={80} value={editor.item.category} onChange={event => field('category', event.target.value)} placeholder="VD: Văn phòng phẩm" /><datalist id="item-categories">{categories.map(value => <option key={value} value={value} />)}</datalist></label>
          <label className="field">Đơn vị tính *<input required maxLength={20} value={editor.item.unit} onChange={event => field('unit', event.target.value)} placeholder="VD: Cái, bộ, quyển" /></label>
          <label className="field">Ngưỡng cảnh báo *<input required type="number" min="0" step="1" value={editor.item.threshold} onChange={event => field('threshold', event.target.value)} /><small className="muted">Cảnh báo khi tồn thực tế nhỏ hơn hoặc bằng ngưỡng.</small></label>
          <label className="field">Quy cách<input maxLength={250} value={editor.item.description || ''} onChange={event => field('description', event.target.value)} placeholder="Ví dụ: Hộp 10 chiếc" /></label>
          <div className="mg-form-note">{editor.originalSku ? <>Số lượng tồn được cập nhật qua chứng từ nhập, xuất và kiểm kê. Mã mặt hàng có lịch sử phát sinh được giữ nguyên.</> : <>Mặt hàng mới bắt đầu với tồn kho bằng 0. Lập phiếu nhập để ghi nhận số lượng vào kho.</>}</div>
        </div>
        {error && <p className="error-banner" role="alert">{error}</p>}
        <div className="mg-form-actions"><button className="btn btn-secondary" type="button" onClick={() => { setEditor(null); setError('') }}>Hủy thay đổi</button><button className="btn btn-primary" type="submit">{editor.originalSku ? 'Lưu mặt hàng' : 'Tạo mặt hàng'}</button></div>
      </form>
    </section>}
    <section className="panel" aria-labelledby="stock-table-title">
      <div className="mg-section-heading"><div><h2 id="stock-table-title">Danh mục và số lượng tồn</h2><p className="muted">Tra cứu tồn thực tế, số lượng giữ chỗ và khả dụng để cấp phát.</p></div>{canEdit && <button className="btn btn-primary" onClick={() => openEditor(null)}>+ Thêm mặt hàng</button>}</div>
      <div className="mg-filters">
        <label className="field mg-search">Tìm kiếm mặt hàng<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Mã mặt hàng, tên hoặc nhóm mặt hàng" /></label>
        <label className="field">Nhóm mặt hàng<select value={category} onChange={event => setCategory(event.target.value)}><option value="">Tất cả nhóm</option>{categories.map(value => <option key={value}>{value}</option>)}</select></label>
        <label className="field">Trạng thái<select value={status} onChange={event => setStatus(event.target.value)}><option value="">Tất cả trạng thái</option><option value="active">Đang sử dụng</option>{actor.role !== 'requester' && <option value="inactive">Ngừng sử dụng</option>}{canEdit && <option value="low">Sắp hết hàng</option>}<option value="empty">Hết khả dụng</option></select></label>
      </div>
      {!editor && error && <p className="error-banner" role="alert">{error}</p>}
      {rows.length ? <div className="table-scroll"><table className={canEdit ? "data-table mg-stock-table" : "data-table mg-stock-table mg-requester-stock-table"}><thead><tr><th scope="col">Mã / Tên mặt hàng</th><th scope="col">Nhóm</th><th scope="col">ĐVT</th><th scope="col" className="mg-number">Tồn thực tế</th><th scope="col" className="mg-number">Giữ chỗ</th>{canEdit && <th scope="col" className="mg-number">Hư hỏng</th>}<th scope="col" className="mg-number">Khả dụng</th>{canEdit && <th scope="col" className="mg-number">Ngưỡng</th>}<th scope="col">Trạng thái</th>{canEdit && <th scope="col">Thao tác</th>}</tr></thead><tbody>{rows.map(item => <tr key={item.sku} className={!item.active ? 'mg-inactive-row' : ''}>
        <td><strong className="mg-item-name">{item.name}</strong><span className="mg-code">{item.sku}</span></td><td>{item.category}</td><td>{item.unit}</td><td className="mg-number">{fmt(item.onHand)}</td><td className="mg-number">{fmt(item.reserved)}</td>{canEdit && <td className="mg-number">{fmt(item.damaged)}</td>}<td className="mg-number"><strong className={available(item) <= 0 ? 'mg-text-danger' : ''}>{fmt(available(item))}</strong></td>{canEdit && <td className="mg-number">{fmt(item.threshold)}</td>}<td>{!item.active ? <span className="badge badge-neutral">Ngừng sử dụng</span> : canEdit && isLow(item) ? <span className="badge badge-warning">Sắp hết hàng</span> : <span className="badge badge-success">Đang sử dụng</span>}</td>{canEdit && <td><div className="mg-row-actions"><button className="btn btn-secondary mg-small-button" onClick={() => openEditor(item)} aria-label={`Sửa mặt hàng ${item.name}`}>Sửa</button><button className={`btn ${item.active ? 'btn-secondary' : 'btn-primary'} mg-small-button`} onClick={() => toggle(item)} aria-label={`${item.active ? 'Ngừng sử dụng' : 'Kích hoạt'} mặt hàng ${item.name}`}>{item.active ? 'Ngừng dùng' : 'Kích hoạt'}</button></div></td>}
      </tr>)}</tbody></table></div> : <Empty>Thử đổi từ khóa hoặc bộ lọc để tìm mặt hàng phù hợp.</Empty>}
      <div className="mg-table-footer"><span>{fmt(rows.length)} / {fmt(visibleItems.length)} mặt hàng</span><span>Khả dụng = Tồn thực tế − Giữ chỗ</span></div>
    </section>
    {pending && <ConfirmAction title="Ngừng sử dụng mặt hàng?" confirmLabel="Ngừng sử dụng" onCancel={() => setPending(null)} onConfirm={async () => { await dispatch({ kind: 'toggleItem', sku: pending.sku }); setPending(null) }}><p><strong>{pending.name}</strong> ({pending.sku}) sẽ được ngừng sử dụng. Lịch sử nhập, xuất và kiểm kê vẫn được giữ lại.</p></ConfirmAction>}
  </div>
}

function UsersPage({ state, actor, dispatch, initialMode }) {
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [editor, setEditor] = useState(initialMode === 'new' ? blankUser() : { ...(state.users.find(user => user.id === actor.id) || state.users[0] || blankUser()) })
  const [error, setError] = useState('')
  const [pending, setPending] = useState(null)
  const usernameInput = useRef(null)
  if (actor.role !== 'manager') return <section className="panel"><Empty title="Bạn không có quyền quản trị người dùng">Chức năng này dành cho quản lý kho.</Empty></section>
  const rows = state.users.filter(user => fold(`${user.username} ${user.name} ${user.department}`).includes(fold(search)) && (!role || user.role === role) && (!status || (status === 'active' ? user.active : !user.active)))
  const selected = editor.id ? state.users.find(user => user.id === editor.id) : null
  function select(user) { setEditor({ ...user }); setError('') }
  function create() { setEditor(blankUser()); setError(''); requestAnimationFrame(() => usernameInput.current?.focus()) }
  function field(name, value) { setEditor(current => ({ ...current, [name]: value })) }
  async function save(event) {
    event.preventDefault()
    setError('')
    const user = { ...editor, name: editor.name.trim(), username: editor.username.trim(), department: editor.department.trim() }
    if (!user.name || !user.username || !user.department) { setError('Vui lòng điền đầy đủ tên đăng nhập, họ tên và bộ phận.'); return }
    if (!/^[a-zA-Z0-9_.-]{3,40}$/.test(user.username)) { setError('Tên đăng nhập gồm 3–40 ký tự chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch nối.'); return }
    try { await dispatch({ kind: 'saveUser', user }); if (!editor.id) setEditor(blankUser()) } catch (cause) { setError(errorText(cause)) }
  }
  async function toggle(user) {
    setError('')
    if (user.active) { setPending(user); return }
    try { await dispatch({ kind: 'toggleUser', id: user.id }); if (editor.id === user.id) setEditor(current => ({ ...current, active: true })) } catch (cause) { setError(errorText(cause)) }
  }
  const initials = editor.name.trim().split(/\s+/).filter(Boolean).slice(-2).map(part => part[0]).join('').toUpperCase() || 'ND'
  return <div className="management-page">
    <div className="mg-metrics mg-user-metrics"><Metric label="Tổng tài khoản" value={fmt(state.users.length)} note="Thành viên trong hệ thống" /><Metric label="Đang hoạt động" value={fmt(state.users.filter(user => user.active).length)} note="Có thể tham gia quy trình kho" /><Metric label="Tạm khóa" value={fmt(state.users.filter(user => !user.active).length)} note="Lưu giữ lịch sử thao tác" /><Metric label="Nhóm quyền" value="3" note="Người yêu cầu · Thủ kho · Quản lý" /></div>
    <div className="mg-user-layout">
      <section className="panel mg-user-list" aria-labelledby="users-list-title">
        <div className="mg-section-heading"><h2 id="users-list-title">Danh sách tài khoản</h2><button className="btn btn-primary" onClick={create}>+ Thêm người dùng</button></div>
        <label className="field">Tìm kiếm tài khoản<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Tên đăng nhập, họ tên hoặc bộ phận" /></label>
        <div className="mg-filters mg-user-filters"><label className="field">Nhóm quyền<select value={role} onChange={event => setRole(event.target.value)}><option value="">Tất cả nhóm quyền</option>{roles.map(value => <option key={value} value={value}>{ROLE_LABELS[value]}</option>)}</select></label><label className="field">Trạng thái<select value={status} onChange={event => setStatus(event.target.value)}><option value="">Tất cả trạng thái</option><option value="active">Đang hoạt động</option><option value="locked">Đã khóa</option></select></label></div>
        {rows.length ? <div className="table-scroll"><table className="data-table mg-user-table"><thead><tr><th scope="col">Tài khoản / Họ tên</th><th scope="col">Nhóm quyền</th><th scope="col">Trạng thái</th></tr></thead><tbody>{rows.map(user => <tr key={user.id} className={editor.id === user.id ? 'mg-selected-row' : ''}><td><button className="mg-account-button" onClick={() => select(user)} aria-label={`Chỉnh sửa tài khoản ${user.username}`} aria-pressed={editor.id === user.id}><strong>{user.username}</strong><span>{user.name}</span></button></td><td>{ROLE_LABELS[user.role]}</td><td><Status active={user.active} locked /></td></tr>)}</tbody></table></div> : <Empty>Không có tài khoản phù hợp với bộ lọc hiện tại.</Empty>}
        <div className="mg-table-footer"><span>{fmt(rows.length)} tài khoản trong danh sách</span></div>
      </section>
      <section className="panel mg-user-profile" aria-labelledby="user-profile-title">
        <h2 id="user-profile-title">{editor.id ? 'Hồ sơ đang chọn' : 'Tạo tài khoản mới'}</h2>
        <div className="mg-profile-summary"><span className="mg-avatar" aria-hidden="true">{initials}</span><div><strong>{editor.name || 'Người dùng mới'}</strong><p>{ROLE_LABELS[editor.role]}{editor.id && <> · {selected?.active ? 'Đang hoạt động' : 'Đã khóa'}</>}</p></div></div>
        <form onSubmit={save}>
          <div className="form-grid mg-profile-form">
            <label className="field">Tên đăng nhập *<input ref={usernameInput} required value={editor.username} onChange={event => field('username', event.target.value)} maxLength={40} autoComplete="off" placeholder="VD: thukho_thai" /></label>
            <label className="field">Họ và tên *<input required value={editor.name} onChange={event => field('name', event.target.value)} maxLength={100} placeholder="Họ tên đầy đủ" /></label>
            <label className="field mg-full-width">Bộ phận *<input required value={editor.department} onChange={event => field('department', event.target.value)} maxLength={100} placeholder="VD: Ban Quản lý Kho" /></label>
            <label className="field">Điện thoại<input type="tel" maxLength={20} value={editor.phone || ''} onChange={event => field('phone', event.target.value)} autoComplete="off" /></label>
            {!editor.id && <label className="field mg-full-width">Mật khẩu ban đầu (10–128 ký tự) *<input type="password" required autoComplete="new-password" minLength={10} maxLength={128} value={editor.password || ''} onChange={event => field('password', event.target.value)}/></label>}
            <label className="field mg-full-width">Nhóm quyền *<select disabled={editor.id === actor.id} value={editor.role} onChange={event => field('role', event.target.value)}>{roles.map(value => <option key={value} value={value}>{ROLE_LABELS[value]}</option>)}</select></label>
          </div>
          <div className="mg-role-note"><strong>Phạm vi quyền</strong><p>{editor.role === 'manager' ? 'Quản trị tài khoản, xét duyệt chứng từ và xem báo cáo kho.' : editor.role === 'keeper' ? 'Quản lý danh mục, tiếp nhận nhập kho, cấp phát và kiểm kê.' : 'Tra cứu mặt hàng, lập và theo dõi yêu cầu cấp phát.'}</p></div>
          {error && <p className="error-banner" role="alert">{error}</p>}
          <div className="mg-form-actions">{selected && <button className={`btn ${selected.active ? 'btn-secondary' : 'btn-primary'}`} type="button" disabled={selected.id === actor.id && selected.active} title={selected.id === actor.id ? 'Bạn không thể tự khóa tài khoản đang sử dụng.' : undefined} onClick={() => toggle(selected)}>{selected.active ? 'Khóa tài khoản' : 'Mở khóa'}</button>}<button className="btn btn-primary" type="submit">{editor.id ? 'Lưu hồ sơ' : 'Tạo tài khoản'}</button></div>
        </form>
      </section>
    </div>
    {pending && <ConfirmAction title="Khóa tài khoản?" confirmLabel="Khóa tài khoản" onCancel={() => setPending(null)} onConfirm={async () => { await dispatch({ kind: 'toggleUser', id: pending.id }); if (editor.id === pending.id) setEditor(current => ({ ...current, active: false })); setPending(null) }}><p>Tài khoản <strong>{pending.username}</strong> của {pending.name} sẽ bị khóa. Các chứng từ và lịch sử thao tác của thành viên vẫn được giữ lại.</p></ConfirmAction>}
  </div>
}

function ReportsPage({ state, actor }) {
  const currentDay = today()
  const [draft, setDraft] = useState({ from: `${currentDay.slice(0, 7)}-01`, to: currentDay, sku: '' })
  const [query, setQuery] = useState(draft)
  const [error, setError] = useState('')
  const [result, setResult] = useState({ rows: [] })
  const filter = new URLSearchParams(query).toString()
  useEffect(() => {
    const controller = new AbortController()
    request('/reports/stock-summary?' + filter, { signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted) setResult({ rows, filter }) })
      .catch(err => { if (!controller.signal.aborted) setResult({ rows: [], filter, error: err.message }) })
    return () => controller.abort()
  }, [filter, query, state])
  if (actor.role !== 'manager') return <section className="panel"><Empty title="Bạn không có quyền xem báo cáo">Chức năng này dành cho quản lý kho.</Empty></section>
  const loading = result.filter !== filter
  const rows = loading ? [] : result.rows
  const balanced = rows.filter(row => Math.abs(Number(row.opening) + Number(row.received) - Number(row.issued) + Number(row.adjusted) - Number(row.closing)) < 0.000001).length
  const changed = rows.filter(row => Number(row.received) || Number(row.issued) || Number(row.adjusted)).length
  const formatDay = value => value.split('-').reverse().join('/')
  function apply(event) {
    event.preventDefault()
    if (!draft.from || !draft.to) { setError('Vui lòng chọn đầy đủ ngày bắt đầu và kết thúc.'); return }
    if (draft.from > draft.to) { setError('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.'); return }
    setError('')
    setQuery({ ...draft })
  }
  async function exportCsv() {
    let blob
    try { blob = await request('/reports/export?' + filter, { csv: true }) }
    catch (err) { setError(err.message); return }
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `bao-cao-nhap-xuat-ton_${query.from}_${query.to}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <div className="management-page">
    <section className="panel" aria-labelledby="report-filter-title">
      <div className="mg-section-heading"><div><h2 id="report-filter-title">Báo cáo nhập – xuất – tồn</h2><p className="muted">Theo dõi biến động mặt hàng tại Kho Trung tâm CS1.</p></div><span className="badge badge-neutral">Kho Trung tâm CS1</span></div>
      <form onSubmit={apply} className="mg-report-filters"><label className="field">Từ ngày<input required type="date" value={draft.from} onChange={event => setDraft(current => ({ ...current, from: event.target.value }))} /></label><label className="field">Đến ngày<input required type="date" min={draft.from || undefined} value={draft.to} onChange={event => setDraft(current => ({ ...current, to: event.target.value }))} /></label><label className="field mg-report-sku">Mặt hàng<select value={draft.sku} onChange={event => setDraft(current => ({ ...current, sku: event.target.value }))}><option value="">Tất cả mặt hàng</option>{state.items.map(item => <option key={item.sku} value={item.sku}>{item.sku} · {item.name}{!item.active ? ' (Ngừng sử dụng)' : ''}</option>)}</select></label><button className="btn btn-primary" type="submit">Xem báo cáo</button></form>
      {(error || result.error) && <p className="error-banner" role="alert">{error || result.error}</p>}
    </section>
    {loading && <p role="status">Đang tải báo cáo…</p>}
    <div className="mg-metrics mg-report-metrics"><Metric label="Mặt hàng báo cáo" value={fmt(rows.length)} note={query.sku ? 'Đang lọc theo một mặt hàng' : 'Toàn bộ danh mục trong kho'} /><Metric label="Có biến động trong kỳ" value={fmt(changed)} note="Có nhập, xuất hoặc điều chỉnh" /><Metric label="Dòng dữ liệu cân đối" value={`${fmt(balanced)} / ${fmt(rows.length)}`} note="Tồn đầu + Nhập − Xuất ± Điều chỉnh = Tồn cuối" /></div>
    <section className="panel" aria-labelledby="report-table-title">
      <div className="mg-section-heading"><div><h2 id="report-table-title">Chi tiết theo mặt hàng</h2><p className="muted">Kỳ báo cáo: <strong>{formatDay(query.from)} – {formatDay(query.to)}</strong></p></div><button className="btn btn-secondary" disabled={loading || !rows.length || !!result.error} onClick={exportCsv}>Xuất CSV</button></div>
      {rows.length ? <div className="table-scroll"><table className="data-table mg-report-table"><thead><tr><th scope="col">Mã / Tên mặt hàng</th><th scope="col">ĐVT</th><th scope="col" className="mg-number">Tồn đầu kỳ</th><th scope="col" className="mg-number">Nhập</th><th scope="col" className="mg-number">Xuất</th><th scope="col" className="mg-number">Điều chỉnh</th><th scope="col" className="mg-number">Tồn cuối kỳ</th></tr></thead><tbody>{rows.map(row => <tr key={row.sku}><td><strong className="mg-item-name">{row.name}</strong><span className="mg-code">{row.sku}</span></td><td>{row.unit}</td><td className="mg-number">{fmt(row.opening)}</td><td className="mg-number mg-text-success">{fmt(row.received)}</td><td className="mg-number">{fmt(row.issued)}</td><td className="mg-number">{Number(row.adjusted) > 0 ? '+' : ''}{fmt(row.adjusted)}</td><td className="mg-number"><strong className={row.closing < 0 ? 'mg-text-danger' : ''}>{fmt(row.closing)}</strong></td></tr>)}</tbody></table></div> : <Empty title="Chưa có dữ liệu báo cáo">Chọn mặt hàng hoặc kỳ báo cáo khác để xem số liệu.</Empty>}
      <div className="mg-table-footer"><span>{fmt(rows.length)} dòng dữ liệu</span><span>Số liệu dựa trên các giao dịch kho đã hoàn tất.</span></div>
    </section>
  </div>
}

export default function ManagementPages({ page, state, actor, dispatch, initialMode, sessionKey }) {
  const props = { state, actor, dispatch, initialMode }
  if (page === 'inventory') return <InventoryPage key={`inventory-${sessionKey || ''}-${initialMode || ''}`} {...props} />
  if (page === 'users') return <UsersPage key={`users-${sessionKey || ''}-${initialMode || ''}`} {...props} />
  if (page === 'reports') return <ReportsPage key={`reports-${sessionKey || ''}`} {...props} />
  return null
}


