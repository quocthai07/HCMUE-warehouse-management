import { useCallback, useEffect, useState } from 'react'
import { approveIssue, completeIssue, getIssue } from './issueApi.js'
import { ISSUE_STATUS_LABELS, formatTime, lineErrors, toVietnamIso, vietnamNowInput } from './issueFormat.js'
import './issues.css'

/**
 * Trang BM03 cho route /bm03/:issueId (FR06, FR07).
 * `role` là vai trò người đăng nhập: MANAGER thấy nút duyệt, CLERK thấy form bàn giao.
 */
export default function StockIssueDetail({ issueId, role }) {
  const [issue, setIssue] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => getIssue(issueId).then(setIssue, setError), [issueId])

  useEffect(() => {
    load()
  }, [load])

  async function run(action) {
    setBusy(true)
    setError(null)
    try {
      setIssue(await action())
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  if (!issue) {
    return error ? (
      <p className="issue-error" role="alert">
        {error.message}
      </p>
    ) : (
      <p>Đang tải phiếu xuất…</p>
    )
  }

  const errors = lineErrors(error)
  const canHandOver = role === 'CLERK' && issue.status === 'READY'
  return (
    <section className="issue-panel">
      <h2>
        Phiếu xuất {issue.code} · {ISSUE_STATUS_LABELS[issue.status] ?? issue.status}
      </h2>
      <dl>
        <dt>Đề xuất gốc</dt>
        <dd>
          {issue.requestCode} · duyệt lúc {formatTime(issue.requestReviewedAt)}
        </dd>
        <dt>Bộ phận</dt>
        <dd>{issue.department}</dd>
        <dt>Mục đích</dt>
        <dd>{issue.purpose}</dd>
        <dt>Người nhận</dt>
        <dd>{issue.receiver}</dd>
        <dt>Lập lúc</dt>
        <dd>{formatTime(issue.createdAt)}</dd>
        <dt>Duyệt lúc</dt>
        <dd>{formatTime(issue.approvedAt)}</dd>
      </dl>

      {canHandOver ? (
        <HandoverForm issue={issue} busy={busy} errors={errors} onSubmit={(body) => run(() => completeIssue(issue.id, body))} />
      ) : (
        <IssueLines issue={issue} />
      )}

      {issue.status === 'COMPLETED' && (
        <dl>
          <dt>Ký nhận</dt>
          <dd>{issue.signedReceipt ? 'Đã ký nhận' : 'Chưa'}</dd>
          <dt>Tình trạng</dt>
          <dd>{issue.conditionNote}</dd>
          <dt>Ghi chú</dt>
          <dd>{issue.notes ?? '—'}</dd>
          <dt>Rời kho lúc</dt>
          <dd>{formatTime(issue.leftAt)}</dd>
          <dt>Hoàn tất lúc</dt>
          <dd>{formatTime(issue.completedAt)}</dd>
        </dl>
      )}

      {error && (
        <p className="issue-error" role="alert">
          {error.message}
        </p>
      )}
      <div className="issue-actions">
        {role === 'MANAGER' && issue.status === 'PENDING' && (
          <button type="button" disabled={busy} onClick={() => run(() => approveIssue(issue.id))}>
            Duyệt phiếu xuất
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setError(null)
            load()
          }}
        >
          Làm mới
        </button>
      </div>
    </section>
  )
}

function IssueLines({ issue }) {
  return (
    <table>
      <thead>
        <tr>
          <th>SKU</th>
          <th>Tên quà</th>
          <th>Số duyệt</th>
          <th>Thực xuất</th>
        </tr>
      </thead>
      <tbody>
        {issue.lines.map((line) => (
          <tr key={line.sku}>
            <td>{line.sku}</td>
            <td>{line.name}</td>
            <td>
              {line.approvedQuantity} {line.unit}
            </td>
            <td>{line.issuedQuantity}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function HandoverForm({ issue, busy, errors, onSubmit }) {
  const [issued, setIssued] = useState(() =>
    Object.fromEntries(issue.lines.map((line) => [line.sku, line.approvedQuantity])),
  )
  const [deliveredInFull, setDeliveredInFull] = useState(false)
  const [signedReceipt, setSignedReceipt] = useState(false)
  const [conditionNote, setConditionNote] = useState('Hàng nguyên vẹn')
  const [notes, setNotes] = useState('')
  const [leftAt, setLeftAt] = useState(vietnamNowInput)

  function handleSubmit(event) {
    event.preventDefault()
    onSubmit({
      deliveredInFull,
      signedReceipt,
      conditionNote,
      notes,
      leftAt: toVietnamIso(leftAt),
      lines: issue.lines.map((line) => ({ sku: line.sku, issuedQuantity: Number(issued[line.sku]) })),
    })
  }

  return (
    <form className="issue-panel" onSubmit={handleSubmit}>
      <h3>Xác nhận bàn giao</h3>
      <table>
        <thead>
          <tr>
            <th>SKU</th>
            <th>Tên quà</th>
            <th>Số duyệt</th>
            <th>Thực xuất</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {issue.lines.map((line) => (
            <tr key={line.sku}>
              <td>{line.sku}</td>
              <td>{line.name}</td>
              <td>
                {line.approvedQuantity} {line.unit}
              </td>
              <td>
                <input
                  type="number"
                  min="0"
                  aria-label={`Thực xuất ${line.sku}`}
                  value={issued[line.sku]}
                  onChange={(e) => setIssued({ ...issued, [line.sku]: e.target.value })}
                />
              </td>
              <td className="issue-error">{errors[line.sku]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <label>
        Tình trạng hàng{' '}
        <input required maxLength={200} value={conditionNote} onChange={(e) => setConditionNote(e.target.value)} />
      </label>
      <label>
        Ghi chú <input maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <label>
        Giờ rời kho (giờ Việt Nam){' '}
        <input type="datetime-local" step="1" required value={leftAt} onChange={(e) => setLeftAt(e.target.value)} />
      </label>
      <label>
        <input type="checkbox" checked={deliveredInFull} onChange={(e) => setDeliveredInFull(e.target.checked)} /> Đã
        giao đủ toàn bộ phiếu
      </label>
      <label>
        <input type="checkbox" checked={signedReceipt} onChange={(e) => setSignedReceipt(e.target.checked)} /> Người
        nhận đã ký nhận
      </label>
      <div className="issue-actions">
        <button type="submit" disabled={busy || !deliveredInFull || !signedReceipt}>
          Xác nhận bàn giao
        </button>
      </div>
    </form>
  )
}
