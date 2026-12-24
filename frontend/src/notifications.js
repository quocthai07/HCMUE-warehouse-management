import { readInventory } from './api.js'
import { DOCUMENTS, listNotifications, notificationText } from './alerts.js'
import { listRequests } from './features/requests/requestApi.js'
import { formatIssueCode } from './features/requests/requestFormat.js'

const STAFF = ['CLERK', 'MANAGER']
const MAX_SEEN_KEYS = 200
const MAX_HISTORY = 50
const MAX_UNREAD = 100

export function notificationStorageKeys(userId) {
  return {
    seen: `hcmue_seen_alerts_${userId}`,
    history: `hcmue_alert_history_${userId}`,
    unread: `hcmue_unread_alerts_${userId}`,
    lowStock: `hcmue_low_stock_state_${userId}`,
  }
}

export function readSeenKeys(userId) {
  try {
    const raw = window.localStorage.getItem(notificationStorageKeys(userId).seen)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter(item => typeof item === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

/**
 * Giữ lại toàn bộ key đang còn hoạt động từ API; chỉ cắt bỏ key cũ đã hết hiệu lực
 * khi vượt quá MAX_SEEN_KEYS để thông báo đã đọc không bao giờ hiện lại sau reload.
 */
export function pruneSeenKeys(keys, activeKeys = []) {
  const activeSet = activeKeys instanceof Set ? activeKeys : new Set(activeKeys)
  const keptActive = []
  const inactive = []
  for (const key of keys) {
    if (activeSet.has(key)) keptActive.push(key)
    else inactive.push(key)
  }
  const budgetForInactive = Math.max(0, MAX_SEEN_KEYS - keptActive.length)
  const keptInactive = budgetForInactive > 0 ? inactive.slice(-budgetForInactive) : []
  return [...keptInactive, ...keptActive]
}

export function saveSeenKeys(userId, addedKeys, activeKeys = []) {
  const merged = readSeenKeys(userId)
  for (const key of addedKeys) {
    if (typeof key === 'string') merged.add(key)
  }
  const pruned = pruneSeenKeys(merged, activeKeys)
  try {
    window.localStorage.setItem(notificationStorageKeys(userId).seen, JSON.stringify(pruned))
  } catch {
    // Bỏ qua khi trình duyệt không cho phép ghi localStorage.
  }
  return new Set(pruned)
}

export function readAlertHistory(userId) {
  try {
    const raw = window.localStorage.getItem(notificationStorageKeys(userId).history)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter(item => item && typeof item.key === 'string' && typeof item.page === 'string')
      : []
  } catch {
    return []
  }
}

export function mergeAlertHistory(existingHistory, markedItems, now = Date.now()) {
  const byKey = new Map()
  for (const item of markedItems) {
    if (!item?.key) continue
    byKey.set(item.key, {
      key: item.key,
      role: item.role,
      icon: item.icon,
      title: item.title,
      code: item.code,
      note: item.note,
      page: item.page,
      mode: item.mode,
      at: item.at ?? 0,
      readAt: now,
    })
  }
  for (const item of existingHistory) {
    if (!item?.key || byKey.has(item.key)) continue
    byKey.set(item.key, item)
  }
  return Array.from(byKey.values())
    .sort((a, b) => (b.readAt || b.at || 0) - (a.readAt || a.at || 0))
    .slice(0, MAX_HISTORY)
}

export function saveAlertHistory(userId, markedItems, now = Date.now()) {
  const merged = mergeAlertHistory(readAlertHistory(userId), markedItems, now)
  try {
    window.localStorage.setItem(notificationStorageKeys(userId).history, JSON.stringify(merged))
  } catch {
    // Bỏ qua khi trình duyệt không cho phép ghi localStorage.
  }
  return merged
}

export function readUnreadCache(userId) {
  try {
    const raw = window.localStorage.getItem(notificationStorageKeys(userId).unread)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter(item => item && typeof item.key === 'string' && typeof item.page === 'string')
      : []
  } catch {
    return []
  }
}

/**
 * Hợp nhất thông báo chưa đọc mới tải với các thông báo chưa đọc đã nhận trước đó
 * để thông báo chứng từ đã kịp tải không bị biến mất nếu phiếu chuyển tiếp trạng thái.
 * Riêng cảnh báo tồn kho thấp sẽ được gỡ bỏ khi đã tải tồn kho thành công và mặt hàng hết tồn thấp.
 */
export function mergeUnreadCache(existingUnread, freshAlerts, seenKeys, { inventoryLoaded = false } = {}) {
  const seen = seenKeys instanceof Set ? seenKeys : new Set(seenKeys)
  const byKey = new Map()
  const activeLowKeys = new Set(
    freshAlerts.filter(item => item?.key?.startsWith('low-')).map(item => item.key)
  )

  for (const item of freshAlerts) {
    if (!item?.key || seen.has(item.key)) continue
    byKey.set(item.key, item)
  }
  for (const item of existingUnread) {
    if (!item?.key || seen.has(item.key) || byKey.has(item.key)) continue
    if (inventoryLoaded && item.key.startsWith('low-') && !activeLowKeys.has(item.key)) continue
    byKey.set(item.key, item)
  }

  return Array.from(byKey.values())
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .slice(0, MAX_UNREAD)
}

export function saveUnreadCache(userId, freshAlerts, seenKeys, options = {}) {
  const merged = mergeUnreadCache(readUnreadCache(userId), freshAlerts, seenKeys, options)
  try {
    window.localStorage.setItem(notificationStorageKeys(userId).unread, JSON.stringify(merged))
  } catch {
    // Bỏ qua khi trình duyệt không cho phép ghi localStorage.
  }
  return merged
}

export function readLowStockState(userId) {
  try {
    const raw = window.localStorage.getItem(notificationStorageKeys(userId).lowStock)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export function writeLowStockState(userId, state) {
  try {
    window.localStorage.setItem(notificationStorageKeys(userId).lowStock, JSON.stringify(state))
  } catch {
    // Bỏ qua khi trình duyệt không cho phép ghi localStorage.
  }
}

/**
 * Theo dõi từng đợt tồn kho thấp theo SKU:
 * - Chuyển từ bình thường -> thấp: tăng số đợt (episode) -> tạo thông báo mới.
 * - Vẫn đang thấp: giữ nguyên episode (cập nhật số lượng hiển thị, không spam).
 * - Hồi phục vượt ngưỡng: đóng đợt để lần chạm ngưỡng sau tạo đợt mới.
 */
export function updateLowStockEpisodes(prevState, items) {
  const nextState = { ...prevState }
  const episodesBySku = {}

  for (const item of items) {
    if (!item?.sku) continue
    const prev = prevState?.[item.sku]
    if (item.isActive !== false && item.isLowStock) {
      const episode = !prev || !prev.isLow ? (prev?.episode ?? 0) + 1 : prev.episode
      nextState[item.sku] = { isLow: true, episode }
      episodesBySku[item.sku] = episode
    } else if (prev) {
      nextState[item.sku] = { isLow: false, episode: prev.episode ?? 0 }
    }
  }

  return { nextState, episodesBySku }
}

export function buildReadHistory(activeItems, seenKeys, storedHistory) {
  const byKey = new Map()
  for (const item of storedHistory) {
    if (item?.key) byKey.set(item.key, item)
  }
  for (const item of activeItems) {
    if (!seenKeys.has(item.key) || byKey.has(item.key)) continue
    byKey.set(item.key, { ...item, readAt: item.at || 0 })
  }
  return Array.from(byKey.values())
    .sort((a, b) => (b.readAt || b.at || 0) - (a.readAt || a.at || 0))
    .slice(0, MAX_HISTORY)
}

// Dữ liệu đọc từ bộ nhớ trình duyệt chỉ được hiện nếu phiên hiện tại vẫn đọc được chứng từ.
export function filterVisibleAlerts({ requests = [], receipts = [], items = [], events = [] }, { role, id }) {
  const allowed = new Set()
  const staff = STAFF.includes(role)
  for (const request of requests) {
    if (staff || (role === 'REQUESTER' && request.requesterId === id)) allowed.add('requests/' + request.id)
    if (staff && request.issueId != null) allowed.add('issues/' + request.issueId)
  }
  const allowedEvents = new Set()
  for (const event of events) {
    const page = DOCUMENTS[event.entityType]?.page
    if (page && (staff || page === 'requests')) allowedEvents.add(eventKey(event) + '/' + page + '/' + event.entityId)
  }
  if (staff) {
    for (const receipt of receipts) allowed.add('receipts/' + receipt.id)
    for (const item of items) allowed.add('inventory/sku-' + item.sku)
  }
  return item => (!item.role || item.role === role) && (item.key?.startsWith('event-')
    ? allowedEvents.has(item.key + '/' + item.page + '/' + item.mode)
    : allowed.has(item.page + '/' + item.mode))
}

function timestampOf(value) {
  if (!value) return 0
  const time = Date.parse(value)
  return Number.isNaN(time) ? 0 : time
}

/**
 * Xây dựng danh sách thông báo theo vai trò từ dữ liệu tồn kho, BM02, BM03 và BM04.
 * Mỗi trạng thái của chứng từ mang một `key` riêng để mỗi lần chuyển trạng thái sẽ xuất hiện như thông báo mới.
 */
export function buildNotifications({
  role,
  userId,
  items = [],
  requests = [],
  issues = [],
  receipts = [],
  lowStockEpisodes = {},
}) {
  const staff = STAFF.includes(role)
  const docAlerts = []

  for (const request of requests) {
    if (role === 'MANAGER' && request.status === 'PENDING') {
      const at = timestampOf(request.createdAt)
      docAlerts.push({
        key: `req-${request.id}-PENDING-${at}`,
        icon: 'request',
        title: request.purpose,
        code: request.code,
        note: `Đề xuất mới chờ duyệt · ${request.receiver}`,
        page: 'requests',
        mode: String(request.id),
        at,
      })
    } else if (role === 'CLERK' && request.status === 'APPROVED' && request.issueId == null) {
      const at = timestampOf(request.reviewedAt || request.createdAt)
      docAlerts.push({
        key: `req-${request.id}-APPROVED-${at}`,
        icon: 'request',
        title: request.purpose,
        code: request.code,
        note: `Đề xuất đã duyệt, chờ lập phiếu xuất · ${request.receiver}`,
        page: 'requests',
        mode: String(request.id),
        at,
      })
    } else if (role === 'REQUESTER' && request.requesterId === userId) {
      if (request.status === 'PENDING') {
        const at = timestampOf(request.createdAt)
        docAlerts.push({
          key: `req-${request.id}-PENDING-${at}`,
          icon: 'request',
          title: request.purpose,
          code: request.code,
          note: 'Đã gửi đề nghị · chờ quản lý kho duyệt',
          page: 'requests',
          mode: String(request.id),
          at,
        })
      } else if (request.status === 'APPROVED' && request.issueId == null) {
        const at = timestampOf(request.reviewedAt || request.createdAt)
        docAlerts.push({
          key: `req-${request.id}-APPROVED-waiting-${at}`,
          icon: 'request',
          title: request.purpose,
          code: request.code,
          note: `Đề xuất đã được duyệt · chờ thủ kho lập phiếu xuất`,
          page: 'requests',
          mode: String(request.id),
          at,
        })
      } else if (request.status === 'APPROVED' && request.issueId != null && request.issueStatus === 'READY') {
        const at = timestampOf(request.issueApprovedAt || request.issueCreatedAt || request.reviewedAt)
        docAlerts.push({
          key: `req-${request.id}-READY-${request.issueId}-${at}`,
          icon: 'outbound',
          title: request.purpose,
          code: request.code,
          note: `Phiếu xuất ${formatIssueCode(request.issueId)} đã duyệt · sẵn sàng bàn giao cho ${request.receiver}`,
          page: 'requests',
          mode: String(request.id),
          at,
        })
      } else if (request.status === 'APPROVED' && request.issueId != null && ['NEEDS_INFO', 'REJECTED'].includes(request.issueStatus)) {
        const at = timestampOf(request.issueCreatedAt || request.reviewedAt)
        docAlerts.push({
          key: 'req-' + request.id + '-' + request.issueStatus + '-' + request.issueId + '-' + at,
          icon: 'outbound', title: request.purpose, code: request.code,
          note: 'Phiếu xuất ' + formatIssueCode(request.issueId) + (request.issueStatus === 'NEEDS_INFO' ? ' chờ thủ kho bổ sung' : ' bị từ chối, chờ quản lý xử lý'),
          page: 'requests', mode: String(request.id), at,
        })
      } else if (request.status === 'APPROVED' && request.issueId != null) {
        const at = timestampOf(request.issueCreatedAt || request.reviewedAt || request.createdAt)
        docAlerts.push({
          key: `req-${request.id}-APPROVED-issued-${request.issueId}-${at}`,
          icon: 'outbound',
          title: request.purpose,
          code: request.code,
          note: `Đang chuẩn bị xuất kho (${formatIssueCode(request.issueId)}) · ${request.receiver}`,
          page: 'requests',
          mode: String(request.id),
          at,
        })
      } else if (request.status === 'REJECTED') {
        const at = timestampOf(request.reviewedAt || request.createdAt)
        docAlerts.push({
          key: `req-${request.id}-REJECTED-${at}`,
          icon: 'request',
          title: request.purpose,
          code: request.code,
          note: `Đề xuất bị từ chối${request.rejectionReason ? ' · ' + request.rejectionReason : ''}`,
          page: 'requests',
          mode: String(request.id),
          at,
        })
      } else if (request.status === 'COMPLETED') {
        const at = timestampOf(request.issueCompletedAt || request.reviewedAt || request.createdAt)
        docAlerts.push({
          key: `req-${request.id}-COMPLETED-${at}`,
          icon: 'request',
          title: request.purpose,
          code: request.code,
          note: `Đề xuất đã bàn giao hoàn tất · ${request.receiver}`,
          page: 'requests',
          mode: String(request.id),
          at,
        })
      }
    }
  }

  if (staff) {
    // Ưu tiên danh sách issues truyền vào (khi test hoặc fallback); nếu trống thì suy trực tiếp từ StockRequestDto.
    const issueEntries = issues.length
      ? issues
      : requests
          .filter(request => request.issueId != null && request.issueStatus)
          .map(request => ({
            request,
            issue: {
              id: request.issueId,
              code: formatIssueCode(request.issueId),
              status: request.issueStatus,
              receiver: request.receiver,
              createdAt: request.issueCreatedAt,
              approvedAt: request.issueApprovedAt,
              completedAt: request.issueCompletedAt,
            },
          }))

    for (const entry of issueEntries) {
      const { request, issue } = entry
      if (!issue?.id || !issue.status) continue
      const issueCode = issue.code || formatIssueCode(issue.id)

      if (role === 'MANAGER' && issue.status === 'PENDING') {
        const at = timestampOf(issue.createdAt || request?.issueCreatedAt || request?.reviewedAt)
        docAlerts.push({
          key: `issue-${issue.id}-PENDING-${at}`,
          icon: 'outbound',
          title: request?.purpose || 'Phiếu xuất kho',
          code: issueCode,
          note: `Phiếu xuất mới chờ duyệt · ${request?.receiver || issue.receiver || ''}`.replace(/ · $/, ''),
          page: 'issues',
          mode: String(issue.id),
          at,
        })
      } else if (role === 'CLERK' && issue.status === 'READY') {
        const at = timestampOf(issue.approvedAt || request?.issueApprovedAt || issue.createdAt)
        docAlerts.push({
          key: `issue-${issue.id}-READY-${at}`,
          icon: 'outbound',
          title: request?.purpose || 'Phiếu xuất kho',
          code: issueCode,
          note: `Phiếu xuất đã duyệt, sẵn sàng bàn giao · ${request?.receiver || issue.receiver || ''}`.replace(/ · $/, ''),
          page: 'issues',
          mode: String(issue.id),
          at,
        })
      } else if (role === 'MANAGER' && issue.status === 'COMPLETED') {
        const at = timestampOf(issue.completedAt || request?.issueCompletedAt || request?.reviewedAt || request?.createdAt)
        docAlerts.push({
          key: `issue-${issue.id}-COMPLETED-${at}`,
          icon: 'outbound',
          title: request?.purpose || 'Phiếu xuất kho',
          code: issueCode,
          note: `Phiếu xuất đã bàn giao hoàn tất · ${request?.receiver || issue.receiver || ''}`.replace(/ · $/, ''),
          page: 'issues',
          mode: String(issue.id),
          at,
        })
      }
    }

    for (const receipt of receipts) {
      if (role === 'MANAGER' && receipt.status === 'PENDING') {
        const at = timestampOf(receipt.createdAt)
        docAlerts.push({
          key: `receipt-${receipt.id}-PENDING-${at}`,
          icon: 'inbox',
          title: receipt.supplierName || receipt.supplier || 'Phiếu nhập kho',
          code: receipt.code,
          note: `Phiếu nhập mới chờ duyệt · ${receipt.deliveryNote || receipt.deliveryDocNo || `${receipt.lines?.length ?? 0} dòng`}`,
          page: 'receipts',
          mode: String(receipt.id),
          at,
        })
      } else if (role === 'CLERK' && receipt.status === 'APPROVED') {
        const at = timestampOf(receipt.reviewedAt || receipt.createdAt)
        docAlerts.push({
          key: `receipt-${receipt.id}-APPROVED-${at}`,
          icon: 'inbox',
          title: receipt.supplierName || receipt.supplier || 'Phiếu nhập kho',
          code: receipt.code,
          note: `Phiếu nhập đã được duyệt cộng tồn · ${receipt.deliveryNote || receipt.deliveryDocNo || `${receipt.lines?.length ?? 0} dòng`}`,
          page: 'receipts',
          mode: String(receipt.id),
          at,
        })
      } else if (role === 'CLERK' && receipt.status === 'REJECTED') {
        const at = timestampOf(receipt.reviewedAt || receipt.createdAt)
        docAlerts.push({
          key: `receipt-${receipt.id}-REJECTED-${at}`,
          icon: 'inbox',
          title: receipt.supplierName || receipt.supplier || 'Phiếu nhập kho',
          code: receipt.code,
          note: `Phiếu nhập bị từ chối${receipt.rejectionReason ? ' · ' + receipt.rejectionReason : ''}`,
          page: 'receipts',
          mode: String(receipt.id),
          at,
        })
      }
    }
  }

  docAlerts.sort((a, b) => b.at - a.at)

  const stockAlerts = staff
    ? items
        .filter(item => item.isActive !== false && item.isLowStock)
        .map(item => {
          const episode = lowStockEpisodes[item.sku] ?? 1
          return {
            key: `low-${item.sku}-ep${episode}`,
            icon: 'box',
            title: item.name,
            code: item.sku,
            note: `Tồn thấp · còn ${item.onHand} ${item.unit}, ngưỡng ${item.minimumStock}`,
            page: 'inventory',
            mode: 'sku-' + item.sku,
            at: 0,
          }
        })
    : []

  return [...docAlerts, ...stockAlerts].map(item => ({ ...item, role }))
}

// Mỗi lần trả bổ sung / gửi lại có một sự kiện riêng, kể cả khi trạng thái lặp lại.
const eventKey = event => 'event-' + event.id + '-' + timestampOf(event.occurredAt)
const icons = { stocktake: 'shield', requests: 'request', issues: 'outbound', receipts: 'inbox' }

export function buildEventAlerts(events, role) {
  return events.filter(event => Object.hasOwn(DOCUMENTS, event.entityType)
    && (STAFF.includes(role) || event.entityType === 'STOCK_REQUEST')).map(event => {
    const { page, mode, title, code, reason } = notificationText(event)
    return { key: eventKey(event), page, mode, title, code, role, icon: icons[page],
      note: reason || (event.status === 'READY' ? 'Sẵn sàng bàn giao' : 'Xem chi tiết'), at: timestampOf(event.occurredAt) }
  })
}

export async function fetchNotifications({ role, userId, signal, cache = {} }) {
  const staff = STAFF.includes(role)
  // BM02 còn cung cấp tiến độ bàn giao cho người yêu cầu, vốn không có quyền đọc BM03.
  const [eventsResult, extra] = await Promise.allSettled([
    listNotifications(signal), staff ? readInventory(signal) : listRequests(signal),
  ])
  if (signal?.aborted) throw signal.reason
  if (eventsResult.status === 'rejected' && extra.status === 'rejected') throw eventsResult.reason

  const events = eventsResult.status === 'fulfilled' ? eventsResult.value : cache.events ?? []
  const data = extra.status === 'fulfilled' ? extra.value : (staff ? cache.items : cache.requests) ?? []
  const items = staff ? data : []
  const requests = staff ? [] : data.filter(r => r.requesterId === userId)
  const inventoryLoaded = staff && extra.status === 'fulfilled'
  const { nextState, episodesBySku } = updateLowStockEpisodes(readLowStockState(userId), items)
  if (inventoryLoaded) writeLowStockState(userId, nextState)

  const alerts = buildEventAlerts(events, role)
  const requestStates = new Set(events.filter(e => e.entityType === 'STOCK_REQUEST').map(e => e.entityId + '/' + e.status))
  const supplemental = buildNotifications({ role, userId, items, lowStockEpisodes: episodesBySku,
    requests: requests.filter(r => (r.status === 'APPROVED' && r.issueId != null) || !requestStates.has(r.id + '/' + r.status)) })
  const failed = eventsResult.status === 'rejected' ? 'thông báo chứng từ'
    : extra.status === 'rejected' ? (staff ? 'tồn kho' : 'đề nghị') : ''
  return {
    alerts: [...alerts, ...supplemental].sort((a, b) => b.at - a.at),
    nextCache: { events, requests, items }, inventoryLoaded,
    warning: failed ? 'Chưa cập nhật được ' + failed + '. Vui lòng thử lại.' : '',
  }
}
