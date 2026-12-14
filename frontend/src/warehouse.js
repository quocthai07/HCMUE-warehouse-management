export const ROLE_LABELS = {
  requester: 'Người yêu cầu',
  keeper: 'Thủ kho',
  manager: 'Quản lý kho',
}

export const DOC_LABELS = {
  request: 'Đề xuất cấp quà',
  issue: 'Phiếu xuất',
  receipt: 'Phiếu nhập',
  count: 'Phiếu kiểm kê',
}

export const STATUS_LABELS = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
  completed: 'Hoàn tất',
  recorded: 'Đã ghi nhận',
}

export function today() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  const value = (key) => parts.find((part) => part.type === key).value
  return `${value('year')}-${value('month')}-${value('day')}`
}

export const available = (item) => Number(item.onHand) - Number(item.reserved)
export const isLow = (item) => item.active !== false && Number(item.onHand) <= Number(item.threshold)

function fail(message) { throw new Error(message) }
function text(value) { return String(value ?? '').trim() }
function required(value, label) {
  const result = text(value)
  if (!result) fail(`Vui lòng nhập ${label}.`)
  return result
}
function integer(value, label, minimum = 0) {
  if (value === '' || value === null || value === undefined || typeof value === 'boolean') {
    fail(`${label} phải là số nguyên từ ${minimum} trở lên.`)
  }
  const result = Number(value)
  if (!Number.isSafeInteger(result) || result < minimum) fail(`${label} phải là số nguyên từ ${minimum} trở lên.`)
  return result
}
function validDate(value, label) {
  const result = required(value, label)
  const parsed = new Date(`${result}T00:00:00.000Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== result) {
    fail(`${label} không hợp lệ.`)
  }
  return result
}
function getActor(state, actor) {
  const id = typeof actor === 'string' ? actor : actor?.id
  const current = state.users.find((user) => user.id === id)
  if (!current || current.active === false) fail('Tài khoản không hoạt động. Vui lòng đăng nhập lại.')
  return current
}
function permit(actor, roles) {
  if (!roles.includes(actor.role)) fail('Bạn không có quyền thực hiện thao tác này.')
}
function getItem(state, sku, mustBeActive = true) {
  const item = state.items.find((entry) => entry.sku === text(sku))
  if (!item) fail(`Không tìm thấy mặt hàng ${text(sku) || 'đã chọn'}.`)
  if (mustBeActive && item.active === false) fail(`Mặt hàng ${item.sku} đã ngưng áp dụng.`)
  return item
}
function nextId(entries, prefix) {
  let sequence = entries.length + 1
  while (entries.some((entry) => entry.id === `${prefix}-${String(sequence).padStart(4, '0')}`)) sequence += 1
  return `${prefix}-${String(sequence).padStart(4, '0')}`
}
function checkLines(state, lines, normalize, mustBeActive = true) {
  if (!Array.isArray(lines) || lines.length === 0) fail('Phiếu phải có ít nhất một mặt hàng.')
  const seen = new Set()
  return lines.map((line) => {
    const item = getItem(state, line.sku, mustBeActive)
    if (seen.has(item.sku)) fail(`Mã ${item.sku} bị lặp trên phiếu. Vui lòng gộp số lượng vào một dòng.`)
    seen.add(item.sku)
    return { sku: item.sku, ...normalize(line, item) }
  })
}
function checkStock(state, lines) {
  for (const line of lines) {
    const item = getItem(state, line.sku)
    if (available(item) < line.qty) fail(`${item.name}: chỉ còn ${available(item)} ${item.unit} khả dụng, cần ${line.qty}. Toàn bộ phiếu chưa được xử lý.`)
  }
}
function recordMovement(state, doc, actor, item, type, qty, before, note = '') {
  state.movements.push({
    id: nextId(state.movements, 'BD'), date: today(), type, sku: item.sku, qty,
    before, after: item.onHand, documentId: doc.id, actorId: actor.id,
    note: text(note || doc.reason || doc.note || doc.title),
  })
}
function guardManagers(state, changed) {
  if (!state.users.some((user) => user.id !== changed.id && user.active !== false && user.role === 'manager')
      && (changed.active === false || changed.role !== 'manager')) {
    fail('Cần duy trì ít nhất một tài khoản Quản lý kho đang hoạt động.')
  }
}

export function visibleDocuments(state, actor) {
  let current
  try { current = getActor(state, actor) } catch { return [] }
  if (current.role !== 'requester') return [...state.documents]
  const ownRequests = new Set(state.documents
    .filter((doc) => doc.type === 'request' && (doc.requesterId === current.id || doc.createdBy === current.id))
    .map((doc) => doc.id))
  return state.documents.filter((doc) => ownRequests.has(doc.id)
    || (doc.type === 'issue' && ownRequests.has(doc.requestId)))
}

export function applyAction(state, actor, action) {
  const current = getActor(state, actor)
  if (!action || typeof action.kind !== 'string') fail('Thao tác không hợp lệ.')
  // All validation and mutations happen on a private copy: errors never partly update the caller.
  const next = structuredClone(state)

  if (action.kind === 'saveItem') {
    permit(current, ['keeper', 'manager'])
    const input = action.item || {}
    const sku = required(input.sku, 'mã SKU').toUpperCase()
    if (!/^[A-Z0-9][A-Z0-9._-]{1,31}$/.test(sku)) fail('SKU cần 2–32 ký tự chữ, số, dấu chấm, gạch nối hoặc gạch dưới.')
    const originalSku = text(action.originalSku)
    const previous = originalSku ? getItem(next, originalSku, false) : null
    if (next.items.some((item) => item.sku === sku && item.sku !== previous?.sku)) fail('Mã SKU đã tồn tại.')
    if (previous && previous.sku !== sku && (next.documents.some((doc) => doc.lines.some((line) => line.sku === previous.sku))
      || next.movements.some((movement) => movement.sku === previous.sku))) fail('Không thể đổi SKU đã phát sinh chứng từ. Hãy giữ mã hiện tại để bảo toàn lịch sử.')
    const item = {
      sku, name: required(input.name, 'tên quà'), category: required(input.category, 'nhóm hàng'),
      unit: required(input.unit, 'đơn vị tính'), threshold: integer(input.threshold, 'Ngưỡng tồn tối thiểu'),
      description: text(input.description), onHand: previous?.onHand ?? 0,
      reserved: previous?.reserved ?? 0, damaged: previous?.damaged ?? 0,
      active: previous ? previous.active !== false : true,
    }
    if (previous) next.items[next.items.indexOf(previous)] = item
    else next.items.push(item)
    return next
  }

  if (action.kind === 'toggleItem') {
    permit(current, ['keeper', 'manager'])
    const item = getItem(next, action.sku, false)
    item.active = item.active === false
    return next
  }

  if (action.kind === 'saveUser') {
    permit(current, ['manager'])
    const input = action.user || {}
    const previous = input.id ? next.users.find((user) => user.id === input.id) : null
    if (input.id && !previous) fail('Không tìm thấy tài khoản cần cập nhật.')
    const username = required(input.username, 'tên đăng nhập').toLowerCase()
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) fail('Tên đăng nhập cần 3–40 ký tự chữ không dấu, số, dấu chấm, gạch nối hoặc gạch dưới.')
    if (next.users.some((user) => user.id !== previous?.id && user.username.toLowerCase() === username)) fail('Tên đăng nhập đã tồn tại.')
    if (!Object.hasOwn(ROLE_LABELS, input.role)) fail('Vai trò không hợp lệ.')
    const user = {
      id: previous?.id || nextId(next.users, 'ND'), name: required(input.name, 'họ và tên'), username,
      department: required(input.department, 'đơn vị'), role: input.role,
      active: previous ? previous.active !== false : true,
    }
    if (previous?.role === 'manager') guardManagers(next, user)
    if (previous) next.users[next.users.indexOf(previous)] = user
    else next.users.push(user)
    return next
  }

  if (action.kind === 'toggleUser') {
    permit(current, ['manager'])
    const user = next.users.find((entry) => entry.id === action.id)
    if (!user) fail('Không tìm thấy tài khoản.')
    if (user.id === current.id && user.active !== false) fail('Bạn không thể tự khóa tài khoản đang sử dụng.')
    const changed = { ...user, active: user.active === false }
    if (user.role === 'manager') guardManagers(next, changed)
    user.active = changed.active
    return next
  }

  if (action.kind === 'createDocument') {
    const input = action.doc || {}
    if (!Object.hasOwn(DOC_LABELS, input.type)) fail('Loại chứng từ không hợp lệ.')
    permit(current, input.type === 'request' ? ['requester', 'keeper'] : ['keeper'])
    const doc = {
      id: nextId(next.documents, { request: 'DX', issue: 'PX', receipt: 'PN', count: 'KK' }[input.type]),
      type: input.type, status: 'pending', date: validDate(input.date || today(), 'Ngày lập'),
      title: text(input.title) || DOC_LABELS[input.type], createdBy: current.id,
      requesterId: '', department: text(input.department), recipient: text(input.recipient),
      neededOn: text(input.neededOn), purpose: text(input.purpose), supplier: text(input.supplier),
      reference: text(input.reference), area: text(input.area), reason: text(input.reason),
      note: text(input.note), requestId: '', lines: [], reviewedBy: '', reviewedAt: '', decisionReason: '',
    }
    if (input.type === 'request') {
      const requesterId = current.role === 'requester' ? current.id : required(input.requesterId, 'người yêu cầu thực tế')
      const requester = next.users.find((user) => user.id === requesterId && user.role === 'requester' && user.active !== false)
      if (!requester) fail('Vui lòng chọn một Người yêu cầu đang hoạt động.')
      doc.requesterId = requester.id
      doc.department = required(input.department || requester.department, 'đơn vị yêu cầu')
      doc.recipient = required(input.recipient, 'người nhận')
      doc.purpose = required(input.purpose, 'mục đích sử dụng')
      doc.neededOn = validDate(input.neededOn, 'Ngày cần nhận')
      if (doc.neededOn < doc.date) fail('Ngày cần nhận không được trước ngày lập đề xuất.')
      doc.lines = checkLines(next, input.lines, (line) => ({ qty: integer(line.qty, 'Số lượng yêu cầu', 1) }))
      checkStock(next, doc.lines)
    } else if (input.type === 'issue') {
      const request = next.documents.find((entry) => entry.id === input.requestId && entry.type === 'request')
      if (!request || request.status !== 'approved') fail('Chỉ lập phiếu xuất từ đề xuất đã được duyệt và giữ chỗ.')
      if (next.documents.some((entry) => entry.type === 'issue' && entry.requestId === request.id)) fail('Đề xuất đã có phiếu xuất tương ứng; không được chia đợt hoặc tạo phiếu trùng.')
      if (!input.preparedInFull || !input.lines?.length) fail('Cần xác nhận đã soạn đủ hàng.')
      const prepared = checkLines(next, input.lines, line => ({ qty: integer(line.qty, 'Số lượng xuất', 1) }), false)
      if (prepared.length !== request.lines.length || prepared.some(line => !request.lines.some(entry => entry.sku === line.sku && entry.qty === line.qty))) {
        fail('Mặt hàng và số lượng xuất phải khớp toàn bộ đề xuất đã duyệt.')
      }
      for (const line of request.lines) {
        const item = getItem(next, line.sku, false)
        if (item.reserved < line.qty || item.onHand < line.qty) fail(`Số giữ chỗ hoặc tồn thực tế của ${item.name} không đủ. Vui lòng đối soát.`)
      }
      Object.assign(doc, {
        requestId: request.id, requesterId: request.requesterId, department: request.department,
        recipient: request.recipient, neededOn: request.neededOn, purpose: request.purpose,
        lines: structuredClone(request.lines),
      })
    } else if (input.type === 'receipt') {
      doc.supplier = required(input.supplier, 'nhà cung cấp')
      doc.reference = required(input.reference, 'chứng từ giao nhận')
      doc.lines = checkLines(next, input.lines, (line) => {
        const expected = integer(line.expected, 'Số theo chứng từ')
        const received = integer(line.received, 'Số thực nhận', 1)
        const accepted = integer(line.accepted, 'Số đạt chuẩn')
        const damaged = integer(line.damaged, 'Số lỗi / hỏng')
        if (received !== accepted + damaged) fail('Số thực nhận phải bằng số đạt chuẩn cộng số lỗi / hỏng ở mọi dòng.')
        return { expected, received, accepted, damaged }
      })
      if (doc.lines.some((line) => line.damaged > 0) && !doc.note && !doc.reason) fail('Vui lòng ghi tình trạng hoặc lý do hàng lỗi / hỏng.')
    } else {
      doc.area = required(input.area, 'phạm vi kiểm kê')
      doc.lines = checkLines(next, input.lines, (line, item) => {
        if (line.book !== undefined && integer(line.book, 'Tồn ghi nhận') !== item.onHand) fail(`${item.name}: tồn đã thay đổi. Hãy tải lại số tồn trước khi kiểm kê.`)
        return { book: item.onHand, counted: integer(line.counted, 'Số thực đếm') }
      }, false)
      if (doc.lines.every((line) => line.counted === line.book)) doc.status = 'recorded'
      else doc.reason = required(input.reason, 'lý do chênh lệch kiểm kê')
    }
    next.documents.unshift(doc)
    return next
  }

  if (action.kind === 'reviewDocument') {
    permit(current, ['manager'])
    const doc = next.documents.find((entry) => entry.id === action.id)
    if (!doc) fail('Không tìm thấy chứng từ.')
    if (doc.status !== 'pending') fail('Chỉ chứng từ Chờ duyệt mới được xét duyệt. Chứng từ này đã được xử lý.')
    if (!['approve', 'reject'].includes(action.decision)) fail('Kết quả xét duyệt không hợp lệ.')
    if (doc.createdBy === current.id) fail('Không được tự duyệt chứng từ mình lập.')
    if (action.decision === 'reject') {
      doc.decisionReason = required(action.reason, 'lý do từ chối')
      doc.status = 'rejected'
    } else {
      if (doc.type === 'request') {
        checkStock(next, doc.lines)
        for (const line of doc.lines) getItem(next, line.sku).reserved += line.qty
      } else if (doc.type === 'issue') {
        const request = next.documents.find((entry) => entry.id === doc.requestId && entry.type === 'request')
        if (!request || request.status !== 'approved') fail('Đề xuất gốc không còn ở trạng thái Đã duyệt.')
        for (const line of doc.lines) {
          const item = getItem(next, line.sku, false)
          if (item.reserved < line.qty || item.onHand < line.qty) fail(`Không đủ hàng đã giữ chỗ cho ${item.name}.`)
        }
      } else if (doc.type === 'receipt') {
        for (const line of doc.lines) {
          const item = getItem(next, line.sku, false)
          if (line.received !== line.accepted + line.damaged) fail('Số lượng nhập không cân bằng. Cần đối soát trước khi duyệt.')
          const before = item.onHand
          item.onHand += line.accepted
          item.damaged += line.damaged
          if (line.accepted > 0) recordMovement(next, doc, current, item, 'receipt', line.accepted, before)
        }
      } else if (doc.type === 'count') {
        for (const line of doc.lines) {
          const item = getItem(next, line.sku, false)
          if (item.onHand !== line.book) fail(`${item.name}: tồn đã thay đổi kể từ lúc kiểm kê. Cần kiểm đếm và lập phiếu mới.`)
          if (line.counted < item.reserved) fail(`${item.name}: số thực đếm nhỏ hơn lượng đang giữ chỗ (${item.reserved}). Cần đối soát trước khi điều chỉnh.`)
        }
        for (const line of doc.lines) {
          const item = getItem(next, line.sku, false)
          const before = item.onHand
          item.onHand = line.counted
          if (line.counted !== line.book) recordMovement(next, doc, current, item, 'adjustment', line.counted - line.book, before)
        }
      }
      doc.status = 'approved'
      doc.decisionReason = text(action.reason)
    }
    doc.reviewedBy = current.id
    doc.reviewedAt = new Date().toISOString()
    return next
  }

  if (action.kind === 'handover') {
    permit(current, ['keeper'])
    const doc = next.documents.find((entry) => entry.id === action.id && entry.type === 'issue')
    if (!doc || doc.status !== 'approved') fail('Chỉ bàn giao phiếu xuất đã được phê duyệt và chưa hoàn tất.')
    if (!action.signedReceipt || !action.deliveredInFull) fail('Cần xác nhận người nhận đã ký và hàng đã rời kho trước khi hoàn tất.')
    const request = next.documents.find((entry) => entry.id === doc.requestId && entry.type === 'request')
    if (!request || request.status !== 'approved') fail('Đề xuất gốc không còn hợp lệ để bàn giao.')
    const conditionNote = required(action.conditionNote, 'tình trạng hàng')
    if (conditionNote.length > 200 || text(action.notes).length > 500) fail('Tình trạng hoặc ghi chú vượt độ dài cho phép.')
    const leftAt = Date.parse(action.leftAt)
    if (!Number.isFinite(leftAt) || leftAt < Date.parse(doc.reviewedAt) - 120000 || leftAt > Date.now() + 120000) {
      fail('Giờ rời kho phải từ lúc duyệt phiếu xuất đến hiện tại.')
    }
    const issued = checkLines(next, action.lines, line => ({ qty: integer(line.issuedQuantity, 'Số thực xuất', 1) }), false)
    if (issued.length !== doc.lines.length || doc.lines.some(line => !issued.some(other => other.sku === line.sku && other.qty === line.qty))) {
      fail('Cần giao đủ từng mặt hàng theo số lượng đã duyệt.')
    }
    for (const line of doc.lines) {
      const item = getItem(next, line.sku, false)
      if (item.onHand < line.qty || item.reserved < line.qty) fail(`${item.name}: không đủ tồn hoặc lượng giữ chỗ để bàn giao toàn bộ phiếu.`)
    }
    for (const line of doc.lines) {
      const item = getItem(next, line.sku, false)
      const before = item.onHand
      item.onHand -= line.qty
      item.reserved -= line.qty
      recordMovement(next, doc, current, item, 'issue', line.qty, before, action.notes)
    }
    Object.assign(doc, { status: 'completed', handoverBy: current.id, handoverAt: today(), signedOff: true, leftWarehouse: true, handoverNote: text(action.notes), conditionNote, leftAt: action.leftAt })
    request.status = 'completed'
    return next
  }

  fail('Thao tác chưa được hỗ trợ.')
}

function movementDelta(movement) {
  if (Number.isFinite(movement.delta)) return movement.delta
  return movement.type === 'issue' ? -Number(movement.qty) : Number(movement.qty)
}

export function reportRows(state, filters = {}) {
  const from = filters.from ? validDate(filters.from, 'Từ ngày') : '0000-01-01'
  const to = filters.to ? validDate(filters.to, 'Đến ngày') : '9999-12-31'
  if (from > to) fail('Từ ngày không được sau đến ngày.')
  return state.items.filter((item) => !filters.sku || filters.sku === 'all' || item.sku === filters.sku).map((item) => {
    const movements = state.movements.filter((movement) => movement.sku === item.sku)
    const baseline = item.onHand - movements.reduce((sum, movement) => sum + movementDelta(movement), 0)
    const opening = baseline + movements.filter((movement) => movement.date < from).reduce((sum, movement) => sum + movementDelta(movement), 0)
    const period = movements.filter((movement) => movement.date >= from && movement.date <= to)
    const received = period.filter((movement) => movement.type === 'receipt').reduce((sum, movement) => sum + Number(movement.qty), 0)
    const issued = period.filter((movement) => movement.type === 'issue').reduce((sum, movement) => sum + Number(movement.qty), 0)
    const adjusted = period.filter((movement) => movement.type === 'adjustment').reduce((sum, movement) => sum + movementDelta(movement), 0)
    return { sku: item.sku, name: item.name, unit: item.unit, opening, received, issued, adjusted, closing: opening + received - issued + adjusted }
  })
}

function relativeDate(offset) {
  const date = new Date(`${today()}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export function createInitialState() {
  const users = [
    { id: 'ND-0001', name: 'Nguyễn Hoàng Long', username: 'hoanglong', department: 'Phòng Hành chính – Tổng hợp', role: 'manager', active: true },
    { id: 'ND-0002', name: 'Đổng Quốc Thái', username: 'quocthai', department: 'Kho quà lưu niệm HCMUE', role: 'keeper', active: true },
    { id: 'ND-0003', name: 'Trần Nguyễn Xuân Sơn', username: 'xuanson', department: 'Khoa Công nghệ thông tin', role: 'requester', active: true },
    { id: 'ND-0004', name: 'Đặng Nhật Tinh', username: 'nhattinh', department: 'Đoàn Thanh niên – Hội Sinh viên', role: 'requester', active: true },
    { id: 'ND-0005', name: 'Lê Minh Anh', username: 'minhanh', department: 'Phòng Hợp tác Quốc tế', role: 'requester', active: false },
  ]
  const items = [
    ['HCM-LY-01', 'Ly sứ HCMUE', 'Đồ lưu niệm', 'Cái', 30, 180, 30, 3, 'Ly sứ trắng in biểu trưng Trường Đại học Sư phạm TP.HCM.'],
    ['HCM-BINH-01', 'Bình giữ nhiệt HCMUE', 'Đồ lưu niệm', 'Bình', 20, 64, 10, 0, 'Bình inox 500 ml, màu xanh nhận diện.'],
    ['HCM-SO-01', 'Sổ tay bìa cứng HCMUE', 'Văn phòng phẩm', 'Quyển', 40, 240, 0, 0, 'Sổ A5 dùng làm quà tặng hội thảo và đại biểu.'],
    ['HCM-BUT-01', 'Bút bi nhận diện HCMUE', 'Văn phòng phẩm', 'Cây', 100, 480, 0, 0, 'Bút mực xanh, thân in tên trường.'],
    ['HCM-TUI-01', 'Túi vải canvas HCMUE', 'Phụ kiện', 'Túi', 30, 24, 0, 0, 'Túi vải canvas dành cho chương trình sinh viên.'],
    ['HCM-MK-01', 'Móc khóa biểu trưng trường', 'Phụ kiện', 'Cái', 50, 320, 0, 0, 'Móc khóa kim loại biểu trưng HCMUE.'],
    ['HCM-AO-01', 'Áo polo HCMUE', 'Trang phục', 'Áo', 20, 78, 0, 0, 'Áo polo màu xanh, số lượng tổng hợp trong kho.'],
    ['HCM-GAU-01', 'Gấu bông tốt nghiệp', 'Đồ lưu niệm', 'Con', 15, 12, 0, 0, 'Gấu bông áo cử nhân, quà tặng mùa tốt nghiệp.'],
    ['HCM-HUY-01', 'Huy hiệu HCMUE', 'Phụ kiện', 'Cái', 50, 150, 0, 0, 'Huy hiệu cài áo biểu trưng trường.'],
    ['HCM-HOP-01', 'Hộp quà lưu niệm', 'Bao bì quà tặng', 'Hộp', 25, 90, 0, 0, 'Hộp giấy cứng dùng cho bộ quà đại biểu.'],
  ].map(([sku, name, category, unit, threshold, onHand, reserved, damaged, description]) => ({ sku, name, category, unit, threshold, onHand, reserved, damaged, description, active: true }))
  const base = { createdBy: 'ND-0002', requesterId: '', department: '', recipient: '', neededOn: '', purpose: '', supplier: '', reference: '', area: '', reason: '', note: '', requestId: '', reviewedBy: '', reviewedAt: '', decisionReason: '' }
  const documents = [
    { ...base, id: 'DX-0001', type: 'request', status: 'pending', date: relativeDate(0), title: 'Quà đón tân sinh viên', createdBy: 'ND-0004', requesterId: 'ND-0004', department: users[3].department, recipient: 'Đặng Nhật Tinh', neededOn: relativeDate(5), purpose: 'Tặng đại biểu chương trình đón tân sinh viên.', lines: [{ sku: 'HCM-SO-01', qty: 30 }, { sku: 'HCM-BUT-01', qty: 30 }] },
    { ...base, id: 'DX-0002', type: 'request', status: 'approved', date: relativeDate(-2), title: 'Quà hội thảo chuyển đổi số', createdBy: 'ND-0003', requesterId: 'ND-0003', department: users[2].department, recipient: 'Trần Nguyễn Xuân Sơn', neededOn: relativeDate(3), purpose: 'Quà tặng báo cáo viên và khách mời hội thảo.', reviewedBy: 'ND-0001', reviewedAt: relativeDate(-1), lines: [{ sku: 'HCM-LY-01', qty: 30 }, { sku: 'HCM-BINH-01', qty: 10 }] },
    { ...base, id: 'PN-0003', type: 'receipt', status: 'pending', date: relativeDate(0), title: 'Nhập bổ sung túi vải và gấu bông', supplier: 'Công ty Quà tặng Sài Gòn', reference: 'GH-2026-128', note: 'Hai túi lỗi đường may, đã cách ly để đổi hàng.', lines: [{ sku: 'HCM-TUI-01', expected: 100, received: 98, accepted: 96, damaged: 2 }, { sku: 'HCM-GAU-01', expected: 40, received: 40, accepted: 40, damaged: 0 }] },
    { ...base, id: 'KK-0004', type: 'count', status: 'pending', date: relativeDate(0), title: 'Đối soát áo polo sau sắp xếp kho', area: 'Kho quà lưu niệm – Kệ B', reason: 'Phát hiện 2 áo ố màu sau khi kiểm đếm; đề xuất tách khỏi tồn đạt chuẩn.', lines: [{ sku: 'HCM-AO-01', book: 78, counted: 76 }] },
    { ...base, id: 'DX-0005', type: 'request', status: 'completed', date: relativeDate(-8), title: 'Quà chương trình giao lưu sinh viên', createdBy: 'ND-0004', requesterId: 'ND-0004', department: users[3].department, recipient: 'Đặng Nhật Tinh', neededOn: relativeDate(-5), purpose: 'Tặng đại biểu chương trình giao lưu sinh viên.', reviewedBy: 'ND-0001', reviewedAt: relativeDate(-7), lines: [{ sku: 'HCM-LY-01', qty: 20 }, { sku: 'HCM-SO-01', qty: 40 }] },
    { ...base, id: 'PX-0006', type: 'issue', status: 'completed', date: relativeDate(-6), title: 'Bàn giao quà giao lưu sinh viên', requestId: 'DX-0005', requesterId: 'ND-0004', department: users[3].department, recipient: 'Đặng Nhật Tinh', purpose: 'Tặng đại biểu chương trình giao lưu sinh viên.', reviewedBy: 'ND-0001', reviewedAt: relativeDate(-6), handoverBy: 'ND-0002', handoverAt: relativeDate(-5), signedOff: true, leftWarehouse: true, handoverNote: 'Đã đối chiếu đủ hàng, người nhận ký và hàng đã rời kho.', lines: [{ sku: 'HCM-LY-01', qty: 20 }, { sku: 'HCM-SO-01', qty: 40 }] },
    { ...base, id: 'PN-0007', type: 'receipt', status: 'approved', date: relativeDate(-12), title: 'Nhập ly sứ từ nhà cung cấp', supplier: 'Công ty Gốm sứ Việt', reference: 'GH-2026-115', note: '3 ly nứt men đã cách ly, chỉ cộng 97 ly đạt chuẩn.', reviewedBy: 'ND-0001', reviewedAt: relativeDate(-11), lines: [{ sku: 'HCM-LY-01', expected: 100, received: 100, accepted: 97, damaged: 3 }] },
    { ...base, id: 'KK-0008', type: 'count', status: 'recorded', date: relativeDate(-3), title: 'Kiểm kê huy hiệu định kỳ', area: 'Kho quà lưu niệm – Kệ C', note: 'Số thực đếm khớp sổ, không phát sinh điều chỉnh.', lines: [{ sku: 'HCM-HUY-01', book: 150, counted: 150 }] },
    { ...base, id: 'DX-0009', type: 'request', status: 'rejected', date: relativeDate(-4), title: 'Quà cho buổi họp câu lạc bộ', createdBy: 'ND-0003', requesterId: 'ND-0003', department: users[2].department, recipient: 'Trần Nguyễn Xuân Sơn', neededOn: relativeDate(1), purpose: 'Tặng thành viên câu lạc bộ.', reviewedBy: 'ND-0001', reviewedAt: relativeDate(-3), decisionReason: 'Đề nghị bổ sung kế hoạch và danh sách người nhận.', lines: [{ sku: 'HCM-MK-01', qty: 20 }] },
  ]
  const movements = [
    { id: 'BD-0001', date: relativeDate(-11), type: 'receipt', sku: 'HCM-LY-01', qty: 97, before: 103, after: 200, documentId: 'PN-0007', actorId: 'ND-0001', note: 'Chỉ nhập 97 ly đạt chuẩn; 3 ly lỗi cách ly.' },
    { id: 'BD-0002', date: relativeDate(-5), type: 'issue', sku: 'HCM-LY-01', qty: 20, before: 200, after: 180, documentId: 'PX-0006', actorId: 'ND-0002', note: 'Bàn giao đủ hàng, đã ký nhận.' },
    { id: 'BD-0003', date: relativeDate(-5), type: 'issue', sku: 'HCM-SO-01', qty: 40, before: 280, after: 240, documentId: 'PX-0006', actorId: 'ND-0002', note: 'Bàn giao đủ hàng, đã ký nhận.' },
  ]
  // Lịch sử mẫu cho biểu đồ. Mỗi dòng nhập, xuất đều liên kết với chứng từ.
  const history = [
    [6, 86, 28, 'HCM-MK-01', 'Hội nghị sinh viên'],
    [5, 52, 0, 'HCM-AO-01', 'Chương trình tình nguyện'],
    [4, 105, 46, 'HCM-SO-01', 'Tập huấn cán bộ Đoàn'],
    [3, 70, 32, 'HCM-LY-01', 'Đón đoàn khách quốc tế'],
    [2, 96, 74, 'HCM-AO-01', 'Ngày hội tư vấn tuyển sinh'],
    [1, 140, 54, 'HCM-MK-01', 'Giao lưu các câu lạc bộ'],
    [0, 118, 80, 'HCM-SO-01', 'Hội thảo giáo dục'],
  ]
  for (const [days, received, qty, sku, purpose] of history) {
    const date = relativeDate(-days)
    const item = items.find(entry => entry.sku === sku)
    const receipt = {
      ...base, id: nextId(documents, 'PN'), type: 'receipt', date, status: 'approved',
      title: 'Nhập bổ sung ' + item.name, supplier: 'Công ty Quà tặng Sài Gòn',
      reference: 'GH-' + date, reviewedBy: users[0].id, reviewedAt: date,
      lines: [{ sku, expected: received, received, accepted: received, damaged: 0 }],
    }
    documents.push(receipt)
    movements.push({ id: nextId(movements, 'BD'), date, type: 'receipt', sku, qty: received, documentId: receipt.id, actorId: users[0].id })
    if (!qty) continue
    const requester = users[2 + days % 2]
    const request = {
      ...base, id: nextId(documents, 'DX'), type: 'request', date, status: 'completed',
      title: purpose, purpose, requesterId: requester.id, createdBy: requester.id,
      recipient: requester.name, department: requester.department, neededOn: date,
      reviewedBy: users[0].id, reviewedAt: date, lines: [{ sku, qty }],
    }
    documents.push(request)
    const issue = {
      ...request, id: nextId(documents, 'PX'), type: 'issue', requestId: request.id,
      createdBy: users[1].id, handoverBy: users[1].id, handoverAt: date,
      signedOff: true, leftWarehouse: true, conditionNote: 'Hàng nguyên vẹn',
    }
    documents.push(issue)
    movements.push({ id: nextId(movements, 'BD'), date, type: 'issue', sku, qty, documentId: issue.id, actorId: users[1].id })
  }
  const balances = new Map(items.map(item => [item.sku, item.onHand]))
  for (const move of [...movements].sort((a, b) => a.date.localeCompare(b.date)).reverse()) {
    move.after = balances.get(move.sku)
    move.before = move.after - movementDelta(move)
    balances.set(move.sku, move.before)
  }
  return { items, users, documents, movements }
}
