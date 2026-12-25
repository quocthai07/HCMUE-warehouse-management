import { useState } from 'react'
import { ROLE_LABELS } from '../../api.js'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import '../requests/requests.css'
import './admin.css'

const ACTIONS = ['Xem', 'Thêm', 'Sửa', 'Xóa']
// Dựa trên RequireRole của từng API. Sửa chứng từ gồm cả xét duyệt và xử lý.
const VIEW = [1, 0, 0, 0]
const WRITE = [1, 1, 1, 0]
const REVIEW = [1, 0, 1, 0]
const STAFF = {
  'Tra cứu tồn kho': VIEW, 'Nhóm hàng': WRITE, 'Danh mục nhà cung cấp': WRITE,
}
const MATRIX = {
  MANAGER: { ...STAFF, 'Danh mục quà': [1, 1, 1, 1], 'Đề nghị cấp quà': REVIEW, 'Nhập hàng': REVIEW, 'Xuất hàng': REVIEW,
    'Kiểm kê': REVIEW, 'Hàng chờ duyệt': VIEW, 'Báo cáo nhập – xuất – tồn': VIEW,
    'Quản trị người dùng': WRITE, 'Nhật ký': VIEW, 'Cấp quyền': VIEW },
  CLERK: { ...STAFF, 'Danh mục quà': WRITE, 'Kiểm kê': WRITE, 'Đề nghị cấp quà': WRITE, 'Nhập hàng': WRITE, 'Xuất hàng': WRITE },
  REQUESTER: { 'Tra cứu tồn kho': VIEW, 'Đề nghị cấp quà': WRITE },
}
const groupIcons = { MANAGER: 'shield', CLERK: 'warehouse', REQUESTER: 'user' }

export function Permissions({ navigate, initialRole }) {
  const [role, setRole] = useState(Object.hasOwn(MATRIX, initialRole) ? initialRole : 'MANAGER')
  const rows = [...new Set(Object.values(MATRIX).flatMap(Object.keys))].map(name => [name, MATRIX[role][name] ?? [0, 0, 0, 0]])
  const granted = rows.flatMap(([, flags]) => flags).filter(Boolean).length
  return <div className="document-page account-page">
    <PageHeader title="Cấp quyền truy cập" note="Tra cứu các thao tác được phép theo vai trò." />
    <div className="permission-layout">
      <section className="panel permission-groups" aria-labelledby="groups-title">
        <h2 id="groups-title">Nhóm người dùng</h2>
        <div role="radiogroup" aria-labelledby="groups-title">
          {Object.keys(MATRIX).map(key => <button key={key} role="radio" aria-checked={key === role}
            className={'request-card' + (key === role ? ' selected' : '')} onClick={() => setRole(key)}>
            <span className="doc-icon status-approved"><Icon name={groupIcons[key]} size={18} /></span>
            <span className="request-card-main"><b>{ROLE_LABELS[key]}</b></span>
          </button>)}
        </div>
      </section>
      <section className="panel permission-matrix" aria-labelledby="matrix-title">
        <h2 id="matrix-title"><Icon name="shield" size={20} /> Quyền của nhóm {ROLE_LABELS[role]}</h2>
        <div className="table-scroll"><table className="data-table permission-table">
          <thead><tr><th>Chức năng</th>{ACTIONS.map(action => <th key={action}>{action}</th>)}</tr></thead>
          <tbody>{rows.map(([name, flags]) => <tr key={name}>
            <td>{name}</td>
            {flags.map((flag, i) => <td key={i}><input type="checkbox" checked={!!flag} disabled aria-label={`${ACTIONS[i]} · ${name}`} /></td>)}
          </tr>)}</tbody>
        </table></div>
        <div className="priced-summary">
          <span className="muted">{granted}/{rows.length * ACTIONS.length} quyền</span>
          <button className="btn btn-primary" type="button" onClick={() => navigate('users')}><Icon name="users" size={18} />Quản trị người dùng</button>
        </div>
        <p className="table-footnote">Máy chủ quy định quyền theo vai trò. Cột Sửa bao gồm xử lý và duyệt phiếu theo từng bước nghiệp vụ.</p>
      </section>
    </div>
  </div>
}
