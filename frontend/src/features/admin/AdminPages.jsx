import { useState } from 'react'
import { ROLE_LABELS } from '../../api.js'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import '../requests/requests.css'
import './admin.css'

const ACTIONS = ['Xem', 'Thêm', 'Sửa', 'Xóa']
// Quyền thật máy chủ đang áp dụng (RequireRole ở từng API), mỗi dòng: [Xem, Thêm, Sửa, Xóa].
// Nhập/Xuất · Sửa = duyệt hoặc từ chối (quản lý), bàn giao (thủ kho). Nhà cung cấp chỉ là tên trên phiếu nhập.
const MATRIX = {
  MANAGER: { 'Danh mục nhà cung cấp': [1, 0, 0, 0], 'Nhập hàng': [1, 0, 1, 0], 'Xuất hàng': [1, 0, 1, 0], 'Quản trị người dùng': [1, 1, 1, 0], 'Cấp quyền': [1, 0, 0, 0] },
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
