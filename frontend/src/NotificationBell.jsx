import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import Modal from './Modal.jsx'
import {
  buildReadHistory,
  fetchNotifications,
  filterVisibleAlerts,
  notificationStorageKeys,
  readAlertHistory,
  readSeenKeys,
  readUnreadCache,
  saveAlertHistory,
  saveSeenKeys,
  saveUnreadCache,
} from './notifications.js'
import './notifications.css'

export default function NotificationBell({ user, open, onOpen, onClose, navigate, revision, onFeedChange }) {
  const [alerts, setAlerts] = useState({ items: [], loading: true, error: '', warning: '', sources: {} })
  const [seenKeys, setSeenKeys] = useState(() => readSeenKeys(user.id))
  const [alertHistory, setAlertHistory] = useState(() => readAlertHistory(user.id))
  const [unreadCache, setUnreadCache] = useState(() => readUnreadCache(user.id))
  const refresh = useRef(null)
  const channel = useRef(null)

  // Tuần tự hóa các lần tải để phản hồi cũ không ghi đè trạng thái mới.
  useEffect(() => {
    const controller = new AbortController()
    let cache = {}
    let timer
    let inFlight = false
    let queued = false

    async function run() {
      if (controller.signal.aborted || document.hidden) return
      if (inFlight) {
        queued = true
        return
      }
      clearTimeout(timer)
      inFlight = true
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
        const result = await fetchNotifications({ role: user.role, userId: user.id, signal, cache })
        if (controller.signal.aborted) return
        const latest = result.alerts.map(item => item.key).join('|')
        if (cache.latest !== undefined && cache.latest !== latest) onFeedChange()
        cache = { ...result.nextCache, latest }
        const seen = readSeenKeys(user.id)
        setSeenKeys(seen)
        setUnreadCache(saveUnreadCache(user.id, result.alerts, seen, { inventoryLoaded: result.inventoryLoaded }))
        setAlerts({ items: result.alerts, sources: cache, loading: false, error: '', warning: result.warning })
      } catch (err) {
        if (!controller.signal.aborted) {
          setAlerts(prev => ({ ...prev, loading: false, error: err.message || 'Không thể tải thông báo.' }))
        }
      } finally {
        inFlight = false
        if (!controller.signal.aborted) {
          if (queued) {
            queued = false
            run()
          } else {
            timer = window.setTimeout(run, 10000)
          }
        }
      }
    }

    // Chỉ báo có thay đổi. Mỗi tab tự lấy chứng từ theo quyền của phiên hiện tại.
    const updates = typeof BroadcastChannel === 'function' ? new BroadcastChannel('hcmue-warehouse-changes') : null
    if (updates) updates.onmessage = run
    channel.current = updates
    refresh.current = run
    run()
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', run)
    return () => {
      refresh.current = null
      channel.current = null
      updates?.close()
      controller.abort()
      clearTimeout(timer)
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', run)
    }
  }, [user.id, user.role, onFeedChange])

  useEffect(() => {
    if (revision) {
      refresh.current?.()
      channel.current?.postMessage('refresh')
    }
  }, [revision])

  useEffect(() => {
    if (open) refresh.current?.()
  }, [open])

  // Đồng bộ trạng thái đã đọc và lịch sử giữa nhiều tab cùng tài khoản.
  useEffect(() => {
    const keys = notificationStorageKeys(user.id)
    function syncAlerts(event) {
      if (!event.key || event.key === keys.seen || event.key === keys.history || event.key === keys.unread) {
        setSeenKeys(readSeenKeys(user.id))
        setAlertHistory(readAlertHistory(user.id))
        setUnreadCache(readUnreadCache(user.id))
      }
    }
    window.addEventListener('storage', syncAlerts)
    return () => window.removeEventListener('storage', syncAlerts)
  }, [user.id])

  function markSeen(items) {
    const seen = saveSeenKeys(user.id, items.map(item => item.key), alerts.items.map(item => item.key))
    setSeenKeys(seen)
    setAlertHistory(saveAlertHistory(user.id, items))
    setUnreadCache(saveUnreadCache(user.id, alerts.items, seen))
  }

  const visible = filterVisibleAlerts(alerts.sources, user)
  const unreadAlerts = unreadCache.filter(item => !seenKeys.has(item.key) && visible(item))
  const readHistory = buildReadHistory(alerts.items, seenKeys, alertHistory.filter(visible))
  const unreadCount = unreadAlerts.length
  return <>
    <button type="button" className="icon-button bell" aria-haspopup="dialog" aria-expanded={open}
      aria-label={unreadCount ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'} onClick={onOpen}>
      {unreadCount ? <img alt="" src="/warehouse/material/bell.svg" /> : <Icon name="bell" size={22} />}
      {unreadCount > 0 && <span className="bell-badge" aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</span>}
    </button>
    {open && <AlertsModal loading={alerts.loading} error={alerts.error} warning={alerts.warning}
      unreadAlerts={unreadAlerts} readHistory={readHistory}
      onMarkAllRead={() => markSeen(unreadAlerts)}
      onSelectUnread={item => { markSeen([item]); navigate(item.page, item.mode) }}
      onSelectHistory={item => navigate(item.page, item.mode)}
      onClose={onClose} />}
  </>
}

const timeFormat = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit',
  minute: '2-digit',
  day: '2-digit',
  month: '2-digit',
  timeZone: 'Asia/Ho_Chi_Minh',
})

function formatAlertTime(value) {
  const date = new Date(value)
  return value > 0 && Number.isFinite(date.getTime()) ? timeFormat.format(date) : ''
}

function AlertsModal({ loading, error, warning, unreadAlerts, readHistory, onMarkAllRead, onSelectUnread, onSelectHistory, onClose }) {
  const [tab, setTab] = useState('unread')
  const showingHistory = tab === 'history'
  const list = showingHistory ? readHistory : unreadAlerts

  return <Modal title="Thông báo" className="account-dialog" onClose={onClose}>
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

    <div className="lookup-results alert-list" key={tab} role="tabpanel" aria-label={showingHistory ? 'Lịch sử thông báo' : 'Chưa đọc'}>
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
              {!item.title?.includes(item.code) && item.code + ' · '}{item.note}
              {!showingHistory && item.at > 0 && ` · ${formatAlertTime(item.at)}`}
              {showingHistory && item.readAt > 0 && ` · Đã đọc ${formatAlertTime(item.readAt)}`}
            </small>
          </span>
          {!showingHistory && <i className="alert-dot" aria-label="Chưa đọc" />}
          <Icon name="chevron" size={16} />
        </button>
      ))}
      {!loading && !error && !list.length && (
        <p className="empty-state">
          {showingHistory ? 'Chưa có thông báo đã đọc.' : 'Không có thông báo mới.'}
        </p>
      )}
    </div>
  </Modal>
}
