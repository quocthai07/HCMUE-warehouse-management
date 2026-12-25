import { useCallback, useEffect, useState } from 'react'
import { SESSION_EXPIRED_EVENT, clearSession, currentUser, getToken, logout, readInventory } from './api.js'
import Icon from './Icon.jsx'
import AccountIdentity from './AccountIdentity.jsx'
import InventoryPage from './InventoryPage.jsx'
import LoginPage from './LoginPage.jsx'
import Modal from './Modal.jsx'
import NotificationBell from './NotificationBell.jsx'
import { ActionFeedbackContext } from './useActionFeedback.js'
import Overview from './Overview.jsx'
import ClerkOverview from './ClerkOverview.jsx'
import ServerIssues from './features/issues/ServerIssues.jsx'
import ServerReceipts from './features/receipts/ServerReceipts.jsx'
import ServerRequests from './features/requests/ServerRequests.jsx'
import NextApproval from './features/approvals/NextApproval.jsx'
import Approvals from './features/approvals/Approvals.jsx'
import StockReport from './features/reports/StockReport.jsx'
import { listStocktakes, STOCKTAKE_STATUS_LABELS } from './features/stocktake/stocktakeApi.js'
import './workflows.css'
import Stocktake from './features/stocktake/Stocktake.jsx'
import ChangePassword from './ChangePassword.jsx'
import Users from './features/admin/Users.jsx'
import AuditLog from './features/admin/AuditLog.jsx'
import { listIssues } from './features/issues/issueApi.js'
import { ISSUE_STATUS_LABELS } from './features/issues/issueFormat.js'
import { listReceipts, RECEIPT_STATUS_LABELS } from './features/receipts/receiptApi.js'
import { Permissions } from './features/admin/AdminPages.jsx'
import ManagerOverview from './features/admin/ManagerOverview.jsx'
import PricedDocumentForm from './features/admin/PricedDocumentForm.jsx'
import Suppliers from './features/admin/Suppliers.jsx'
import { listRequests } from './features/requests/requestApi.js'
import { REQUEST_STATUS_LABELS } from './features/requests/requestFormat.js'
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
  stocktake: { label: 'Kiểm kê', icon: 'shield', roles: STAFF },
  approvals: { label: 'Hàng chờ xét duyệt', icon: 'approve', roles: ['MANAGER'] },
  reports: { label: 'Báo cáo tồn kho', icon: 'report', roles: ['MANAGER'] },
  suppliers: { label: 'Nhà cung cấp', icon: 'warehouse', roles: STAFF },
  users: { label: 'Người dùng', icon: 'users', roles: ['MANAGER'], account: true },
  permissions: { label: 'Cấp quyền', icon: 'shield', roles: ['MANAGER'], account: true },
  audit: { label: 'Nhật ký', icon: 'history', roles: ['MANAGER'], account: true },
  password: { label: 'Đổi mật khẩu', icon: 'lock', roles: ALL, account: true },
}

// Thứ tự menu của quản lý theo bản thiết kế; các trang duyệt đề nghị và danh mục giữ lại phía sau.
const MANAGER_ORDER = ['dashboard', 'approvals', 'receipts', 'issues', 'stocktake', 'reports', 'suppliers', 'requests', 'catalog', 'inventory']

function readRoute() {
  const [path, query = ''] = window.location.hash.slice(1).split('?')
  const [page, mode] = path.split('/')
  const back = new URLSearchParams(query).get('back')
  return { page: Object.hasOwn(pages, page) ? page : 'dashboard', mode, query,
    back: /^(approvals|reports)(\?|$)/.test(back || '') ? back : null }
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
    let notice = 'Đã đăng xuất thành công.'
    let signedOut = false
    try {
      await logout()
      signedOut = true
    } catch {
      notice = 'Đã xóa phiên trên trình duyệt này, nhưng máy chủ chưa xác nhận đăng xuất.'
    }
    window.location.hash = ''
    setSession({ status: 'anonymous', user: null, notice, signedOut })
  }

  function passwordChanged() {
    window.location.hash = ''
    setSession({ status: 'anonymous', user: null, notice: 'Đã đổi mật khẩu. Vui lòng đăng nhập lại bằng mật khẩu mới.', signedOut: true })
  }

  if (session.status === 'checking') return <main className="empty-state">Đang kiểm tra phiên đăng nhập…</main>
  if (session.status === 'anonymous') {
    return <LoginPage notice={session.notice} signedOut={session.signedOut} onLogin={user => setSession({ status: 'ready', user, notice: 'Đăng nhập thành công' })} />
  }
  return <Workspace key={session.user.id} user={session.user} onPasswordChanged={passwordChanged} welcome={session.notice} onLogout={signOut} />
}

function ActionNotice({ message }) {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 5500)
    return () => window.clearTimeout(timer)
  }, [])
  if (!visible) return null
  return <div className="toast-region">
    <div className="toast">
      <Icon name="check" />
      <span role="status">{message}</span>
      <button className="icon-button" type="button" aria-label="Đóng thông báo kết quả" onClick={() => setVisible(false)}>
        <Icon name="close" size={18} />
      </button>
    </div>
  </div>
}

function Workspace({ user, onLogout, onPasswordChanged, welcome }) {
  const [route, setRoute] = useState(readRoute)
  const [dialog, setDialog] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [feedback, setFeedback] = useState({ message: welcome, id: 0, revision: 0 })
  const notify = useCallback((message, { refresh = true } = {}) => {
    setFeedback(prev => ({ message, id: prev.id + 1, revision: refresh ? prev.revision + 1 : prev.revision }))
  }, [])
  const [feedVersion, setFeedVersion] = useState(0)
  const onFeedChange = useCallback(() => setFeedVersion(value => value + 1), [])
  const [detailVersion, setDetailVersion] = useState(0)
  const page = pages[route.page].roles.includes(user.role) ? route.page : 'dashboard'
  const info = pages[page]
  const origin = user.role === 'MANAGER' && route.mode && route.back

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
          <button type="button" className="location" aria-haspopup="dialog" onClick={() => setDialog('location')}>
            <img src="/warehouse/material/campus.svg" alt="" />Kho Trung tâm CS1<img src="/warehouse/material/caret.svg" alt="" />
          </button>
          <button className="global-search" aria-label="Tìm kiếm nhanh" onClick={() => setDialog('search')}>
            <img alt="" src="/warehouse/material/search.svg" /><span>Tìm kiếm nhanh...</span><kbd>Ctrl K</kbd>
          </button>
          <NotificationBell user={user} onFeedChange={onFeedChange} open={dialog === 'alerts'} revision={feedback.revision}
            onOpen={() => setDialog('alerts')} onClose={() => setDialog('')}
            navigate={(target, mode) => {
              // Tải lại danh sách và chi tiết nếu thông báo thuộc trang đang mở.
              if (page === target) setDetailVersion(v => v + 1)
              navigate(target, mode)
            }} />
          <button type="button" className="profile" aria-label="Tài khoản của tôi" aria-haspopup="dialog" onClick={() => setDialog('account')}>
            <AccountIdentity user={user} compact />
            <img src="/warehouse/material/drop.svg" alt="" />
          </button>
        </header>
        <ActionFeedbackContext.Provider value={notify}>
          <main key={detailVersion} id="main-content" className="workspace-content" tabIndex={-1}>
            {origin && <div className="wh-buttons wh-return"><button className="table-link" onClick={() => navigate(origin)}>
              <Icon name="back" size={17}/> {origin.startsWith('reports') ? 'Trở về báo cáo' : 'Trở về hàng chờ'}
            </button>
              {origin.startsWith('approvals') && <NextApproval key={route.page + route.mode} page={page} mode={route.mode} origin={origin} navigate={navigate}/>}
            </div>}
            {page === 'dashboard' ? (user.role === 'CLERK' ? <ClerkOverview revision={feedVersion} navigate={navigate} /> : user.role === 'MANAGER' ? <ManagerOverview revision={feedVersion} navigate={navigate} /> : <Overview revision={feedVersion} navigate={navigate} />)
              : user.role === 'MANAGER' && route.mode === 'new' && (page === 'receipts' || page === 'issues')
                ? <PricedDocumentForm key={page} type={page.slice(0, -1)} user={user} onBack={() => navigate(page)} />
              : page === 'catalog' || page === 'inventory' ? <InventoryPage key={page === 'catalog' ? page : page + (route.mode || '')} mode={route.mode} view={page} user={user} role={user.role} navigate={navigate}
                initialSearch={route.mode?.startsWith('sku-') ? route.mode.slice(4) : ''} lowOnly={route.mode === 'low'} />
              : page === 'requests' ? <ServerRequests role={user.role} username={user.username} mode={route.mode} navigate={navigate} onOpenIssue={issueId => navigate('issues', String(issueId))} onCreateIssue={request => navigate('issues', 'from-' + request.id)} />
              : page === 'receipts' ? <ServerReceipts role={user.role} mode={route.mode} navigate={navigate} />
              : page === 'approvals' ? <Approvals query={route.query} navigate={navigate} revision={feedVersion}/>
              : page === 'reports' ? <StockReport user={user} query={route.query} navigate={navigate}/>
              : page === 'stocktake' ? <Stocktake key={route.mode} user={user} mode={route.mode} query={origin ? '' : route.query} revision={feedVersion} navigate={navigate} />
              : page === 'password' ? <ChangePassword user={user} onChanged={onPasswordChanged} />
              : page === 'suppliers' ? <Suppliers navigate={navigate}/>
              : page === 'users' ? <Users key={route.mode} initialId={route.mode} user={user} navigate={navigate} />
              : page === 'audit' ? <AuditLog key={route.mode} navigate={navigate} sku={route.mode?.startsWith('sku-') ? route.mode.slice(4) : ''}/>
              : page === 'permissions' ? <Permissions initialRole={route.mode} navigate={navigate} />
              : <ServerIssues role={user.role} mode={route.mode} navigate={navigate} />}
          </main>
        </ActionFeedbackContext.Provider>
        {feedback.message && <ActionNotice key={feedback.id} message={feedback.message} />}
      </div>
      {dialog === 'account' && <Modal title="Tài khoản của tôi" className="account-dialog" onClose={() => setDialog('')}>
        <div className="account-details"><AccountIdentity user={user} /></div>
        <div className="request-actions">
          <button className="btn" onClick={() => navigate('password')}><Icon name="lock" size={18} />Đổi mật khẩu</button>
          <button className="btn btn-secondary" disabled={signingOut} onClick={signOut}><Icon name="logout" size={18} />Đăng xuất</button>
        </div>
      </Modal>}
      {dialog === 'location' && <Modal title="Kho Trung tâm CS1" className="account-dialog" onClose={() => setDialog('')}>
        <div className="location-info">
          <img src="/warehouse/material/campus.svg" alt="" />
          <div>Kho quà lưu niệm HCMUE<p className="muted">280 An Dương Vương, TP. Hồ Chí Minh</p></div>
        </div>
        <div className="request-actions"><button className="btn btn-primary" onClick={() => setDialog('')}>Đã hiểu</button></div>
      </Modal>}
      {dialog === 'search' && <SearchLookup role={user.role} navigate={navigate} onClose={() => setDialog('')} />}
    </div>
  )
}

const navImages = {
  dashboard: 'dashboard.png', catalog: 'grid.svg', inventory: 'inventory.svg', requests: 'request.svg',
  receipts: 'receipt.svg', issues: 'issue.svg', stocktake: 'count.svg', password: 'lock.svg',
}

function navigationLinks(role) {
  const links = Object.entries(pages).filter(([, item]) => item.roles.includes(role))
  if (role === 'REQUESTER') links.splice(links.findIndex(([id]) => id === 'requests'), 1,
    ['requests/new', { label: 'Lập đề nghị', icon: 'upload' }], ['requests', { ...pages.requests, label: 'Đề nghị của tôi' }])
  if (role === 'MANAGER') links.sort(([a], [b]) => (MANAGER_ORDER.indexOf(a) + 1 || 99) - (MANAGER_ORDER.indexOf(b) + 1 || 99))
  return links
}

function Sidebar({ role, current, expanded, onClose, onLogout, signingOut }) {
  useEffect(() => {
    if (expanded) document.querySelector('.brand .mobile-menu')?.focus()
  }, [expanded])
  const links = navigationLinks(role)
  const group = (title, items) => <div className="nav-group">
    <span className="nav-group-title">{title}</span>
    {items.map(([id, item]) => <a key={id} href={'#' + id} onClick={onClose} className={'nav-link' + (current === id ? ' nav-active' : '')} aria-current={current === id ? 'page' : undefined}>
      {navImages[id] ? <span className="nav-image"><img alt="" src={'/warehouse/material/' + navImages[id]} /></span> : <Icon name={item.icon} />}
      <span>{item.label}</span>
    </a>)}
  </div>
  return <>
    {expanded && <button className="menu-overlay" aria-label="Đóng điều hướng" onClick={onClose} />}
    <aside id="workspace-navigation" data-role={role} className={'sidebar' + (expanded ? ' sidebar-open' : '')}>
      <div className="brand">
        <img alt="" width="43" height="43" src="/warehouse/material/logo.png" />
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
          <span className="nav-image"><img alt="" src="/warehouse/material/signout.svg" /></span>{signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
        </button>
      </div>
    </aside>
  </>
}

// Chỉ tải thêm phiếu nhập, xuất và kiểm kê cho các vai trò kho.
function SearchLookup({ role, navigate, onClose }) {
  const staff = STAFF.includes(role)
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    Promise.all([readInventory(signal), listRequests(signal),
      staff ? listIssues(signal) : [], staff ? listReceipts(signal) : [], staff ? listStocktakes('', signal) : []])
      .then(([items, requests, issues, receipts, counts]) => { if (!controller.signal.aborted) setData({ items, requests, issues, receipts, counts }) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [staff])

  let rows = []
  if (data) {
    const items = data.items.map(item => ({
      key: 'sku-' + item.sku, icon: 'box', title: item.name, code: item.sku,
      note: `${item.category} · khả dụng ${item.available}`,
      go: () => navigate('inventory', 'sku-' + item.sku),
    }))
    const requests = data.requests.map(request => ({
      key: request.code, icon: 'request', title: request.purpose, code: request.code,
      note: `${REQUEST_STATUS_LABELS[request.status] ?? request.status} · ${request.receiver}`,
      go: () => navigate('requests', String(request.id)),
    }))
    const issues = data.issues.map(issue => ({
      key: issue.code, icon: 'upload', title: issue.purpose, code: issue.code,
      note: [ISSUE_STATUS_LABELS[issue.status], issue.requestCode, issue.receiver].join(' · '),
      go: () => navigate('issues', String(issue.id)),
    }))
    const receipts = data.receipts.map(receipt => ({
      key: receipt.code, icon: 'download', title: receipt.supplierName, code: receipt.code,
      note: [RECEIPT_STATUS_LABELS[receipt.status], receipt.deliveryNote].filter(Boolean).join(' · '),
      go: () => navigate('receipts', String(receipt.id)),
    }))
    const text = search.trim().toLowerCase()
    const counts = data.counts.map(count => ({
      key: count.code, icon: 'shield', title: count.area, code: count.code,
      note: STOCKTAKE_STATUS_LABELS[count.status], go: () => navigate('stocktake', String(count.id)),
    }))
    rows = [...requests, ...issues, ...receipts, ...counts, ...items].filter(row => (row.code + ' ' + row.title + ' ' + row.note).toLowerCase().includes(text))
  }

  const shortcuts = navigationLinks(role).filter(([, item]) => item.label.toLowerCase().includes(search.trim().toLowerCase()))
  return <Modal title="Tìm kiếm nhanh" className="search-dialog" onClose={onClose}>
    <label className="field"><span className="sr-only">Từ khóa</span>
      <input type="search" placeholder="Tìm chức năng, chứng từ, SKU…" value={search} onChange={event => setSearch(event.target.value)} />
    </label>
    {error && <p className="error-banner" role="alert">{error}</p>}
    <div className="lookup-results" key={search} role="region" aria-label="Kết quả tìm nhanh">
      {shortcuts.map(([id, item]) => <button key={id} type="button" onClick={() => navigate(id)}>
        <Icon name={item.icon} /><span>{item.label}</span><Icon name="chevron" size={16} />
      </button>)}
      {!data && !error && <p className="empty-state">Đang tải…</p>}
      {rows.map(row => <button key={row.key} type="button" onClick={row.go}>
        <Icon name={row.icon} /><span>{row.title}<small>{row.code} · {row.note}</small></span><Icon name="chevron" size={16} />
      </button>)}
      {data && !shortcuts.length && !rows.length && <p className="empty-state">Không có kết quả phù hợp.</p>}
    </div>
  </Modal>
}
