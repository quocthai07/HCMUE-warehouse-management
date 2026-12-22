// Số liệu tổng quan của quản lý kho, tính từ phiếu nhập (BM04) và phiếu xuất (BM03) thật.
const TIME_ZONE = 'Asia/Ho_Chi_Minh'
const DAY = 86400000

/** Ngày theo giờ Việt Nam dạng YYYY-MM-DD. */
export const vietnamDate = iso => new Date(iso).toLocaleDateString('sv-SE', { timeZone: TIME_ZONE })

/** Tháng trước của "YYYY-MM". */
export function previousMonth(month) {
  const [year, value] = month.split('-').map(Number)
  return value === 1 ? `${year - 1}-12` : `${year}-${String(value - 1).padStart(2, '0')}`
}

/** % thay đổi số chứng từ lập trong tháng của `today` so với tháng trước; null khi tháng trước không có. */
export function monthChange(dates, today) {
  const month = today.slice(0, 7)
  const before = previousMonth(month)
  const now = dates.filter(date => date && vietnamDate(date).startsWith(month)).length
  const prev = dates.filter(date => date && vietnamDate(date).startsWith(before)).length
  return { percent: prev ? (now - prev) / prev * 100 : null, month: Number(before.slice(5)) }
}

/**
 * Số lượng nhập (đạt chuẩn của phiếu đã duyệt, theo ngày duyệt) và xuất (thực xuất của phiếu hoàn tất,
 * theo ngày hoàn tất) trong `days` ngày tới `today`, kèm tổng xuất theo SKU trong cùng kỳ.
 */
export function dailyMoves(receipts, issues, today, days) {
  const end = Date.parse(today + 'T00:00:00Z')
  const series = Array.from({ length: days }, (_, i) => ({
    date: new Date(end - (days - 1 - i) * DAY).toISOString().slice(0, 10), receipt: 0, issue: 0,
  }))
  const byDate = new Map(series.map(row => [row.date, row]))
  const top = new Map()
  for (const receipt of receipts) {
    const day = receipt.status === 'APPROVED' && receipt.reviewedAt && byDate.get(vietnamDate(receipt.reviewedAt))
    if (day) day.receipt += receipt.lines.reduce((sum, line) => sum + line.acceptedQuantity, 0)
  }
  for (const issue of issues) {
    const day = issue.status === 'COMPLETED' && issue.completedAt && byDate.get(vietnamDate(issue.completedAt))
    if (!day) continue
    for (const line of issue.lines) {
      const quantity = line.issuedQuantity ?? 0
      day.issue += quantity
      const total = top.get(line.sku) ?? { sku: line.sku, name: line.name, quantity: 0 }
      total.quantity += quantity
      top.set(line.sku, total)
    }
  }
  return { series, top: [...top.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 4) }
}
