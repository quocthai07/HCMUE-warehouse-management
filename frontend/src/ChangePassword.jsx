import { useState } from 'react'
import Icon from './Icon.jsx'
import AccountIdentity from './AccountIdentity.jsx'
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
    field: key => ({ required: true, maxLength: 128, disabled: busy, value: form[key],
      onChange: event => { setForm({ ...form, [key]: event.target.value }); setError('') } }),
    message: error && <p className="error-banner" role="alert">{error}</p>,
  }
}

const fields = [
  ['current', 'Mật khẩu hiện tại', 'Nhập mật khẩu hiện tại'],
  ['next', 'Mật khẩu mới', 'Nhập mật khẩu mới'],
  ['confirm', 'Xác nhận mật khẩu mới', 'Nhập lại mật khẩu mới'],
]

export default function ChangePassword({ user, onChanged }) {
  const { form, field, busy, submit, reset, message } = usePasswordForm(onChanged)
  const [visible, setVisible] = useState({})
  const manager = user.role === 'MANAGER'
  const rules = [
    ['Từ 8 đến 128 ký tự', !newPasswordProblem(form.next)],
    ['Khác mật khẩu hiện tại', form.next !== '' && form.next !== form.current],
    ['Khớp với phần xác nhận', form.next !== '' && form.next === form.confirm],
  ]
  return <div className={'document-page account-page' + (manager ? '' : ' personal-password')}>
    <PageHeader title="Đổi mật khẩu" note={manager ? 'Quản lý thông tin đăng nhập của bạn.' : 'Cập nhật mật khẩu cá nhân'} />
    <div className={manager ? 'password-layout' : undefined}>
      <form className="panel password-panel" onSubmit={submit} noValidate>
        <h2>{manager ? 'Thông tin bảo mật' : 'Thông tin mật khẩu'}</h2>
        {fields.map(([key, label, placeholder]) => <div key={key} className="field">
          <label htmlFor={'password-' + key}>{label}{!manager && ' *'}</label>
          <span className="password-field">
            <input {...field(key)} id={'password-' + key} type={visible[key] ? 'text' : 'password'}
              autoComplete={key === 'current' ? 'current-password' : 'new-password'}
              placeholder={key === 'next' && manager ? 'Từ 8 đến 128 ký tự' : placeholder} />
            <button type="button" className="icon-button" disabled={busy}
              aria-label={(visible[key] ? 'Ẩn ' : 'Hiện ') + label.toLowerCase()} aria-pressed={!!visible[key]}
              onClick={() => setVisible(value => ({ ...value, [key]: !value[key] }))}>
              <Icon name={visible[key] ? 'eyeOff' : 'eye'} size={19} />
            </button>
          </span>
        </div>)}
        {message}
        <div className="request-info-actions">
          {manager && <button type="button" className="btn" disabled={busy} onClick={() => { reset(); setVisible({}) }}>Hủy</button>}
          <button className="btn btn-primary" disabled={busy}>
            {manager ? <Icon name="check" size={18} /> : <img src="/warehouse/material/save.svg" alt="" />}
            {busy ? 'Đang lưu…' : manager ? 'Cập nhật mật khẩu' : 'Lưu mật khẩu'}
          </button>
        </div>
      </form>
      {manager && <aside className="panel password-side">
        <div className="password-account"><AccountIdentity user={user} /></div>
        <h2>Yêu cầu mật khẩu</h2>
        <ul className="password-rules">{rules.map(([text, ok]) => <li key={text} className={ok ? 'ok' : ''}>
          <Icon name={ok ? 'check' : 'info'} size={18} />{text}<span className="sr-only">{ok ? ': đạt' : ': chưa đạt'}</span>
        </li>)}</ul>
        <p className="muted">Dùng mật khẩu riêng cho tài khoản quản lý kho.</p>
      </aside>}
    </div>
  </div>
}
