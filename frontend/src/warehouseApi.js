import { request, send } from './api.js'
import { today } from './warehouse.js'
import { createIssue } from './features/issues/issueApi.js'

const roles = { MANAGER: 'manager', CLERK: 'keeper', REQUESTER: 'requester' }
const codes = { request: 'DX', issue: 'PX', receipt: 'PN', count: 'KK' }
const routes = { request: '/requests', receipt: '/receipts', count: '/stocktakes' }
const date = iso => iso && new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })
const mapUser = user => ({ ...user, id: String(user.id), role: roles[user.role] })

function mapDocument(type, row, suppliers) {
  const common = {
    ...row, type, key: row.id, id: codes[type] + '-' + String(row.id).padStart(4, '0'),
    date: row.date ?? date(row.createdAt), status: row.status.toLowerCase(),
    createdBy: String(row.createdBy ?? row.createdById), reviewedBy: String(row.reviewedBy ?? row.reviewedById ?? ''),
    decisionReason: row.decisionReason ?? row.rejectionReason,
  }
  if (type === 'request') return {
    ...common, title: row.title || row.purpose, recipient: row.receiver, requesterId: String(row.requesterId),
    lines: row.lines.map(line => ({ ...line, qty: line.quantity })),
  }
  if (type === 'issue') return {
    ...common, title: row.purpose, status: row.status === 'READY' ? 'approved' : common.status,
    recipient: row.receiver, requestId: row.requestCode, lines: row.lines.map(line => ({ ...line, qty: line.approvedQuantity })),
  }
  if (type === 'receipt') return { ...common, supplier: suppliers.find(s => s.id === row.supplierId)?.name }
  return common
}

export async function loadWorkspace(signal) {
  const get = path => request(path, { signal })
  const actor = mapUser(await get('/auth/me'))
  const staff = actor.role !== 'requester'
  const since = new Date(Date.parse(today()) - 29 * 86400000).toISOString().slice(0, 10)
  const [items, requests, users, receipts, issues, counts, suppliers, movements, categories] = await Promise.all([
    get('/items'), get('/requests'),
    staff ? get(actor.role === 'manager' ? '/users' : '/requesters') : [],
    staff ? get('/receipts') : [], staff ? get('/issues') : [],
    staff ? get('/stocktakes') : [], staff ? get('/suppliers') : [],
    staff ? get('/movements?from=' + since) : [], staff ? get('/categories') : [],
  ])
  return {
    actor, suppliers, categories, movements,
    users: [...users.filter(u => String(u.id) !== actor.id).map(mapUser), actor],
    items: items.map(item => ({ ...item, threshold: item.minimumStock, description: item.specification })),
    documents: Object.entries({ request: requests, issue: issues, receipt: receipts, count: counts })
      .flatMap(([type, rows]) => rows.map(row => mapDocument(type, row, suppliers)))
      .sort((a,b) => b.createdAt.localeCompare(a.createdAt)),
  }
}

export function saveAction(state, action) {
  switch (action.kind) {
    case 'saveItem': {
      const { sku, name, category, unit, threshold, description } = action.item
      return send(action.originalSku ? '/items/' + encodeURIComponent(action.originalSku) : '/items',
        { sku, name, category, unit, minimumStock: threshold, specification: description }, action.originalSku ? 'PUT' : 'POST')
    }
    case 'toggleItem':
      return send('/items/' + encodeURIComponent(action.sku) + '/status', { active: !state.items.find(i => i.sku === action.sku).active }, 'PATCH')
    case 'saveUser': {
      const { id, role, ...user } = action.user
      return send(id ? '/users/' + id : '/users', { ...user, role: Object.keys(roles).find(key => roles[key] === role) }, id ? 'PUT' : 'POST')
    }
    case 'toggleUser':
      return send('/users/' + action.id + '/status', { active: !state.users.find(u => u.id === action.id).active }, 'PATCH')
    case 'saveSupplier': {
      const { id, ...supplier } = action.supplier
      return send(id ? '/suppliers/' + id : '/suppliers', supplier, id ? 'PUT' : 'POST')
    }
    case 'toggleSupplier':
      return send('/suppliers/' + action.id + '/status', { active: action.active }, 'PATCH')
    case 'createDocument': {
      const doc = action.doc
      if (doc.type === 'issue') return createIssue(doc.requestId, {
        preparedInFull: doc.preparedInFull, lines: doc.lines.map(l => ({ sku: l.sku, preparedQuantity: l.qty })),
      })
      if (doc.type === 'request') return send(routes.request, {
        requesterId: Number(doc.requesterId), receiver: doc.recipient, purpose: doc.purpose, department: doc.department,
        neededOn: doc.neededOn, note: doc.note, lines: doc.lines.map(l => ({ sku: l.sku, quantity: l.qty })),
      })
      if (doc.type === 'receipt') return send(routes.receipt, {
        supplierId: Number(doc.supplierId), reference: doc.reference, date: doc.date, note: doc.note,
        quarantine: doc.quarantine, title: doc.title, lines: doc.lines.map(({sku,expected,received,accepted,damaged}) =>
          ({sku,expected,received,accepted,damaged})),
      })
      return send(routes.count, {
        area: doc.area, title: doc.title, note: doc.note, reason: doc.reason,
        lines: doc.lines.map(({ sku, book, counted, stockVersion }) => ({ sku, book, counted, stockVersion })),
      })
    }
    case 'reviewDocument': {
      const doc = state.documents.find(row => row.id === action.id)
      return send(routes[doc.type] + '/' + doc.key + '/' + action.decision,
        action.decision === 'reject' ? { reason: action.reason } : undefined)
    }
    default: throw new Error('Thao tác không hợp lệ.')
  }
}
