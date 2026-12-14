import { useState } from 'react'
import { documentId, issueRole } from './issueFormat.js'
import CreateStockIssueForm from './CreateStockIssueForm.jsx'
import StockIssueDetail from './StockIssueDetail.jsx'
import IssueError from './IssueError.jsx'

const roles = { CLERK: 'Thủ kho', MANAGER: 'Quản lý kho' }
function storedRole() {
  try { return issueRole(sessionStorage.getItem('accessToken')) } catch { return null }
}

export default function ServerIssues({ mode, navigate }) {
  const [role, setRole] = useState(storedRole)
  const [error, setError] = useState(null)
  const [code, setCode] = useState('')
  const [createdId, setCreatedId] = useState(null)
  const hasRole = Object.hasOwn(roles, role)
  const creating = mode === 'new' && role === 'CLERK'
  const id = /^[1-9]\d{0,18}$/.test(mode) ? mode : null

  function connect(event) {
    event.preventDefault()
    const token = new FormData(event.currentTarget).get('jwt').trim().replace(/^Bearer\s+/i, '')
    const next = issueRole(token)
    if (!Object.hasOwn(roles, next)) {
      setError(new Error('Mã truy cập cần có vai trò CLERK hoặc MANAGER.'))
      return
    }
    try {
      sessionStorage.setItem('accessToken', token)
      setError(null)
      setRole(next)
    } catch {
      setError(new Error('Trình duyệt không cho lưu phiên truy cập.'))
    }
  }

  function disconnect() {
    sessionStorage.removeItem('accessToken')
    setRole(null)
    setError(null)
    setCode('')
    setCreatedId(null)
    navigate('server')
  }

  function lookUp(event) {
    event.preventDefault()
    try {
      const next = documentId(code, 'PX')
      setError(null)
      setCreatedId(null)
      navigate('server', next)
    } catch (err) {
      setError(err)
    }
  }

  if (!hasRole) return <section className="panel issue-panel connection">
    <img src="/warehouse/outbound.svg" width="88" height="88" alt=""/>
    <h2>Truy cập phiếu xuất kho</h2>
    <p className="muted">Dùng mã truy cập JWT của thủ kho hoặc quản lý kho. Mã chỉ được lưu trong thẻ trình duyệt này. Máy chủ kiểm tra quyền khi bạn mở hoặc xử lý phiếu.</p>
    <form className="issue-panel" onSubmit={connect}>
      <label className="field">Mã truy cập
        <input type="password" name="jwt" required autoComplete="off" placeholder="Dán JWT của hệ thống kho"/>
      </label>
      <IssueError error={error}/>
      <div className="page-actions">
        <button className="btn btn-primary">Tiếp tục</button>
        <a className="btn btn-secondary" href="#dashboard">Dùng dữ liệu minh họa</a>
      </div>
    </form>
  </section>

  return <div className="document-page server-issues">
    <div className="panel-heading server-tools">
      <span className="badge approved">Máy chủ · {roles[role]}</span>
      <button className="btn btn-secondary" onClick={disconnect}>Xóa mã truy cập</button>
    </div>
    {creating ? <CreateStockIssueForm onCancel={() => navigate('server')} onCreated={issue => {
      const newId = documentId(issue.code, 'PX')
      setCode(issue.code)
      setCreatedId(newId)
      navigate('server', newId)
    }}/> : <>
      <section className="panel issue-panel server-lookup">
        <form className="issue-lookup" onSubmit={lookUp}>
          <label className="field">Mã phiếu xuất (BM03)
            <input required placeholder="PX-0001" value={code} onChange={e => setCode(e.target.value)}/>
          </label>
          <button className="btn btn-primary">Tra cứu</button>
          {role === 'CLERK' && <button type="button" className="btn btn-secondary" onClick={() => { setError(null); navigate('server', 'new') }}>+ Lập phiếu xuất</button>}
        </form>
        <IssueError error={error}/>
      </section>
      {id && id === createdId && <p role="status" className="muted">Đã tạo phiếu PX-{id.padStart(4, '0')} trên máy chủ.</p>}
      {id && <StockIssueDetail key={id} issueId={id} role={role}/>}
    </>}
  </div>
}
