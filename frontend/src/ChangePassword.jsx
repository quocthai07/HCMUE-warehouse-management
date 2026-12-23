import { useState } from 'react'
import Icon from './Icon.jsx'
import PageHeader from './PageHeader.jsx'
import { changePassword, newPasswordProblem, passwordProblem } from './api.js'
import './features/admin/admin.css'

const blank = { current: '', next: '', confirm: '' }

// Phần xử lý chung của hai bố cục. onChanged: đã đổi xong, mọi phiên cũ hết hiệu lực.
function usePasswordForm(onChanged) {
  const [form, setForm] = useState(blank)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    const problem = passwordProblem(form)
    if (problem) { setError(problem); return }
    setBusy(true); setError('')
    try {
      await changePassword(form.current, form.next)
      onChanged()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return {
    form, busy, submit,
    reset: () => { setForm(blank); setError('') },
    field: key => ({ type: 'password', required: true, maxLength: 128, disabled: busy, value: form[key],
      onChange: event => { setForm({ ...form, [key]: event.target.value }); setError('') } }),
    message: error && <p className="error-banner" role="alert">{error}</p>,
  }
}

export default function ChangePassword({ user, onChanged }) {
  const password = usePasswordForm(onChanged)
  if (user.role === 'MANAGER') return <ManagerPassword user={user} password={password} />
  const { field, busy, submit, message } = password
  return <div className="document-page">
    <PageHeader title="Đổi mật khẩu" note="Cập nhật mật khẩu cá nhân" />
    <form className="panel password-panel" onSubmit={submit} noValidate>
      <h2>Thông tin mật khẩu</h2>
      <label className="field">Mật khẩu hiện tại *
        <input autoComplete="current-password" {...field('current')} />
      </label>
      <label className="field">Mật khẩu mới *
        <input autoComplete="new-password" placeholder="Từ 8 đến 128 ký tự" {...field('next')} />
      </label>
      <label className="field">Xác nhận mật khẩu mới *
        <input autoComplete="new-password" {...field('confirm')} />
      </label>
      {message}
      <div><button className="btn btn-primary" disabled={busy}><Icon name="save" size={18} />{busy ? 'Đang lưu…' : 'Lưu mật khẩu'}</button></div>
    </form>
  </div>
}

// Quản lý kho · 08 · Đổi mật khẩu: biểu mẫu bên trái, thẻ tài khoản và yêu cầu mật khẩu bên phải.
function ManagerPassword({ user, password: { form, field, busy, submit, reset, message } }) {
  const rules = [
    ['Từ 8 đến 128 ký tự', !newPasswordProblem(form.next)],
    ['Khác mật khẩu hiện tại', form.next !== '' && form.next !== form.current],
    ['Khớp với phần xác nhận', form.next !== '' && form.next === form.confirm],
  ]
  return <div className="document-page">
    <PageHeader title="Đổi mật khẩu" note="Quản lý thông tin đăng nhập của bạn." />
    <div className="password-layout">
      <form className="panel password-panel" onSubmit={submit} noValidate>
        <h2>Thông tin bảo mật</h2>
        <label className="field">Mật khẩu hiện tại<input autoComplete="current-password" placeholder="Nhập mật khẩu hiện tại" {...field('current')} /></label>
        <label className="field">Mật khẩu mới<input autoComplete="new-password" placeholder="Từ 8 đến 128 ký tự" {...field('next')} /></label>
        <label className="field">Xác nhận mật khẩu mới<input autoComplete="new-password" placeholder="Nhập lại mật khẩu mới" {...field('confirm')} /></label>
        {message}
        <div className="request-info-actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={reset}>Hủy</button>
          <button className="btn btn-primary" disabled={busy}><Icon name="save" size={18} />{busy ? 'Đang lưu…' : 'Cập nhật mật khẩu'}</button>
        </div>
      </form>
      <aside className="panel password-side">
        <div className="password-account">
          <span className="profile-avatar" aria-hidden="true">{user.username.replace(/^demo_/, '').slice(0, 2).toUpperCase()}</span>
          <span><b>{user.username}</b><small>{user.username}</small></span>
        </div>
        <h2>Yêu cầu mật khẩu</h2>
        <ul className="password-rules">{rules.map(([text, ok]) => <li key={text} className={ok ? 'ok' : ''}>
          <Icon name={ok ? 'check' : 'info'} size={18} />{text}<span className="sr-only">{ok ? ': đạt' : ': chưa đạt'}</span>
        </li>)}</ul>
        <p className="muted">Dùng mật khẩu riêng cho tài khoản quản lý kho.</p>
      </aside>
    </div>
  </div>
}
