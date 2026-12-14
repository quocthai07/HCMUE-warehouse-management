import { lineProblems } from './requestFormat.js'

export default function RequestError({ error, lines }) {
  if (!error) return null
  const problems = Object.entries(lineProblems(error))
  const lineBySku = Object.fromEntries((lines ?? []).map(line => [line.sku, line]))

  return (
    <div role="alert" className="error-banner">
      <div>{error.message}</div>
      {problems.length > 0 && (
        <ul className="request-error-list">
          {problems.map(([sku, item]) => {
            const snapshot = lineBySku[sku]?.availableAtCreation
            const missing = Math.max(0, item.requested - item.available)
            return (
              <li key={sku}>
                <b>{sku}</b> · Yêu cầu {item.requested}, khả dụng hiện tại {item.available}
                {missing > 0 ? ` (thiếu ${missing})` : ''}
                {snapshot != null ? ` · Khả dụng lúc lập: ${snapshot}` : ''}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
