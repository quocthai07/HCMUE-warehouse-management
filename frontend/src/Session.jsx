import { useCallback, useEffect, useRef, useState } from 'react'
import { send } from './api.js'
import { loadWorkspace } from './warehouseApi.js'
import Modal from './Modal.jsx'
import './session.css'

export default function Session({ workspace: Workspace }) {
  const [authenticated, setAuthenticated] = useState(() => !!sessionStorage.getItem('accessToken'))
  const [state, setState] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const current = useRef(null)

  const clear = useCallback((message = '') => {
    current.current?.abort()
    sessionStorage.removeItem('accessToken')
    setAuthenticated(false)
    setState(null)
    setError(message)
    setBusy(false)
    window.location.hash = 'dashboard'
  }, [])

  const load = useCallback(() => {
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(25000)])
    return loadWorkspace(signal)
      .then(next => { if (!controller.signal.aborted) { setState(next); setError('') } })
      .catch(err => { if (!controller.signal.aborted) setError('Chưa tải được dữ liệu mới. ' + err.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
  }, [])

  function refresh() {
    setBusy(true)
    setError('')
    return load()
  }

  useEffect(() => {
    function expired() { clear('Phiên đăng nhập hết hạn hoặc quyền truy cập đã thay đổi.') }
    window.addEventListener('warehouse-expired', expired)
    if (authenticated) load()
    return () => {
      current.current?.abort()
      window.removeEventListener('warehouse-expired', expired)
    }
  }, [authenticated, load, clear])

  async function login(event) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    setError('')
    setBusy(true)
    try {
      const data = await send('/auth/login', values)
      if (!data.accessToken) throw new Error('Không nhận được mã đăng nhập.')
      sessionStorage.setItem('accessToken', data.accessToken)
      setAuthenticated(true)
    } catch (err) {
      setError(err.message)
    } finally { setBusy(false) }
  }

  async function logout() {
    try { await send('/auth/logout'); clear() }
    catch { clear('Đã xóa phiên trên trình duyệt. Máy chủ chưa xác nhận đăng xuất.') }
  }

  if (!authenticated) return <main className="login-page">
    <div className="login-brand">
      <div className="brand"><img src="/warehouse/logo.svg" width="48" height="48" alt=""/><div>HCMUE<small>Kho quà lưu niệm</small></div></div>
      <p>Mỗi món quà,<br/><span>một dấu ấn HCMUE.</span></p>
      <div className="campus"/>
    </div>
    <div className="login-body">
      <form onSubmit={login}>
        <img src="/warehouse/logo.svg" width="48" height="48" alt="HCMUE"/>
        <div><h1>Chào mừng trở lại</h1><p className="muted">Đăng nhập vào kho quà lưu niệm HCMUE.</p></div>
        <label className="field">Tên đăng nhập<input name="username" autoComplete="username" required maxLength={40}/></label>
        <label className="field">Mật khẩu<input name="password" type="password" autoComplete="current-password" required maxLength={128}/></label>
        {error && <div className="error-banner" role="alert">{error}</div>}
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button>
      </form>
    </div>
  </main>

  const status = error && <div role="alert" className="error-banner">{error} <button className="btn" onClick={refresh}>Thử lại</button></div>
  if (!state) return <main className="empty-state">{status || 'Đang tải kho…'}<button className="btn" onClick={logout}>Đăng xuất</button></main>
  return <Workspace {...{ state, refresh, logout, busy, status, clear }}/>
}

export function PasswordDialog({ close, clear }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(event) {
    event.preventDefault()
    const { currentPassword, newPassword, confirm } = Object.fromEntries(new FormData(event.currentTarget))
    if (confirm !== newPassword) { setError('Mật khẩu xác nhận không khớp.'); return }
    setBusy(true)
    try {
      await send('/auth/change-password', { currentPassword, newPassword }, 'PUT')
      clear('Đã đổi mật khẩu. Vui lòng đăng nhập lại.')
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return <Modal title="Đổi mật khẩu" onClose={close}>
    <form className="issue-panel" onSubmit={save}>
      <label className="field">Mật khẩu hiện tại<input type="password" required name="currentPassword" autoComplete="current-password"/></label>
      <label className="field">Mật khẩu mới (10–128 ký tự)<input type="password" minLength={10} maxLength={128} required name="newPassword" autoComplete="new-password"/></label>
      <label className="field">Xác nhận mật khẩu<input type="password" required name="confirm" autoComplete="new-password"/></label>
      {error && <div className="error-banner" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={busy}>Lưu mật khẩu</button>
    </form>
  </Modal>
}
