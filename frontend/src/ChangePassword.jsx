import Icon from './Icon.jsx'
import PageHeader from './PageHeader.jsx'

// shortcut: máy chủ chưa có API đổi mật khẩu nên nút Lưu bị khóa; mở lại khi backend có endpoint.
export default function ChangePassword() {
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
