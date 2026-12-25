import { useState } from 'react'
import { login } from './api.js'
import Icon from './Icon.jsx'
import './session.css'

const REMEMBER_KEY = 'hcmue-warehouse-username'
const SAMPLE_ACCOUNTS = [
  ['demo_yeucau', 'Người yêu cầu'],
  ['demo_thukho', 'Thủ kho'],
  ['demo_quanly', 'Quản lý kho'],
]

function rememberedName() {
  try {
    return localStorage.getItem(REMEMBER_KEY) ?? ''
  } catch {
    return ''
  }
}

function LoginBrand() {
  return <div className="brand">
    <img src="/warehouse/material/logo.png" width="43" height="43" alt="" />
    <div>HCMUE<small>Kho quà lưu niệm</small></div>
  </div>
}

export default function LoginPage({ onLogin, notice, signedOut }) {
  const [username, setUsername] = useState(rememberedName)
  const [remember, setRemember] = useState(() => rememberedName() !== '')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    const password = String(new FormData(event.currentTarget).get('password'))
    const name = username.trim()
    setError('')
    setBusy(true)
    try {
      const user = await login(name, password)
      try {
        if (remember) localStorage.setItem(REMEMBER_KEY, name)
        else localStorage.removeItem(REMEMBER_KEY)
      } catch {
        // Không ghi nhớ được tên đăng nhập thì vẫn cho vào kho.
      }
      onLogin(user)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <main className="login-page">
      <div className="login-brand">
        <LoginBrand />
        <div className="login-slogan">
          <p>Mỗi món quà,<br /><span>một dấu ấn HCMUE.</span></p>
          <small>Trường Đại học Sư phạm TP. Hồ Chí Minh</small>
        </div>
        <div className="campus" />
      </div>

      <div className="login-body">
        <form onSubmit={submit}>
          <LoginBrand />
          <div>
            <h1>Chào mừng trở lại</h1>
            <p className="muted">Đăng nhập vào kho quà lưu niệm HCMUE.</p>
          </div>
          {notice && !error && <p className={signedOut ? 'login-notice success' : 'login-notice'} role="status">{notice}</p>}

          <label className="field">
            Tên đăng nhập
            <input
              name="username"
              autoComplete="username"
              required
              maxLength={50}
              value={username}
              onChange={event => setUsername(event.target.value)}
              autoFocus={!username}
            />
          </label>

          <label className="field">
            Mật khẩu
            <span className="password-field">
              <input
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                maxLength={128}
                autoFocus={!!username}
              />
              <button
                type="button"
                className="icon-button"
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                aria-pressed={showPassword}
                onClick={() => setShowPassword(value => !value)}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={19} />
              </button>
            </span>
          </label>

          <label className="login-remember">
            <input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />
            Ghi nhớ tên đăng nhập
          </label>

          {error && <div className="error-banner" role="alert">{error}</div>}
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button>

          <div className="login-hint">
            <Icon name="info" size={19} />
            <div>
              <strong>Tài khoản mẫu</strong>
              <p>Chọn một vai trò để điền tên đăng nhập, rồi nhập mật khẩu demo.</p>
              <div className="login-samples">
                {SAMPLE_ACCOUNTS.map(([name, label]) => (
                  <button type="button" key={name} onClick={() => setUsername(name)} aria-pressed={username === name}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </form>
      </div>
    </main>
  )
}
