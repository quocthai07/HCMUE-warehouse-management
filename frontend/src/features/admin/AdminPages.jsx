import { useState } from 'react'
import { ROLE_LABELS } from '../../api.js'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import '../requests/requests.css'
import './admin.css'

const initials = username => username.replace(/^demo_/, '').slice(0, 2).toUpperCase()

// Quản lý kho · 06 · Quản trị người dùng.
// shortcut: máy chủ chỉ có /auth/me nên danh sách chỉ có tài khoản đang đăng nhập và mọi nút ghi bị khóa; mở khi có API /users.
export function Users({ user, navigate }) {
  const [search, setSearch] = useState('')
  const shown = [user].filter(entry => entry.username.toLowerCase().includes(search.trim().toLowerCase()))
  return <div className="document-page">
    <PageHeader title="Quản trị người dùng" note="1 tài khoản trong danh sách">
      <button className="btn btn-primary" disabled aria-describedby="users-unsupported"><Icon name="plus" size={18} />Thêm người dùng</button>
    </PageHeader>
    <p className="notice warning" id="users-unsupported">Máy chủ chưa có API quản trị tài khoản. Chỉ xem được tài khoản đang đăng nhập; chưa thêm, sửa hay khóa được.</p>
    <div className="request-split">
      <section className="panel request-picker" aria-label="Danh sách tài khoản">
        <label className="search-pill"><Icon name="search" size={18} /><span className="sr-only">Tìm tài khoản</span>
          <input type="search" placeholder="Tìm theo họ tên hoặc tên đăng nhập" value={search} onChange={e => setSearch(e.target.value)} /></label>
        {!shown.length && <p className="empty-state">Không có tài khoản phù hợp.</p>}
        <ul>{shown.map(entry => <li key={entry.id}>
          <button className="request-card selected" aria-current>
            <span className="profile-avatar" aria-hidden="true">{initials(entry.username)}</span>
            <span className="request-card-main"><b>{entry.username}</b><small>{entry.username}</small></span>
            <span className="request-card-side"><span className="badge approved">{ROLE_LABELS[entry.role]}</span></span>
          </button>
        </li>)}</ul>
      </section>

      <section className="panel request-info" aria-labelledby="profile-title">
        <div className="panel-heading"><h2 id="profile-title">Hồ sơ người dùng</h2><span className="badge ok">Hoạt động</span></div>
        <fieldset className="unstyled form-grid two" disabled>
          <label className="field">Họ và tên<input placeholder="Chưa có dữ liệu" /></label>
          <label className="field">Tên đăng nhập<input value={user.username} readOnly /></label>
          <label className="field">Nhóm người dùng<input value={ROLE_LABELS[user.role]} readOnly /></label>
          <label className="field">Bộ phận<input placeholder="Chưa có dữ liệu" /></label>
          <label className="field">Ngày sinh<input placeholder="Chưa có dữ liệu" /></label>
          <label className="field">Ngày khởi tạo<input placeholder="Chưa có dữ liệu" /></label>
          <label className="field">Điện thoại<input placeholder="Chưa có dữ liệu" /></label>
          <label className="field">Email<input placeholder="Chưa có dữ liệu" /></label>
          <label className="field span-2">Địa chỉ<input placeholder="Chưa có dữ liệu" /></label>
        </fieldset>
        <div className="request-info-actions">
          <button className="btn btn-secondary" onClick={() => navigate('permissions')}><Icon name="shield" size={18} />Cấp quyền</button>
          <button className="btn btn-secondary danger-text" disabled aria-describedby="users-unsupported"><Icon name="lock" size={18} />Khóa</button>
          <button className="btn btn-primary" disabled aria-describedby="users-unsupported"><Icon name="save" size={18} />Lưu hồ sơ</button>
        </div>
      </section>
    </div>
  </div>
}

const ACTIONS = ['Xem', 'Thêm', 'Sửa', 'Xóa']
// Quyền thật máy chủ đang áp dụng (RequireRole ở từng API), mỗi dòng: [Xem, Thêm, Sửa, Xóa].
// Nhập/Xuất · Sửa = duyệt hoặc từ chối (quản lý), bàn giao (thủ kho). Nhà cung cấp chỉ là tên trên phiếu nhập.
const MATRIX = {
  MANAGER: { 'Danh mục nhà cung cấp': [1, 0, 0, 0], 'Nhập hàng': [1, 0, 1, 0], 'Xuất hàng': [1, 0, 1, 0], 'Quản trị người dùng': [1, 0, 0, 0], 'Cấp quyền': [1, 0, 0, 0] },
  CLERK: { 'Danh mục nhà cung cấp': [0, 0, 0, 0], 'Nhập hàng': [1, 1, 0, 0], 'Xuất hàng': [1, 1, 1, 0], 'Quản trị người dùng': [0, 0, 0, 0], 'Cấp quyền': [0, 0, 0, 0] },
  REQUESTER: { 'Danh mục nhà cung cấp': [0, 0, 0, 0], 'Nhập hàng': [0, 0, 0, 0], 'Xuất hàng': [0, 0, 0, 0], 'Quản trị người dùng': [0, 0, 0, 0], 'Cấp quyền': [0, 0, 0, 0] },
}

// Quản lý kho · 07 · Cấp quyền.
// shortcut: quyền do máy chủ cố định theo vai trò nên bảng chỉ để xem và nút Lưu bị khóa; mở khi có API phân quyền.
export function Permissions() {
  const [role, setRole] = useState('MANAGER')
  const rows = Object.entries(MATRIX[role])
  const granted = rows.flatMap(([, flags]) => flags).filter(Boolean).length
  return <div className="document-page">
    <PageHeader title="Cấp quyền truy cập" note="Thiết lập thao tác được phép thực hiện theo nhóm người dùng." />
    <p className="notice warning" id="permissions-unsupported">Quyền hiện do máy chủ cố định theo vai trò. Bảng dưới cho biết quyền đang áp dụng; chưa thay đổi được.</p>
    <div className="permission-layout">
      <section className="panel permission-groups" aria-labelledby="groups-title">
        <h2 id="groups-title">Nhóm người dùng</h2>
        <div role="radiogroup" aria-labelledby="groups-title">
          {Object.keys(MATRIX).map(key => <button key={key} role="radio" aria-checked={key === role}
            className={'request-card' + (key === role ? ' selected' : '')} onClick={() => setRole(key)}>
            <span className="doc-icon status-approved"><Icon name="users" size={18} /></span>
            <span className="request-card-main"><b>{ROLE_LABELS[key]}</b></span>
          </button>)}
        </div>
      </section>
      <section className="panel" aria-labelledby="matrix-title">
        <h2 id="matrix-title">Quyền của nhóm {ROLE_LABELS[role]}</h2>
        <div className="table-scroll"><table className="data-table permission-table">
          <thead><tr><th>Chức năng</th>{ACTIONS.map(action => <th key={action}>{action}</th>)}</tr></thead>
          <tbody>{rows.map(([name, flags]) => <tr key={name}>
            <td>{name}</td>
            {flags.map((flag, i) => <td key={i}><input type="checkbox" checked={!!flag} disabled aria-label={`${ACTIONS[i]} · ${name}`} /></td>)}
          </tr>)}</tbody>
        </table></div>
        <div className="priced-summary">
          <span className="muted">{granted}/{rows.length * ACTIONS.length} quyền</span>
          <div className="request-info-actions">
            <button className="btn btn-secondary" disabled aria-describedby="permissions-unsupported">Hủy thay đổi</button>
            <button className="btn btn-primary" disabled aria-describedby="permissions-unsupported"><Icon name="save" size={18} />Lưu phân quyền</button>
          </div>
        </div>
      </section>
    </div>
  </div>
}
