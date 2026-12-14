import { useState } from 'react'
import { toVietnamIso, vietnamNowInput } from './issueFormat.js'

export default function HandoverForm({ issue, busy, errors, onSubmit }) {
  const [issued, setIssued] = useState(() => issue.lines.map(line => line.approvedQuantity))
  const [delivered, setDelivered] = useState(false)
  const [signed, setSigned] = useState(false)
  const [condition, setCondition] = useState('')
  const [notes, setNotes] = useState('')
  const [leftAt, setLeftAt] = useState(vietnamNowInput)
  const mismatched = issue.lines.some((line, i) => Number(issued[i]) !== line.approvedQuantity)

  function handleSubmit(event) {
    event.preventDefault()
    if (busy || mismatched || !delivered || !signed || !condition.trim()) return
    onSubmit({
      deliveredInFull: delivered,
      signedReceipt: signed,
      conditionNote: condition.trim(),
      notes: notes.trim() || null,
      leftAt: toVietnamIso(leftAt),
      lines: issue.lines.map((line, i) => ({ sku: line.sku, issuedQuantity: Number(issued[i]) })),
    })
  }

  return <form className="issue-panel" onSubmit={handleSubmit}>
    <h3>Xác nhận bàn giao</h3>
    <div className="table-scroll"><table className="data-table doc-edit-table">
      <thead><tr><th>Mặt hàng</th><th>Số duyệt</th><th>Thực xuất</th></tr></thead>
      <tbody>{issue.lines.map((line, i) => <tr key={line.sku}>
        <td data-label="Mặt hàng"><b>{line.name}</b><small className="doc-cell-sub">{line.sku}</small></td>
        <td data-label="Số duyệt">{line.approvedQuantity} {line.unit}</td>
        <td data-label="Thực xuất">
          <input type="number" min="1" required aria-label={'Thực xuất ' + line.sku}
            aria-invalid={!!errors[line.sku] || Number(issued[i]) !== line.approvedQuantity} value={issued[i]}
            onChange={e => { setIssued(issued.map((value, index) => i === index ? e.target.value : value)); setDelivered(false) }}/>
          {Number(issued[i]) !== line.approvedQuantity && <small className="doc-line-error">Cần giao đủ {line.approvedQuantity} {line.unit}.</small>}
        </td>
      </tr>)}</tbody>
    </table></div>
    <div className="form-grid">
      <label className="field">Tình trạng hàng *
        <input required maxLength={200} placeholder="Ví dụ: Hàng nguyên vẹn" value={condition} onChange={e => setCondition(e.target.value)}/>
      </label>
      <label className="field">Giờ rời kho (giờ Việt Nam) *
        <input type="datetime-local" step="1" required value={leftAt} onChange={e => setLeftAt(e.target.value)}/>
      </label>
      <label className="field doc-wide">Ghi chú
        <textarea rows="2" maxLength={500} value={notes} onChange={e => setNotes(e.target.value)}/>
      </label>
    </div>
    <label className="doc-check"><input type="checkbox" required checked={delivered} onChange={e => setDelivered(e.target.checked)}/>Đã giao đủ toàn bộ phiếu và hàng đã rời kho.</label>
    <label className="doc-check"><input type="checkbox" required checked={signed} onChange={e => setSigned(e.target.checked)}/>Người nhận đã ký nhận.</label>
    <div className="issue-actions">
      <button className="btn btn-primary" type="submit" disabled={busy || mismatched || !delivered || !signed || !condition.trim()}>
        {busy ? 'Đang xử lý…' : 'Xác nhận bàn giao'}
      </button>
    </div>
  </form>
}
