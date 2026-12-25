import { useEffect, useState } from 'react'
import { ROLE_LABELS } from '../../api.js'
import { Avatar } from '../../AccountIdentity.jsx'
import Icon from '../../Icon.jsx'
import Modal from '../../Modal.jsx'
import PageHeader from '../../PageHeader.jsx'
import Pager from '../../Pager.jsx'
import { getUser, listUsers, saveUser, setUserStatus, userBody, userProblem } from './adminApi.js'
import '../requests/requests.css'
import './admin.css'

const toDraft = user => ({
  username: user?.username ?? '', fullName: user?.fullName ?? '', role: user?.role ?? 'REQUESTER', department: user?.department ?? '', phone: user?.phone ?? '',
  area: user?.roleProfile?.area ?? '', shift: user?.roleProfile?.shift ?? '',
  approvalLevel: user?.roleProfile?.approvalLevel ?? '', approvalLimit: String(user?.roleProfile?.approvalLimit ?? ''), initialPassword: '',
})

// Quản lý kho · 06 · Quản trị người dùng: danh sách bên trái, hồ sơ bên phải.
export default function Users({ user: me, navigate, initialId }) {
  const [filters, setFilters] = useState({ query: '', role: '', isActive: '', page: 1 })
  const [data, setData] = useState(null)
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [opening, setOpening] = useState(/^[1-9]\d{0,18}$/.test(initialId ?? ''))
  const [lookupError, setLookupError] = useState('')
  const [selected, setSelected] = useState(null)
  const [creating, setCreating] = useState(false)
  const [toggling, setToggling] = useState(false)

  useEffect(() => {
    if (!opening) return
    const controller = new AbortController()
    getUser(initialId, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(profile => { if (!controller.signal.aborted) setSelected(profile) })
      .catch(err => { if (!controller.signal.aborted) setLookupError(err.message) })
      .finally(() => { if (!controller.signal.aborted) setOpening(false) })
    return () => controller.abort()
  }, [initialId, opening])

  useEffect(() => {
    const controller = new AbortController()
    // Chờ gõ xong mới tìm.
    const timer = setTimeout(() => {
      listUsers(filters, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
        .then(next => { if (!controller.signal.aborted) { setData(next); setError('') } })
        .catch(err => { if (!controller.signal.aborted) { setData(null); setError(err.message) } })
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [filters, reload])

  const filter = key => event => { setLookupError(''); setOpening(false); setFilters({ ...filters, [key]: event.target.value, page: 1 }); setSelected(null) }
  const pick = user => { setOpening(false); setLookupError(''); setSelected(user); setCreating(false); setNotice('') }
  // Tài khoản vừa lưu có thể không còn khớp bộ lọc nhưng vẫn giữ trên màn hình.
  const current = opening || lookupError ? null : selected ?? data?.items[0]

  function saved(user, message) {
    setSelected(user); setCreating(false); setToggling(false); setNotice(message)
    setReload(value => value + 1)
  }

  return <div className="document-page account-page users-page">
    <PageHeader title="Quản trị người dùng" note={data ? `${data.total} tài khoản trong danh sách` : 'Tài khoản và hồ sơ vai trò'}>
      <button className="btn btn-primary" onClick={() => { setOpening(false); setLookupError(''); setCreating(true); setNotice('') }}><Icon name="plus" size={18} />Thêm người dùng</button>
    </PageHeader>
    {notice && <p className="notice success" role="status">{notice}</p>}
    <div className="request-split">
      <section className="panel request-picker" aria-label="Danh sách tài khoản">
        <label className="search-pill"><Icon name="search" size={18} /><span className="sr-only">Tìm tài khoản</span>
          <input type="search" placeholder="Tìm họ tên, tài khoản, bộ phận" value={filters.query} onChange={filter('query')} /></label>
        <details className="account-filter">
          <summary>Lọc theo nhóm và trạng thái{(filters.role || filters.isActive) && ' · Đang lọc'}</summary>
          <div className="user-filters">
            <label className="field">Nhóm người dùng<select value={filters.role} onChange={filter('role')}>
              <option value="">Tất cả</option>
              {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            <label className="field">Trạng thái<select value={filters.isActive} onChange={filter('isActive')}>
              <option value="">Tất cả</option><option value="true">Hoạt động</option><option value="false">Đã khóa</option>
            </select></label>
          </div>
        </details>
        {error && <p className="error-banner" role="alert">{error}</p>}
        {!data && !error && <p className="empty-state">Đang tải…</p>}
        {data?.total === 0 && <p className="empty-state">Không có tài khoản phù hợp.</p>}
        <ul>{data?.items.map(entry => <li key={entry.id}>
          <button className={'request-card' + (entry.id === current?.id ? ' selected' : '')} aria-current={entry.id === current?.id || undefined} onClick={() => pick(entry)}>
            <Avatar user={entry} />
            <span className="request-card-main"><b>{entry.fullName}</b><small>{entry.username}</small></span>
            {entry.isActive ? <small className="user-role">{ROLE_LABELS[entry.role]}</small> : <span className="badge rejected">Tạm khóa</span>}
            <Icon name="chevron" size={17} />
          </button>
        </li>)}</ul>
        {data && (data.page > 1 || data.total > data.pageSize) && <Pager data={data} label="tài khoản" onPage={page => { setFilters({ ...filters, page }); setSelected(null) }} />}
      </section>

      {opening && <p className="empty-state">Đang tải hồ sơ…</p>}
      {lookupError && <p className="error-banner" role="alert">{lookupError}</p>}
      {current && <UserForm key={JSON.stringify(current)} user={current}
        onSaved={saved} onToggle={() => { setNotice(''); setToggling(true) }} onPermissions={() => navigate('permissions', current?.role)} />}
    </div>
    {creating && <UserForm onCancel={() => setCreating(false)} onSaved={saved} />}
    {toggling && current && <UserStatusDialog user={current} self={current.id === me.id} onClose={() => setToggling(false)} onSaved={saved} />}
  </div>
}

function UserForm({ user, onCancel, onSaved, onToggle, onPermissions }) {
  const creating = !user
  const [draft, setDraft] = useState(() => toDraft(user))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const field = key => ({ value: draft[key], onChange: event => { setDraft({ ...draft, [key]: event.target.value }); setError('') } })

  async function submit(event) {
    event.preventDefault()
    const problem = userProblem(draft, creating)
    if (problem) { setError(problem); return }
    setBusy(true); setError('')
    try {
      const next = await saveUser(user?.id, userBody(draft, creating))
      onSaved(next, creating ? `Đã thêm tài khoản ${next.username}.` : `Đã lưu hồ sơ ${next.username}.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const form = <form className={creating ? 'request-info new-account' : 'panel request-info'} onSubmit={submit} noValidate>
    {user && <div className="panel-heading">
      <h2 id="profile-title"><Icon name="user" size={22} />Hồ sơ người dùng</h2>
      <span className={'badge ' + (user.isActive ? 'ok' : 'rejected')}>{user.isActive ? 'Hoạt động' : 'Đã khóa'}</span>
    </div>}
    <fieldset className="unstyled form-grid two" disabled={busy}>
      <label className="field account-wide">Họ và tên *<input {...field('fullName')} maxLength={120} required /></label>
      <label className="field">Tên đăng nhập *<input {...field('username')} maxLength={50} autoComplete="off" required /></label>
      <label className="field">Nhóm người dùng *<select {...field('role')}>
        {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label className="field">Bộ phận *<input {...field('department')} maxLength={120} required /></label>
      <label className="field">Điện thoại<input type="tel" {...field('phone')} maxLength={20} /></label>
      {creating && <label className="field account-wide">Mật khẩu ban đầu *<input type="password" {...field('initialPassword')} maxLength={128} autoComplete="new-password" placeholder="Từ 8 đến 128 ký tự" required /></label>}
      {draft.role === 'CLERK' && <>
        <label className="field">Khu vực *<input {...field('area')} maxLength={120} required /></label>
        <label className="field">Ca làm việc *<input {...field('shift')} maxLength={50} required /></label>
      </>}
      {draft.role === 'MANAGER' && <>
        <label className="field">Cấp duyệt *<input {...field('approvalLevel')} maxLength={50} required /></label>
        <label className="field">Hạn mức duyệt *<input type="number" min="0" step="1" {...field('approvalLimit')} required /></label>
      </>}
    </fieldset>
    {user && draft.role !== user.role && <p className="notice warning">Đổi nhóm người dùng sẽ kết thúc phiên đăng nhập hiện tại của tài khoản này.</p>}
    {error && <p className="error-banner" role="alert">{error}</p>}
    <div className="request-info-actions">
      {creating ? <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>Hủy</button> : <>
        <button type="button" className="btn btn-secondary" onClick={onPermissions}><Icon name="shield" size={18} />Cấp quyền</button>
        <button type="button" className={'btn btn-secondary' + (user.isActive ? ' danger-text' : '')} disabled={busy} onClick={onToggle}>
          <Icon name="lock" size={18} />{user.isActive ? 'Khóa' : 'Mở khóa'}</button>
      </>}
      <button className="btn btn-primary" disabled={busy}><Icon name="check" size={18} />{busy ? 'Đang lưu…' : creating ? 'Tạo tài khoản' : 'Lưu hồ sơ'}</button>
    </div>
  </form>
  return creating ? <Modal title="Thêm người dùng" className="account-dialog create-user-dialog" busy={busy} onClose={onCancel}>{form}</Modal> : form
}

function UserStatusDialog({ user, self, onClose, onSaved }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const label = user.isActive ? 'Khóa' : 'Mở khóa'

  async function submit(event) {
    event.preventDefault()
    if (!reason.trim()) { setError('Vui lòng nhập lý do.'); return }
    setBusy(true)
    try {
      const next = await setUserStatus(user.id, !user.isActive, reason.trim())
      onSaved(next, next.isActive ? `Đã mở khóa ${next.username}.` : `Đã khóa ${next.username}. Các phiên đang đăng nhập đã hết hiệu lực.`)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return <Modal title={`${label} ${user.username}`} onClose={onClose}>
    <form className="item-form" onSubmit={submit} noValidate>
      <p className="muted">{user.isActive ? `${user.fullName} sẽ không đăng nhập được cho tới khi được mở khóa.` : `${user.fullName} sẽ đăng nhập lại được.`}</p>
      {self && user.isActive && <p className="notice warning">Đây là tài khoản của bạn. Khóa xong bạn sẽ bị đăng xuất.</p>}
      <div className="form-grid">
        <label className="field span-2">Lý do *
          <input value={reason} onChange={event => { setReason(event.target.value); setError('') }} maxLength={250} disabled={busy} required />
        </label>
      </div>
      {error && <p className="error-banner" role="alert">{error}</p>}
      <div className="request-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Hủy</button>
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Đang lưu…' : label}</button>
      </div>
    </form>
  </Modal>
}
