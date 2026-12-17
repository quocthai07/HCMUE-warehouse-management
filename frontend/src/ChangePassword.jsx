import { useState } from 'react'
import Icon from './Icon.jsx'
import PageHeader from './PageHeader.jsx'
import './features/admin/admin.css'

// shortcut: máy chủ chưa có API đổi mật khẩu nên nút Lưu bị khóa; mở lại khi backend có endpoint.
export default function ChangePassword({ user }) {
  if (user.role === 'MANAGER') return <ManagerPassword user={user} />
  return <div className="document-page">
    <PageHeader title="Đổi mật khẩu" note="Cập nhật mật khẩu cá nhân" />
    <form className="panel password-panel" onSubmit={event => event.preventDefault()}>
      <h2>Thông tin mật khẩu</h2>
      <label className="field">Mật khẩu hiện tại *
        <input type="password" autoComplete="current-password" required />
      </label>
      <label className="field">Mật khẩu mới *
        <input type="password" autoComplete="new-password" required />
      </label>
      <label className="field">Xác nhận mật khẩu mới *
        <input type="password" autoComplete="new-password" required />
      </label>
      <p className="notice warning" id="password-unsupported">Máy chủ chưa hỗ trợ đổi mật khẩu. Liên hệ quản trị hệ thống nếu cần đặt lại.</p>
      <div><button className="btn btn-primary" disabled aria-describedby="password-unsupported"><Icon name="save" size={18} />Lưu mật khẩu</button></div>
    </form>
  </div>
}

// Quản lý kho · 08 · Đổi mật khẩu: biểu mẫu bên trái, thẻ tài khoản và yêu cầu mật khẩu bên phải.
function ManagerPassword({ user }) {
  const blank = { current: '', next: '', confirm: '' }
  const [form, setForm] = useState(blank)
  const field = key => ({ value: form[key], onChange: event => setForm({ ...form, [key]: event.target.value }) })
  const rules = [
    ['Tối thiểu 8 ký tự', form.next.length >= 8],
    ['Khác mật khẩu hiện tại', form.next !== '' && form.next !== form.current],
    ['Khớp với phần xác nhận', form.next !== '' && form.next === form.confirm],
  ]
  return <div className="document-page">
    <PageHeader title="Đổi mật khẩu" note="Quản lý thông tin đăng nhập của bạn." />
    <div className="password-layout">
      <form className="panel password-panel" onSubmit={event => event.preventDefault()}>
        <h2>Thông tin bảo mật</h2>
        <label className="field">Mật khẩu hiện tại<input type="password" autoComplete="current-password" placeholder="Nhập mật khẩu hiện tại" {...field('current')} /></label>
        <label className="field">Mật khẩu mới<input type="password" autoComplete="new-password" placeholder="Tối thiểu 8 ký tự" {...field('next')} /></label>
        <label className="field">Xác nhận mật khẩu mới<input type="password" autoComplete="new-password" placeholder="Nhập lại mật khẩu mới" {...field('confirm')} /></label>
        <p className="notice warning" id="password-unsupported">Máy chủ chưa hỗ trợ đổi mật khẩu. Liên hệ quản trị hệ thống nếu cần đặt lại.</p>
        <div className="request-info-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setForm(blank)}>Hủy</button>
          <button className="btn btn-primary" disabled aria-describedby="password-unsupported"><Icon name="save" size={18} />Cập nhật mật khẩu</button>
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
