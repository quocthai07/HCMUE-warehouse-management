export const number = n => n.toLocaleString('vi-VN')
export const signed = n => (n > 0 ? '+' : '') + number(n)

export function balanced({ totals, lines }) {
  const fields = ['opening', 'received', 'issued', 'adjustment', 'closing']
  return totals.itemCount === lines.length &&
    lines.every(l => fields.every(k => Number.isSafeInteger(l[k])) &&
      l.opening + l.received - l.issued + l.adjustment === l.closing) &&
    fields.every(k => lines.reduce((sum, line) => sum + line[k], 0) === totals[k])
}

export function safeName(name, format) {
  return /^BM06-BC-\d+\.(csv|xlsx)$/.test(name) && name.endsWith('.' + format) ? name : 'BM06.' + format
}

export function reportRoute(params) {
  const search = new URLSearchParams({ ...params, sku: params.sku ?? '' })
  return 'reports?' + search
}
