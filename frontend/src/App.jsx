import { useEffect, useState } from 'react'
import DocumentPages from './DocumentPages.jsx'
import ManagementPages from './ManagementPages.jsx'
import {
  ROLE_LABELS, STATUS_LABELS, applyAction, createInitialState, isLow, visibleDocuments,
} from './warehouse.js'

import Icon from './Icon.jsx'
import Dashboard from './Dashboard.jsx'
import ServerIssues from './features/issues/ServerIssues.jsx'
import ServerRequests from './features/requests/ServerRequests.jsx'
import Modal from './Modal.jsx'

const allRoles = ['requester', 'keeper', 'manager']
const pages = {
  server: { label: 'Xuất kho', roles: allRoles, description: 'Tra cứu và xử lý phiếu xuất BM03 trên máy chủ.' },
  'server-requests': { label: 'Đề xuất cấp quà (BM02)', roles: allRoles, description: 'Lập, tra cứu và xét duyệt đề xuất cấp quà BM02 trên máy chủ.' },
  dashboard: { label: 'Tổng quan', icon: 'dashboard', roles: allRoles, group: 'Kho hàng', description: 'Theo dõi tình hình tồn kho và các chứng từ gần đây.' },
  inventory: { label: 'Danh mục & tồn kho', icon: 'box', roles: allRoles, group: 'Kho hàng', description: 'Tra cứu mã SKU, tồn thực tế, lượng giữ chỗ và tồn khả dụng của từng mặt hàng.' },
  requests: { label: 'Đề xuất cấp quà', icon: 'request', roles: allRoles, group: 'Kho hàng', description: 'Theo dõi đề xuất cấp quà từ lúc gửi xét duyệt đến khi hoàn tất.' },
  receipts: { label: 'Nhập kho', icon: 'inbox', roles: ['keeper', 'manager'], group: 'Nghiệp vụ', description: 'Đối chiếu chứng từ giao hàng và ghi nhận số lượng đạt chuẩn hoặc lỗi hỏng.' },
  issues: { label: 'Xuất kho', icon: 'outbound', roles: ['keeper', 'manager'], group: 'Nghiệp vụ', description: 'Lập phiếu từ đề xuất đã được duyệt và xác nhận bàn giao đủ hàng.' },
  stocktake: { label: 'Kiểm kê', icon: 'clipboard', roles: ['keeper', 'manager'], group: 'Nghiệp vụ', description: 'Đối chiếu số thực đếm với sổ kho và gửi đề nghị điều chỉnh khi có chênh lệch.' },
  approvals: { label: 'Xét duyệt', icon: 'approve', roles: ['manager'], group: 'Quản lý', description: 'Kiểm tra, phê duyệt hoặc từ chối chứng từ nghiệp vụ kho.' },
  reports: { label: 'Báo cáo kho', icon: 'report', roles: ['manager'], group: 'Quản lý', description: 'Tổng hợp tồn đầu kỳ, nhập, xuất, điều chỉnh và tồn cuối kỳ theo mặt hàng.' },
  users: { label: 'Người dùng', icon: 'users', roles: ['manager'], group: 'Quản lý', description: 'Quản lý tài khoản và quyền thao tác của ba vai trò trong hệ thống.' },
}
const docPages = { request: 'requests', issue: 'issues', receipt: 'receipts', count: 'stocktake' }
const documentRoutes = new Set(['requests', 'receipts', 'issues', 'stocktake', 'approvals'])
const workspaceStorage = 'hcmue-warehouse-v1'
const accountStorage = 'hcmue-warehouse-account-v1'
const notices = {
  saveItem: 'Đã lưu mặt hàng.', toggleItem: 'Đã cập nhật trạng thái mặt hàng.',
  saveUser: 'Đã lưu tài khoản.', toggleUser: 'Đã cập nhật trạng thái tài khoản.',
  createDocument: 'Đã lưu chứng từ.', handover: 'Đã xác nhận bàn giao và cập nhật tồn kho.',
}

function readSaved(key) {
  try {
    return JSON.parse(localStorage.getItem(key))
  } catch {
    return null
  }
}

function restoreWorkspace() {
  const saved = readSaved(workspaceStorage)
  if (saved && ['items', 'users', 'documents', 'movements'].every(key => Array.isArray(saved[key]))) return saved
  return createInitialState()
}

function readRoute() {
  const [page, mode] = window.location.hash.slice(1).split('/')
  return { page: Object.hasOwn(pages, page) ? page : 'dashboard', mode }
}

function App() {
  const [state, setState] = useState(restoreWorkspace)
  const [actorId, setActorId] = useState(() => readSaved(accountStorage))
  const [route, setRoute] = useState(readRoute)
  const [dialog, setDialog] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [notice, setNotice] = useState('')
  const [storageError, setStorageError] = useState(false)

  const activeUsers = state.users.filter(user => user.active)
  const actor = activeUsers.find(user => user.id === actorId) || activeUsers.find(user => user.role === 'manager') || activeUsers[0]
  const page = actor && pages[route.page].roles.includes(actor.role) ? route.page : 'dashboard'
  const info = pages[page]
  const server = page === 'server' || page === 'server-requests'

  useEffect(() => {
    function shortcuts(event) {
      if (!server && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setDialog('search')
        setExpanded(false)
      }
    }
    window.addEventListener('keydown', shortcuts)
    return () => window.removeEventListener('keydown', shortcuts)
  }, [server])

  useEffect(() => {
    const updateRoute = () => { setRoute(readRoute()); setExpanded(false); setDialog('') }
    const desktop = window.matchMedia('(min-width: 961px)')
    const closeMenu = () => setExpanded(false)
    desktop.addEventListener('change', closeMenu)
    window.addEventListener('hashchange', updateRoute)
    return () => {
      desktop.removeEventListener('change', closeMenu)
      window.removeEventListener('hashchange', updateRoute)
    }
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 4500)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    document.title = info.label + ' | Kho quà lưu niệm HCMUE'
    window.scrollTo(0, 0)
  }, [page, info.label, route.mode])

  function navigate(nextPage, mode) {
    const fragment = nextPage + (mode ? '/' + mode : '')
    window.location.hash = fragment
    if (route.page === nextPage && route.mode === mode) window.scrollTo(0, 0)
    setExpanded(false)
    setDialog('')
  }

  function switchUser(event) {
    const nextActor = activeUsers.find(user => String(user.id) === event.target.value)
    if (!nextActor) return
    try {
      localStorage.setItem(accountStorage, JSON.stringify(nextActor.id))
    } catch { setStorageError(true) }
    setActorId(nextActor.id)
    setNotice('')
    if (!pages[page].roles.includes(nextActor.role)) navigate('dashboard')
    else if (route.mode) navigate(page)
  }

  function dispatch(action) {
    const next = applyAction(state, actor, action)
    try {
      localStorage.setItem(workspaceStorage, JSON.stringify(next))
    } catch { setStorageError(true) }
    setState(next)
    const message = action.kind === 'reviewDocument'
      ? action.decision === 'approve' ? 'Đã phê duyệt chứng từ.' : 'Đã ghi nhận từ chối chứng từ.'
      : notices[action.kind]
    setNotice(message || 'Đã lưu thay đổi.')
    return next
  }

  if (!actor) return <main className="empty-state">Hiện không có tài khoản đang hoạt động.</main>

  const pageProps = { page, state, actor, dispatch, initialMode: route.mode, sessionKey: actor.id }
  const lowItems = state.items.filter(isLow)
  const pending = state.documents.filter(doc => doc.status === 'pending').length
  return (
    <div className="app-shell" onKeyDown={event => { if (event.key === 'Escape' && expanded) setExpanded(false) }}>
      <a className="skip-link" href="#main-content" onClick={event => {
        event.preventDefault()
        document.getElementById('main-content')?.focus()
      }}>Đến nội dung chính</a>
      <Sidebar actor={actor} current={page} expanded={expanded} pending={pending} onClose={() => setExpanded(false)}/>
      <div className="workspace" inert={expanded}>
        <header className="topbar">
          <button type="button" className="icon-button mobile-menu" aria-label="Mở điều hướng" aria-controls="workspace-navigation" aria-expanded={expanded} onClick={() => setExpanded(open => !open)}><Icon name="menu"/></button>
          <span className="location"><Icon name={server ? 'server' : 'campus'} size={22}/>{server ? 'Dữ liệu máy chủ' : 'Kho Trung tâm CS1'}</span>
          {server ? <a className="btn btn-secondary" href="#dashboard">Bản minh họa</a> : <>
            <button className="global-search" aria-label="Tìm kiếm nhanh" onClick={() => setDialog('search')}>
              <Icon name="search" size={19}/><span>Tìm kiếm nhanh...</span><kbd>Ctrl K</kbd>
            </button>
            <button className={'icon-button bell' + (actor.role !== 'requester' && (lowItems.length || pending) ? ' unread' : '')}
              aria-label="Thông báo" onClick={() => setDialog('alerts')}><Icon name="bell" size={22}/></button>
            <label className="profile">
              <span className="profile-avatar" aria-hidden="true">{actor.name.trim().split(/\s+/).slice(-2).map(word => word[0]).join('')}</span>
              <span className="profile-info">{actor.name}<small>{ROLE_LABELS[actor.role]} · Minh họa</small></span>
              <Icon name="dropdown" size={16}/>
              <select value={String(actor.id)} onChange={switchUser} aria-label="Tài khoản dùng thử">
                {allRoles.map(role => <optgroup label={ROLE_LABELS[role]} key={role}>
                  {activeUsers.filter(user => user.role === role).map(user => <option key={user.id} value={String(user.id)}>{user.name}</option>)}
                </optgroup>)}
              </select>
            </label>
          </>}
        </header>
        <main id="main-content" className="workspace-content" tabIndex={-1}>
          {page !== 'dashboard' && <div className="page-header"><h1>{info.label}</h1><p>{info.description}</p></div>}
          {!server && storageError && <p role="alert" className="error-banner">Trình duyệt không lưu được dữ liệu. Các thay đổi chỉ có hiệu lực trong phiên hiện tại.</p>}
          {page === 'server' ? <ServerIssues mode={route.mode} navigate={navigate}/>
            : page === 'server-requests' ? <ServerRequests mode={route.mode} navigate={navigate} onOpenIssue={issueId => navigate('server', String(issueId))} onCreateIssue={() => navigate('server', 'new')}/>
            : page === 'dashboard' ? <Dashboard state={state} actor={actor} navigate={navigate} openSearch={setDialog}/>
            : documentRoutes.has(page) ? <DocumentPages key={page + '/' + (route.mode || '') + '/' + actor.id} {...pageProps}/>
            : <ManagementPages key={page + '/' + (route.mode || '') + '/' + actor.id} {...pageProps}/>}
          <footer className="workspace-footer"><span>HCMUE · Kho quà lưu niệm</span><span>{server ? 'Dữ liệu máy chủ' : 'Dữ liệu minh họa'}</span></footer>
        </main>
      </div>
      {dialog && !server && <Lookup key={dialog} type={dialog} onClose={() => setDialog('')} state={state} actor={actor} navigate={navigate}/>}
      {!server && <div className="toast-region" aria-live="polite">{notice && <div className="toast"><Icon name="check" size={17}/><span>{notice}</span><button type="button" className="icon-button" aria-label="Đóng thông báo" onClick={() => setNotice('')}><Icon name="close" size={17}/></button></div>}</div>}
    </div>
  )
}

function Sidebar({ actor, current, pending, expanded, onClose }) {
  const server = current === 'server' || current === 'server-requests'
  useEffect(() => {
    if (expanded) document.querySelector('.brand .mobile-menu')?.focus()
  }, [expanded])
  return <>
    {expanded && <button className="menu-overlay" aria-label="Đóng điều hướng" onClick={onClose}/>}
    <aside id="workspace-navigation" className={'sidebar' + (expanded ? ' sidebar-open' : '')}>
      <div className="brand">
        <img alt="" width="43" height="43" src="/warehouse/logo.svg"/>
        <div>HCMUE<small>Kho quà lưu niệm</small></div>
        <button className="icon-button mobile-menu" aria-label="Đóng menu" onClick={onClose}><Icon name="close"/></button>
      </div>
      <nav aria-label="Điều hướng kho">
        {server ? <div className="nav-group">
          <span className="nav-group-title">Máy chủ</span>
          <a className={'nav-link' + (current === 'server-requests' ? ' nav-active' : '')} aria-current={current === 'server-requests' ? 'page' : undefined} href="#server-requests" onClick={onClose}><Icon name="request"/>Đề xuất cấp quà</a>
          <a className={'nav-link' + (current === 'server' ? ' nav-active' : '')} aria-current={current === 'server' ? 'page' : undefined} href="#server" onClick={onClose}><Icon name="outbound"/>Xuất kho</a>
        </div> : ['Kho hàng', 'Nghiệp vụ', 'Quản lý'].map(group => {
          const links = Object.entries(pages).filter(([, item]) => item.group === group && item.roles.includes(actor.role))
          if (!links.length) return null
          return <div className="nav-group" key={group}>
            <span className="nav-group-title">{group}</span>
            {links.map(([id, item]) => <a key={id} href={'#' + id} onClick={onClose} className={'nav-link' + (current === id ? ' nav-active' : '')} aria-current={current === id ? 'page' : undefined}>
              <Icon name={item.icon}/><span>{item.label}</span>{id === 'approvals' && pending > 0 && <b className="nav-count">{pending}</b>}
            </a>)}
          </div>
        })}
      </nav>
      <div className="campus"/>
      <div className="sidebar-foot">
        {server ? <a className="nav-link" href="#dashboard" onClick={onClose}>
          <Icon name="dashboard"/>Bản minh họa
        </a> : <>
          <a className="nav-link" href="#server-requests" onClick={onClose}><Icon name="request"/>Đề xuất máy chủ</a>
          <a className="nav-link" href="#server" onClick={onClose}><Icon name="server"/>Phiếu xuất máy chủ</a>
        </>}
      </div>
    </aside>
  </>
}

function Lookup({ type, state, actor, onClose, navigate }) {
  const [search, setSearch] = useState('')
  const alerts = type === 'alerts'
  const title = alerts ? 'Thông báo' : type === 'pending' ? 'Chứng từ chờ duyệt' : type === 'documents' ? 'Tất cả chứng từ' : 'Tìm kiếm nhanh'
  const requester = actor.role === 'requester'
  const docs = visibleDocuments(state, actor)
    .filter(doc => !requester || doc.type === 'request')
    .filter(doc => type !== 'pending' || doc.status === 'pending')
    .filter(doc => !alerts || (requester ? doc.status !== 'pending' : actor.role === 'manager' ? doc.status === 'pending' : doc.status === 'approved' && ['request', 'issue'].includes(doc.type)))
    .sort((a, b) => b.date.localeCompare(a.date))
  const items = ['documents','pending'].includes(type) ? [] : state.items.filter(item => item.active && (!alerts || (!requester && isLow(item))))
  const results = [
    ...items.map(item => ({
      code: item.sku, title: item.name, note: alerts ? 'Tồn thấp · còn ' + item.onHand + ' ' + item.unit : item.category,
      page: 'inventory', mode: 'sku-' + item.sku, icon: 'box',
    })),
    ...docs.map(doc => ({
      code: doc.id, title: doc.title, note: STATUS_LABELS[doc.status] + ' · ' + (doc.recipient || doc.supplier || doc.area),
      page: docPages[doc.type], mode: 'detail-' + doc.id, icon: pages[docPages[doc.type]].icon,
    })),
  ].filter(row => (row.code + ' ' + row.title + ' ' + row.note).toLowerCase().includes(search.trim().toLowerCase()))
  return <Modal title={title} onClose={onClose}>
    {!alerts && <label className="field"><span className="sr-only">Từ khóa</span>
      <input type="search" placeholder="Tìm theo mã, tên hoặc người nhận" value={search} onChange={event => setSearch(event.target.value)}/>
    </label>}
    <div className="lookup-results">
      {results.map(row => <button key={row.page + row.code} onClick={() => navigate(row.page, row.mode)}>
        <Icon name={row.icon}/><span>{row.title}<small>{row.code} · {row.note}</small></span><Icon name="chevron" size={16}/>
      </button>)}
      {!results.length && <p className="empty-state">{alerts ? 'Chưa có thông báo.' : 'Không có kết quả phù hợp.'}</p>}
    </div>
  </Modal>
}

export default App
