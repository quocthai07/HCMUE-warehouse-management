import { useCallback, useEffect, useRef, useState } from 'react'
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
import {
  buildReadHistory,
  fetchNotifications,
  notificationStorageKeys,
  readAlertHistory,
  readSeenKeys,
  readUnreadCache,
  saveAlertHistory,
  saveSeenKeys,
  saveUnreadCache,
} from './notifications.js'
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
  const [alerts, setAlerts] = useState({ items: [], loading: true, error: '', warning: '' })
  const [seenKeys, setSeenKeys] = useState(() => readSeenKeys(user.id))
  const [alertHistory, setAlertHistory] = useState(() => readAlertHistory(user.id))
  const [unreadCache, setUnreadCache] = useState(() => readUnreadCache(user.id))
  const sourceCacheRef = useRef({})
  const triggerRefreshRef = useRef(null)
  const prevRouteRef = useRef(`${route.page}/${route.mode ?? ''}`)
  const page = pages[route.page].roles.includes(user.role) ? route.page : 'dashboard'
  const info = pages[page]

  // Một vòng tải duy nhất trong phạm vi từng effect (an toàn với React StrictMode);
  // setTimeout 10s chỉ đặt sau khi lần tải trước kết thúc.
  useEffect(() => {
    const unmountController = new AbortController()
    let timer = null
    let inFlight = false
    let queued = false

    const scheduleNext = () => {
      if (timer !== null) window.clearTimeout(timer)
      if (unmountController.signal.aborted) return
      timer = window.setTimeout(() => {
        if (document.visibilityState === 'visible') run()
        else scheduleNext()
      }, 10000)
    }

    const run = async () => {
      if (unmountController.signal.aborted) return
      if (inFlight) {
        queued = true
        return
      }
      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
      inFlight = true
      try {
        const signal = AbortSignal.any([unmountController.signal, AbortSignal.timeout(20000)])
        const { alerts: freshAlerts, nextCache, warning, inventoryLoaded } = await fetchNotifications({
          role: user.role,
          userId: user.id,
          signal,
          cache: sourceCacheRef.current,
        })
        if (unmountController.signal.aborted) return
        sourceCacheRef.current = nextCache
        const latestSeen = readSeenKeys(user.id)
        const mergedUnread = saveUnreadCache(user.id, freshAlerts, latestSeen, { inventoryLoaded })
        setSeenKeys(latestSeen)
        setUnreadCache(mergedUnread)
        setAlerts({ items: freshAlerts, loading: false, error: '', warning })
      } catch (err) {
        if (unmountController.signal.aborted) return
        const message = err?.name === 'TimeoutError'
          ? 'Quá thời gian tải thông báo. Hệ thống sẽ tự thử lại.'
          : (err?.message || 'Không thể tải thông báo.')
        setAlerts(prev => ({ ...prev, loading: false, error: message }))
      } finally {
        inFlight = false
        if (!unmountController.signal.aborted) {
          if (queued) {
            queued = false
            run()
          } else {
            scheduleNext()
          }
        }
      }
    }

    triggerRefreshRef.current = run
    run()

    const onVisible = () => {
      if (document.visibilityState === 'visible') run()
    }
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      triggerRefreshRef.current = null
      unmountController.abort()
      if (timer !== null) window.clearTimeout(timer)
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [user.id, user.role])

  // Chỉ làm mới khi route thực sự thay đổi (bỏ qua lần mount đầu tiên đã tải ở effect chính).
  useEffect(() => {
    const current = `${route.page}/${route.mode ?? ''}`
    if (prevRouteRef.current === current) return
    prevRouteRef.current = current
    triggerRefreshRef.current?.()
  }, [route.page, route.mode])

  // Đồng bộ trạng thái đã đọc và lịch sử giữa nhiều tab cùng tài khoản.
  useEffect(() => {
    const keys = notificationStorageKeys(user.id)
    function syncAlerts(event) {
      if (event.key === keys.seen || event.key === keys.history || event.key === keys.unread) {
        setSeenKeys(readSeenKeys(user.id))
        setAlertHistory(readAlertHistory(user.id))
        setUnreadCache(readUnreadCache(user.id))
      }
    }
    window.addEventListener('storage', syncAlerts)
    return () => window.removeEventListener('storage', syncAlerts)
  }, [user.id])

  const markSeen = useCallback(itemsToMark => {
    if (!itemsToMark.length) return
    const activeKeys = alerts.items.map(item => item.key)
    const nextSeen = saveSeenKeys(user.id, itemsToMark.map(item => item.key), activeKeys)
    const nextHistory = saveAlertHistory(user.id, itemsToMark)
    const nextUnread = saveUnreadCache(user.id, alerts.items, nextSeen)
    setSeenKeys(nextSeen)
    setAlertHistory(nextHistory)
    setUnreadCache(nextUnread)
  }, [alerts.items, user.id])

  const unreadAlerts = unreadCache.filter(item => !seenKeys.has(item.key))
  const readHistory = buildReadHistory(alerts.items, seenKeys, alertHistory)
  const unreadCount = unreadAlerts.length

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
          <button
            type="button"
            className={'icon-button bell' + (unreadCount > 0 ? ' unread' : '')}
            aria-label={unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'}
            onClick={() => {
              setDialog('alerts')
              triggerRefreshRef.current?.()
            }}
          >
            <Icon name="bell" size={22} />
            {unreadCount > 0 && <span className="bell-badge" aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</span>}
          </button>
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
      {dialog === 'search' && <SearchLookup navigate={navigate} onClose={() => setDialog('')} />}
      {dialog === 'alerts' && (
        <AlertsModal
          loading={alerts.loading}
          error={alerts.error}
          warning={alerts.warning}
          unreadAlerts={unreadAlerts}
          readHistory={readHistory}
          onMarkAllRead={() => markSeen(unreadAlerts)}
          onSelectUnread={item => {
            markSeen([item])
            navigate(item.page, item.mode)
          }}
          onSelectHistory={item => navigate(item.page, item.mode)}
          onClose={() => setDialog('')}
        />
      )}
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

const readTimeFormat = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit',
  minute: '2-digit',
  day: '2-digit',
  month: '2-digit',
  timeZone: 'Asia/Ho_Chi_Minh',
})

function AlertsModal({ loading, error, warning, unreadAlerts, readHistory, onMarkAllRead, onSelectUnread, onSelectHistory, onClose }) {
  const [tab, setTab] = useState('unread')
  const showingHistory = tab === 'history'
  const list = showingHistory ? readHistory : unreadAlerts

  return <Modal title="Thông báo" onClose={onClose}>
    <div className="alerts-tabs" role="tablist" aria-label="Phân loại thông báo">
      <button
        type="button"
        role="tab"
        aria-selected={!showingHistory}
        className={'alerts-tab' + (!showingHistory ? ' alerts-tab-active' : '')}
        onClick={() => setTab('unread')}
      >
        Chưa đọc
        {unreadAlerts.length > 0 && <span className="alerts-tab-count">{unreadAlerts.length}</span>}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={showingHistory}
        className={'alerts-tab' + (showingHistory ? ' alerts-tab-active' : '')}
        onClick={() => setTab('history')}
      >
        Lịch sử thông báo
        {readHistory.length > 0 && <span className="alerts-tab-count muted-count">{readHistory.length}</span>}
      </button>
    </div>

    {!showingHistory && unreadAlerts.length > 0 && <div className="alerts-toolbar">
      <button type="button" className="btn btn-secondary alerts-mark-read" onClick={onMarkAllRead}>
        Đánh dấu tất cả đã đọc
      </button>
    </div>}

    {error && <p className="error-banner" role="alert">{error}</p>}
    {!error && warning && <p className="alerts-warning" role="status">{warning}</p>}

    <div className="lookup-results" role="tabpanel">
      {loading && !list.length && !error && <p className="empty-state">Đang tải…</p>}
      {list.map(item => (
        <button
          key={item.key}
          type="button"
          className={!showingHistory ? 'alert-unread' : undefined}
          onClick={() => (showingHistory ? onSelectHistory(item) : onSelectUnread(item))}
        >
          <Icon name={item.icon} />
          <span>
            {item.title}
            <small>
              {item.code} · {item.note}
              {showingHistory && item.readAt > 0 ? ` · Đã đọc ${readTimeFormat.format(new Date(item.readAt))}` : ''}
            </small>
          </span>
          {!showingHistory && <i className="alert-dot" aria-label="Chưa đọc" />}
          <Icon name="chevron" size={16} />
        </button>
      ))}
      {!loading && !list.length && (
        <p className="empty-state">
          {showingHistory ? 'Chưa có thông báo đã đọc.' : 'Không có thông báo mới.'}
        </p>
      )}
    </div>
  </Modal>
}

// Tìm nhanh (Ctrl K) dùng dữ liệu tồn kho và BM02 trong phạm vi vai trò.
function SearchLookup({ navigate, onClose }) {
  const [search, setSearch] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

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
    const text = search.trim().toLowerCase()
    rows = [...requests, ...items].filter(row => (row.code + ' ' + row.title + ' ' + row.note).toLowerCase().includes(text))
  }

  return <Modal title="Tìm kiếm nhanh" onClose={onClose}>
    <label className="field"><span className="sr-only">Từ khóa</span>
      <input type="search" placeholder="Tìm theo mã SKU, mã DX hoặc mục đích" value={search} onChange={event => setSearch(event.target.value)} />
    </label>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {!error && warning && <p className="alerts-warning" role="status">{warning}</p>}
    <div className="lookup-results">
      {!data && !error && <p className="empty-state">Đang tải…</p>}
      {rows.map(row => <button key={row.key} type="button" onClick={row.go}>
        <Icon name={row.icon} /><span>{row.title}<small>{row.code} · {row.note}</small></span><Icon name="chevron" size={16} />
      </button>)}
      {data && !rows.length && <p className="empty-state">Không có kết quả phù hợp.</p>}
    </div>
  </Modal>
}
