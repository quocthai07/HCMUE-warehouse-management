import { useCallback, useEffect, useState } from 'react'
import { ROLE_LABELS, SESSION_EXPIRED_EVENT, clearSession, currentUser, getToken, logout, readInventory } from './api.js'
import Icon from './Icon.jsx'
import InventoryPage from './InventoryPage.jsx'
import LoginPage from './LoginPage.jsx'
import Modal from './Modal.jsx'
import { alertKeys, countUnseen, listNotifications, markSeen, notificationText, pickAlerts } from './alerts.js'
import Overview from './Overview.jsx'
import ClerkOverview from './ClerkOverview.jsx'
import ServerIssues from './features/issues/ServerIssues.jsx'
import ServerReceipts from './features/receipts/ServerReceipts.jsx'
import ServerRequests from './features/requests/ServerRequests.jsx'
import Stocktake from './features/stocktake/Stocktake.jsx'
import ChangePassword from './ChangePassword.jsx'
import { Permissions } from './features/admin/AdminPages.jsx'
import AuditLog from './features/admin/AuditLog.jsx'
import ManagerOverview from './features/admin/ManagerOverview.jsx'
import PricedDocumentForm from './features/admin/PricedDocumentForm.jsx'
import Suppliers from './features/admin/Suppliers.jsx'
import Users from './features/admin/Users.jsx'
import { listRequests } from './features/requests/requestApi.js'
import { REQUEST_STATUS_LABELS, formatTime } from './features/requests/requestFormat.js'
import './documents.css'
import './session.css'

const STAFF = ['CLERK', 'MANAGER']
const ALL = ['REQUESTER', ...STAFF]
// Menu theo vai trò. Máy chủ vẫn kiểm tra quyền ở từng API.
// Mỗi trang tự vẽ tiêu đề (PageHeader) vì tiêu đề và nút thao tác đổi theo từng màn hình.
const pages = {
  dashboard: { label: 'Tổng quan', icon: 'dashboard', roles: ALL },
  catalog: { label: 'Danh mục quà', icon: 'grid', roles: STAFF },
  inventory: { label: 'Tra cứu tồn kho', icon: 'search', roles: ALL },
  requests: { label: 'Đề nghị cấp quà', icon: 'request', roles: ALL },
  receipts: { label: 'Nhập hàng', icon: 'download', roles: STAFF },
  issues: { label: 'Xuất hàng', icon: 'upload', roles: STAFF },
  stocktake: { label: 'Kiểm kê', icon: 'shield', roles: ['CLERK'] },
  suppliers: { label: 'Nhà cung cấp', icon: 'warehouse', roles: ['MANAGER'] },
  users: { label: 'Người dùng', icon: 'users', roles: ['MANAGER'], account: true },
  permissions: { label: 'Cấp quyền', icon: 'shield', roles: ['MANAGER'], account: true },
  audit: { label: 'Nhật ký', icon: 'history', roles: ['MANAGER'], account: true },
  password: { label: 'Đổi mật khẩu', icon: 'lock', roles: ALL, account: true },
}

// Thứ tự menu của quản lý theo bản thiết kế; các trang duyệt đề nghị và danh mục giữ lại phía sau.
const MANAGER_ORDER = ['dashboard', 'receipts', 'issues', 'suppliers', 'requests', 'catalog', 'inventory']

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

  function passwordChanged() {
    window.location.hash = ''
    setSession({ status: 'anonymous', user: null, notice: 'Đã đổi mật khẩu. Vui lòng đăng nhập lại bằng mật khẩu mới.' })
  }

  if (session.status === 'checking') return <main className="empty-state">Đang kiểm tra phiên đăng nhập…</main>
  if (session.status === 'anonymous') {
    return <LoginPage notice={session.notice} onLogin={user => setSession({ status: 'ready', user, notice: '' })} />
  }
  return <Workspace key={session.user.id} user={session.user} onLogout={signOut} onPasswordChanged={passwordChanged} />
}

function Workspace({ user, onLogout, onPasswordChanged }) {
  const [route, setRoute] = useState(readRoute)
  const [dialog, setDialog] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [unseen, setUnseen] = useState(0)
  const [visit, setVisit] = useState(0)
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

  // Chấm đỏ trên chuông: tải lại khi chuyển trang, khi quay lại thẻ, và mỗi 30 giây
  // vì ba vai trò thường mở song song ở ba thẻ.
  useEffect(() => {
    let controller
    const refresh = () => {
      if (document.visibilityState === 'hidden') return
      controller?.abort()
      controller = new AbortController()
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
      Promise.all([readInventory(signal), listNotifications(signal)])
        .then(([items, notifications]) => {
          if (!signal.aborted) setUnseen(countUnseen(alertKeys(pickAlerts({ items, notifications }, user.role)), user.id))
        })
        .catch(() => {}) // Lỗi mạng sẽ hiện khi người dùng mở danh sách thông báo.
    }
    refresh()
    const timer = setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      controller?.abort()
    }
  }, [user.role, user.id, route])

  const seeAlerts = useCallback(keys => {
    markSeen(keys, user.id)
    setUnseen(0)
  }, [user.id])

  const navigate = useCallback((nextPage, mode) => {
    window.location.hash = nextPage + (mode ? '/' + mode : '')
    setExpanded(false)
    setDialog('')
  }, [])

  // Phiếu trong thông báo có thể chính là phiếu đang mở: dựng lại trang để đọc trạng thái mới.
  const openDocument = useCallback((nextPage, mode) => {
    navigate(nextPage, mode)
    setVisit(value => value + 1)
  }, [navigate])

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
      <Sidebar role={user.role} current={page === 'requests' && route.mode === 'new' && user.role === 'REQUESTER' ? 'requests/new' : page} expanded={expanded} onClose={() => setExpanded(false)} onLogout={signOut} signingOut={signingOut} />
      <div className="workspace" inert={expanded}>
        <header className="topbar">
          <button type="button" className="icon-button mobile-menu" aria-label="Mở điều hướng" aria-controls="workspace-navigation" aria-expanded={expanded} onClick={() => setExpanded(open => !open)}><Icon name="menu" /></button>
          <span className="location"><Icon name="campus" size={22} />Kho Trung tâm CS1</span>
          <button className="global-search" aria-label="Tìm kiếm nhanh" onClick={() => setDialog('search')}>
            <Icon name="search" size={19} /><span>Tìm kiếm nhanh...</span><kbd>Ctrl K</kbd>
          </button>
          <button className={'icon-button bell' + (unseen ? ' unread' : '')} aria-label={unseen ? `Thông báo, ${unseen} mới` : 'Thông báo'} onClick={() => setDialog('alerts')}><Icon name="bell" size={22} /></button>
          <div className="profile profile-static">
            <span className="profile-avatar" aria-hidden="true">{initials}</span>
            <span className="profile-info">{user.username}<small>{ROLE_LABELS[user.role]}</small></span>
          </div>
        </header>
        <main key={visit} id="main-content" className="workspace-content" tabIndex={-1}>
          {page === 'dashboard' ? (user.role === 'CLERK' ? <ClerkOverview navigate={navigate} /> : user.role === 'MANAGER' ? <ManagerOverview navigate={navigate} /> : <Overview navigate={navigate} />)
            : user.role === 'MANAGER' && route.mode === 'new' && (page === 'receipts' || page === 'issues')
              ? <PricedDocumentForm key={page} type={page.slice(0, -1)} user={user} onBack={() => navigate(page)} />
            : page === 'catalog' || page === 'inventory' ? <InventoryPage key={page + (route.mode || '')} view={page} role={user.role} navigate={navigate}
              initialSearch={route.mode?.startsWith('sku-') ? route.mode.slice(4) : ''} lowOnly={route.mode === 'low'} />
            : page === 'requests' ? <ServerRequests role={user.role} username={user.username} mode={route.mode} navigate={navigate} onOpenIssue={issueId => navigate('issues', String(issueId))} onCreateIssue={request => navigate('issues', 'from-' + request.id)} />
            : page === 'receipts' ? <ServerReceipts role={user.role} mode={route.mode} navigate={navigate} />
            : page === 'stocktake' ? <Stocktake mode={route.mode} navigate={navigate} />
            : page === 'password' ? <ChangePassword user={user} onChanged={onPasswordChanged} />
            : page === 'suppliers' ? <Suppliers />
            : page === 'users' ? <Users user={user} navigate={navigate} />
            : page === 'permissions' ? <Permissions />
            : page === 'audit' ? <AuditLog />
            : <ServerIssues role={user.role} mode={route.mode} navigate={navigate} />}
        </main>
      </div>
      {dialog && <Lookup key={dialog} type={dialog} role={user.role} navigate={navigate} openDocument={openDocument} onClose={() => setDialog('')}
        onSeen={seeAlerts} />}
    </div>
  )
}

function Sidebar({ role, current, expanded, onClose, onLogout, signingOut }) {
  useEffect(() => {
    if (expanded) document.querySelector('.brand .mobile-menu')?.focus()
  }, [expanded])
  const links = Object.entries(pages).filter(([, item]) => item.roles.includes(role))
  // Người yêu cầu có thêm lối tắt "Lập đề nghị" (#requests/new) và gọi danh sách là "Đề nghị của tôi".
  if (role === 'REQUESTER') links.splice(links.findIndex(([id]) => id === 'requests'), 1,
    ['requests/new', { label: 'Lập đề nghị', icon: 'upload' }], ['requests', { ...pages.requests, label: 'Đề nghị của tôi' }])
  if (role === 'MANAGER') links.sort(([a], [b]) => (MANAGER_ORDER.indexOf(a) + 1 || 99) - (MANAGER_ORDER.indexOf(b) + 1 || 99))
  const group = (title, items) => <div className="nav-group">
    <span className="nav-group-title">{title}</span>
    {items.map(([id, item]) => <a key={id} href={'#' + id} onClick={onClose} className={'nav-link' + (current === id ? ' nav-active' : '')} aria-current={current === id ? 'page' : undefined}>
      <Icon name={item.icon} /><span>{item.label}</span>
    </a>)}
  </div>
  return <>
    {expanded && <button className="menu-overlay" aria-label="Đóng điều hướng" onClick={onClose} />}
    <aside id="workspace-navigation" className={'sidebar' + (expanded ? ' sidebar-open' : '')}>
      <div className="brand">
        <img alt="" width="43" height="43" src="/warehouse/logo.svg" />
        <div>HCMUE<small>Kho quà lưu niệm</small></div>
        <button className="icon-button mobile-menu" aria-label="Đóng menu" onClick={onClose}><Icon name="close" /></button>
      </div>
      <nav aria-label="Điều hướng kho">
        {group('Nghiệp vụ kho', links.filter(([, item]) => !item.account))}
        {group(role === 'MANAGER' ? 'Quản trị' : 'Tài khoản', links.filter(([, item]) => item.account))}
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

// Tìm nhanh (Ctrl K) tra tồn kho và BM02; Thông báo gồm việc trên các phiếu và tồn thấp, đều trong phạm vi vai trò.
function Lookup({ type, role, navigate, openDocument, onClose, onSeen }) {
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const alerts = type === 'alerts'

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    Promise.all([readInventory(signal), alerts ? listNotifications(signal) : listRequests(signal)])
      .then(([items, entries]) => { if (!controller.signal.aborted) setData(alerts ? pickAlerts({ items, notifications: entries }, role) : { items, requests: entries }) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [alerts, role])

  useEffect(() => {
    if (alerts && data) onSeen(alertKeys(data))
  }, [alerts, data, onSeen])

  let rows = []
  if (data) {
    const items = data.items.map(item => ({
        key: 'sku-' + item.sku, icon: 'box', title: item.name, code: item.sku,
        note: alerts ? `Tồn thấp · còn ${item.onHand} ${item.unit}, ngưỡng ${item.minimumStock}` : `${item.category} · khả dụng ${item.available}`,
        go: () => navigate('inventory', 'sku-' + item.sku),
      }))
    const documents = alerts ? data.notifications.map(entry => {
      const { page, mode, code, title, reason } = notificationText(entry)
      return {
        key: 'event-' + entry.id, icon: pages[page].icon, title, code,
        note: formatTime(entry.occurredAt) + (reason ? ' · ' + reason : ''), go: () => openDocument(page, mode),
      }
    }) : data.requests.map(request => ({
      key: request.code, icon: 'request', title: request.purpose, code: request.code,
      note: `${REQUEST_STATUS_LABELS[request.status] ?? request.status} · ${request.receiver}`,
      go: () => navigate('requests', String(request.id)),
    }))
    const text = search.trim().toLowerCase()
    rows = [...documents, ...items].filter(row => (row.code + ' ' + row.title + ' ' + row.note).toLowerCase().includes(text))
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
