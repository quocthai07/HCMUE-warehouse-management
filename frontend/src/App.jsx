import { useCallback, useEffect, useState } from 'react'
import { ROLE_LABELS, SESSION_EXPIRED_EVENT, clearSession, currentUser, getToken, logout, readInventory } from './api.js'
import Icon from './Icon.jsx'
import InventoryPage from './InventoryPage.jsx'
import LoginPage from './LoginPage.jsx'
import Modal from './Modal.jsx'
import Overview from './Overview.jsx'
import ServerIssues from './features/issues/ServerIssues.jsx'
import ServerReceipts from './features/receipts/ServerReceipts.jsx'
import ServerRequests from './features/requests/ServerRequests.jsx'
import { listRequests } from './features/requests/requestApi.js'
import { REQUEST_STATUS_LABELS } from './features/requests/requestFormat.js'
import './documents.css'
import './session.css'

const STAFF = ['CLERK', 'MANAGER']
const ALL = ['REQUESTER', ...STAFF]
// Menu theo vai trò. Máy chủ vẫn kiểm tra quyền ở từng API.
const pages = {
  dashboard: { label: 'Tổng quan', icon: 'dashboard', roles: ALL, description: '' },
  inventory: { label: 'Tồn kho', icon: 'box', roles: ALL, description: 'Tra cứu tồn thực tế, lượng giữ chỗ và tồn khả dụng của từng mặt hàng.' },
  requests: { label: 'Đề xuất cấp quà', icon: 'request', roles: ALL, description: 'Lập, tra cứu và xét duyệt đề xuất cấp quà.' },
  issues: { label: 'Xuất hàng', icon: 'outbound', roles: STAFF, description: 'Lập, duyệt và bàn giao phiếu xuất kho.' },
  receipts: { label: 'Nhập kho', icon: 'inbox', roles: STAFF, description: 'Đối chiếu chứng từ giao hàng, cách ly hàng lỗi và duyệt cộng tồn hàng đạt chuẩn.' },
}

function readRoute() {
  const [page, mode] = window.location.hash.slice(1).split('/')
  return { page: Object.hasOwn(pages, page) ? page : 'dashboard', mode }
}

export default function App() {
  const [session, setSession] = useState(() => ({ status: getToken() ? 'checking' : 'anonymous', user: null, notice: '' }))

  // Tải lại trang: xác minh token của thẻ này với máy chủ để luôn hiển thị đúng người.
  useEffect(() => {
    if (session.status !== 'checking') return
    const controller = new AbortController()
    currentUser(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(user => setSession({ status: 'ready', user, notice: '' }))
      .catch(error => {
        if (controller.signal.aborted) return
        if (error.status !== 401) clearSession()
        setSession({ status: 'anonymous', user: null, notice: error.status === 401 ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' : error.message })
      })
    return () => controller.abort()
  }, [session.status])

  useEffect(() => {
    const expired = () => setSession({ status: 'anonymous', user: null, notice: 'Phiên đăng nhập đã hết hạn hoặc đã bị thu hồi. Vui lòng đăng nhập lại.' })
    window.addEventListener(SESSION_EXPIRED_EVENT, expired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, expired)
  }, [])

  async function signOut() {
    let notice = ''
    try {
      await logout()
    } catch {
      notice = 'Đã xóa phiên trên trình duyệt này, nhưng máy chủ chưa xác nhận đăng xuất.'
    }
    window.location.hash = ''
    setSession({ status: 'anonymous', user: null, notice })
  }

  if (session.status === 'checking') return <main className="empty-state">Đang kiểm tra phiên đăng nhập…</main>
  if (session.status === 'anonymous') {
    return <LoginPage notice={session.notice} onLogin={user => setSession({ status: 'ready', user, notice: '' })} />
  }
  return <Workspace key={session.user.id} user={session.user} onLogout={signOut} />
}

function Workspace({ user, onLogout }) {
  const [route, setRoute] = useState(readRoute)
  const [dialog, setDialog] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const page = pages[route.page].roles.includes(user.role) ? route.page : 'dashboard'
  const info = pages[page]

  useEffect(() => {
    const updateRoute = () => { setRoute(readRoute()); setExpanded(false); setDialog('') }
    const shortcuts = event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setDialog('search')
        setExpanded(false)
      }
    }
    window.addEventListener('hashchange', updateRoute)
    window.addEventListener('keydown', shortcuts)
    return () => {
      window.removeEventListener('hashchange', updateRoute)
      window.removeEventListener('keydown', shortcuts)
    }
  }, [])

  useEffect(() => {
    document.title = info.label + ' | Kho quà lưu niệm HCMUE'
    window.scrollTo(0, 0)
  }, [info.label, route.mode])

  const navigate = useCallback((nextPage, mode) => {
    window.location.hash = nextPage + (mode ? '/' + mode : '')
    setExpanded(false)
    setDialog('')
  }, [])

  async function signOut() {
    setSigningOut(true)
    await onLogout()
  }

  const initials = user.username.replace(/^demo_/, '').slice(0, 2).toUpperCase()
  return (
    <div className="app-shell" onKeyDown={event => { if (event.key === 'Escape' && expanded) setExpanded(false) }}>
      <a className="skip-link" href="#main-content" onClick={event => {
        event.preventDefault()
        document.getElementById('main-content')?.focus()
      }}>Đến nội dung chính</a>
      <Sidebar role={user.role} current={page} expanded={expanded} onClose={() => setExpanded(false)} onLogout={signOut} signingOut={signingOut} />
      <div className="workspace" inert={expanded}>
        <header className="topbar">
          <button type="button" className="icon-button mobile-menu" aria-label="Mở điều hướng" aria-controls="workspace-navigation" aria-expanded={expanded} onClick={() => setExpanded(open => !open)}><Icon name="menu" /></button>
          <span className="location"><Icon name="campus" size={22} />Kho Trung tâm CS1</span>
          <button className="global-search" aria-label="Tìm kiếm nhanh" onClick={() => setDialog('search')}>
            <Icon name="search" size={19} /><span>Tìm kiếm nhanh...</span><kbd>Ctrl K</kbd>
          </button>
          <button className="icon-button bell" aria-label="Thông báo" onClick={() => setDialog('alerts')}><Icon name="bell" size={22} /></button>
          <div className="profile profile-static">
            <span className="profile-avatar" aria-hidden="true">{initials}</span>
            <span className="profile-info">{user.username}<small>{ROLE_LABELS[user.role]} · Kho Trung tâm CS1</small></span>
          </div>
        </header>
        <main id="main-content" className="workspace-content" tabIndex={-1}>
          {page !== 'dashboard' && <div className="page-header"><h1>{info.label}</h1><p>{info.description}</p></div>}
          {page === 'dashboard' ? <Overview user={user} navigate={navigate} />
            : page === 'inventory' ? <InventoryPage key={route.mode || ''} role={user.role} initialSearch={route.mode?.startsWith('sku-') ? route.mode.slice(4) : ''} lowOnly={route.mode === 'low'} />
            : page === 'requests' ? <ServerRequests role={user.role} mode={route.mode} navigate={navigate} onOpenIssue={issueId => navigate('issues', String(issueId))} onCreateIssue={request => navigate('issues', 'from-' + request.id)} />
            : page === 'receipts' ? <ServerReceipts role={user.role} mode={route.mode} navigate={navigate} />
            : <ServerIssues role={user.role} mode={route.mode} navigate={navigate} />}
          <footer className="workspace-footer"><span>HCMUE · Kho quà lưu niệm</span><span>Kho Trung tâm CS1</span></footer>
        </main>
      </div>
      {dialog && <Lookup key={dialog} type={dialog} role={user.role} userId={user.id} navigate={navigate} onClose={() => setDialog('')} />}
    </div>
  )
}

function Sidebar({ role, current, expanded, onClose, onLogout, signingOut }) {
  useEffect(() => {
    if (expanded) document.querySelector('.brand .mobile-menu')?.focus()
  }, [expanded])
  const links = Object.entries(pages).filter(([, item]) => item.roles.includes(role))
  return <>
    {expanded && <button className="menu-overlay" aria-label="Đóng điều hướng" onClick={onClose} />}
    <aside id="workspace-navigation" className={'sidebar' + (expanded ? ' sidebar-open' : '')}>
      <div className="brand">
        <img alt="" width="43" height="43" src="/warehouse/logo.svg" />
        <div>HCMUE<small>Kho quà lưu niệm</small></div>
        <button className="icon-button mobile-menu" aria-label="Đóng menu" onClick={onClose}><Icon name="close" /></button>
      </div>
      <nav aria-label="Điều hướng kho">
        <div className="nav-group">
          <span className="nav-group-title">Nghiệp vụ kho</span>
          {links.map(([id, item]) => <a key={id} href={'#' + id} onClick={onClose} className={'nav-link' + (current === id ? ' nav-active' : '')} aria-current={current === id ? 'page' : undefined}>
            <Icon name={item.icon} /><span>{item.label}</span>
          </a>)}
        </div>
      </nav>
      <div className="campus" />
      <div className="sidebar-foot">
        <button type="button" className="nav-link" onClick={onLogout} disabled={signingOut}>
          <Icon name="logout" />{signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
        </button>
      </div>
    </aside>
  </>
}

// Tìm nhanh (Ctrl K) và Thông báo dùng chung dữ liệu tồn kho và BM02 trong phạm vi vai trò.
function Lookup({ type, role, userId, navigate, onClose }) {
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const alerts = type === 'alerts'
  const staff = STAFF.includes(role)

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    Promise.all([readInventory(signal), listRequests(signal)])
      .then(([items, requests]) => { if (!controller.signal.aborted) setData({ items, requests }) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [])

  let rows = []
  if (data) {
    const items = data.items
      .filter(item => !alerts || (staff && item.isLowStock))
      .map(item => ({
        key: 'sku-' + item.sku, icon: 'box', title: item.name, code: item.sku,
        note: alerts ? `Tồn thấp · còn ${item.onHand} ${item.unit}, ngưỡng ${item.minimumStock}` : `${item.category} · khả dụng ${item.available}`,
        go: () => navigate('inventory', 'sku-' + item.sku),
      }))
    const wanted = request => !alerts
      || (role === 'MANAGER' && request.status === 'PENDING')
      || (role === 'CLERK' && request.status === 'APPROVED' && request.issueId == null)
      || (role === 'REQUESTER' && request.requesterId === userId && request.status !== 'PENDING')
    const requests = data.requests.filter(wanted).map(request => ({
      key: request.code, icon: 'request', title: request.purpose, code: request.code,
      note: `${REQUEST_STATUS_LABELS[request.status] ?? request.status} · ${request.receiver}`,
      go: () => navigate('requests', String(request.id)),
    }))
    const text = search.trim().toLowerCase()
    rows = [...requests, ...items].filter(row => (row.code + ' ' + row.title + ' ' + row.note).toLowerCase().includes(text))
  }

  return <Modal title={alerts ? 'Thông báo' : 'Tìm kiếm nhanh'} onClose={onClose}>
    {!alerts && <label className="field"><span className="sr-only">Từ khóa</span>
      <input type="search" placeholder="Tìm theo mã SKU, mã DX hoặc mục đích" value={search} onChange={event => setSearch(event.target.value)} />
    </label>}
    {error && <p className="error-banner" role="alert">{error}</p>}
    <div className="lookup-results">
      {!data && !error && <p className="empty-state">Đang tải…</p>}
      {rows.map(row => <button key={row.key} onClick={row.go}>
        <Icon name={row.icon} /><span>{row.title}<small>{row.code} · {row.note}</small></span><Icon name="chevron" size={16} />
      </button>)}
      {data && !rows.length && <p className="empty-state">{alerts ? 'Chưa có thông báo.' : 'Không có kết quả phù hợp.'}</p>}
    </div>
  </Modal>
}
