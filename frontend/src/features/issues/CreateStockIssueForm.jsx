import { useState } from 'react'
import { createIssue } from './issueApi.js'
import { lineErrors } from './issueFormat.js'
import './issues.css'

/**
 * Thủ kho lập BM03 từ BM02 đã duyệt (FR05). Đặt trong trang chi tiết BM02 cho CLERK.
 * `request` là DTO BM02, `onCreated(issue)` nhận BM03 vừa tạo để mở /bm03/:issueId.
 */
export default function CreateStockIssueForm({ request, onCreated }) {
  const [prepared, setPrepared] = useState(() =>
    Object.fromEntries(request.lines.map((line) => [line.sku, line.quantity])),
  )
  const [preparedInFull, setPreparedInFull] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  if (request.status !== 'APPROVED' || request.issueId) return null

  async function handleSubmit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const issue = await createIssue(request.id, {
        preparedInFull,
        lines: request.lines.map((line) => ({ sku: line.sku, preparedQuantity: Number(prepared[line.sku]) })),
      })
      onCreated?.(issue)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const errors = lineErrors(error)
  return (
    <form className="issue-panel" onSubmit={handleSubmit}>
      <h3>Lập phiếu xuất cho {request.code}</h3>
      <p>Người nhận: {request.receiver}</p>
      <table>
        <thead>
          <tr>
            <th>SKU</th>
            <th>Tên quà</th>
            <th>Số đã duyệt</th>
            <th>Số đã soạn</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {request.lines.map((line) => (
            <tr key={line.sku}>
              <td>{line.sku}</td>
              <td>{line.name}</td>
              <td>
                {line.quantity} {line.unit}
              </td>
              <td>
                <input
                  type="number"
                  min="0"
                  aria-label={`Số đã soạn ${line.sku}`}
                  value={prepared[line.sku]}
                  onChange={(e) => setPrepared({ ...prepared, [line.sku]: e.target.value })}
                />
              </td>
              <td className="issue-error">{errors[line.sku]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <label>
        <input type="checkbox" checked={preparedInFull} onChange={(e) => setPreparedInFull(e.target.checked)} /> Đã
        soạn đủ hàng đạt chuẩn, đối chiếu đúng phiếu gốc
      </label>
      {error && (
        <p className="issue-error" role="alert">
          {error.message}
        </p>
      )}
      <div className="issue-actions">
        <button type="submit" disabled={busy || !preparedInFull}>
          Lập phiếu xuất
        </button>
      </div>
    </form>
  )
}
