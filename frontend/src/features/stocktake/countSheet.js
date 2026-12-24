// BM05 phân biệt ô chưa đếm với số 0. Không điền sẵn tồn sổ vào cột thực đếm.
export function countRows(items, values) {
  return items.map(item => {
    const raw = values[item.sku] ?? ''
    const empty = raw.trim() === ''
    const value = Number(raw)
    const valid = !empty && Number.isInteger(value) && value >= 0 && value <= 2147483647
    return {
      item, raw, empty, invalid: !empty && !valid,
      belowReserved: valid && value < item.reserved,
      count: valid ? value : null,
      diff: valid ? value - item.onHand : null,
    }
  })
}

export function changedStock(snapshot, current) {
  const bySku = new Map(current.filter(item => item.isActive).map(item => [item.sku, item]))
  return snapshot.length !== bySku.size || snapshot.some(item => {
    const next = bySku.get(item.sku)
    return !next || next.onHand !== item.onHand || next.reserved !== item.reserved || next.unit !== item.unit
  })
}

export function readDrafts(key) {
  const drafts = JSON.parse(sessionStorage.getItem(key) ?? '[]')
  if (!Array.isArray(drafts) || drafts.some(d => !d?.id || !Array.isArray(d.items) || !d.counted)) {
    throw new Error('Không thể đọc các bản nháp kiểm kê trong thẻ này.')
  }
  return drafts
}

const quantity = value => /^\d{1,10}$/.test(value ?? '') && Number(value) <= 2147483647 ? Number(value) : null

export function locationStatus(line) {
  if (!line.difference) return ''
  return line.allLocationsCounted === true ? 'Đã đếm đủ mọi vị trí' : 'Chưa có xác nhận đếm đủ vị trí'
}

export function evaluateLines(lines, rows, reserved) {
  return lines.map(line => {
    const row = rows[line.sku] || {}
    const countedQuantity = quantity(row.count)
    const difference = countedQuantity == null ? null : countedQuantity - line.bookQuantity
    const proposedQuantity = difference ? quantity(row.proposed) : countedQuantity
    const reason = difference ? row.reason?.trim() || null : null
    const allLocationsCounted = difference ? row.allLocationsCounted === true : null
    const problem = countedQuantity == null ? 'Nhập số thực đếm nguyên không âm.'
      : proposedQuantity == null ? 'Nhập mức tồn đề xuất nguyên không âm.'
      : proposedQuantity < reserved.get(line.sku) ? 'Tồn đề xuất thấp hơn lượng giữ chỗ.'
      : difference && !reason ? 'Cần lý do cho dòng chênh lệch.'
      : difference && !allLocationsCounted ? 'Hãy đếm đủ mọi vị trí trong kho và xác nhận trước khi gửi.' : ''
    return { ...line, countedQuantity, difference, proposedQuantity, reason, allLocationsCounted, problem }
  })
}
