import PrintIssue from './PrintIssue.jsx'
import { useState } from 'react'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import { ISSUE_STATUS_LABELS, initialDeparture, leftAtIso } from './issueFormat.js'
import IssueError from './IssueError.jsx'

// Xác nhận bàn giao BM03 (frame "Thủ kho · 09"): giao đủ số duyệt, ký nhận, ghi thời điểm rời kho.
export default function HandoverForm({ issue, busy, error, errors, onBack, onSubmit }) {
  const [issued, setIssued] = useState(() => issue.lines.map(line => String(line.approvedQuantity)))
  const [delivered, setDelivered] = useState(false)
  const [signed, setSigned] = useState(false)
  const [left, setLeft] = useState(false)
  const [condition, setCondition] = useState('')
  const [leftAt, setLeftAt] = useState(initialDeparture)
  const full = issue.lines.map((line, i) => Number(issued[i]) === line.approvedQuantity)
  const mismatched = full.includes(false)
  const total = issue.lines.reduce((sum, line) => sum + line.approvedQuantity, 0)
  const ready = !busy && !mismatched && delivered && signed && left && condition.trim() && leftAt.input

  function handleSubmit(event) {
    event.preventDefault()
    if (!ready) return
    onSubmit({
      deliveredInFull: delivered && left,
      signedReceipt: signed,
      conditionNote: condition.trim(),
      notes: null,
      leftAt: leftAt.iso ?? leftAtIso(leftAt.input, issue.approvedAt),
      lines: issue.lines.map((line, i) => ({ sku: line.sku, issuedQuantity: Number(issued[i]) })),
    })
  }

  return <form className="document-page" onSubmit={handleSubmit}>
    <PageHeader title="Xác nhận bàn giao" note={'BM03 · ' + issue.code}>
      <button type="button" className="btn btn-secondary" onClick={onBack}><Icon name="back" size={18} />Quay lại</button>
      <PrintIssue issue={issue}/>
      <button type="submit" className="btn btn-primary" disabled={!ready}><Icon name="save" size={18} />{busy ? 'Đang xử lý…' : 'Xác nhận hoàn tất'}</button>
    </PageHeader>

    <section className="panel">
      <div className="panel-heading"><h2>Thông tin giao nhận</h2><span className="badge approved">{ISSUE_STATUS_LABELS[issue.status]}</span></div>
      <div className="form-grid">
        <label className="field">Đề nghị gốc<input readOnly value={issue.requestCode} /></label>
        <label className="field">Người nhận hàng<input readOnly value={issue.receiver} /></label>
        <label className="field">Thời điểm rời kho *
          <input type="datetime-local" step="1" required value={leftAt.input} onChange={e => setLeftAt({ input: e.target.value })} />
        </label>
        <label className="field doc-wide">Tình trạng hàng khi giao *
          <input required maxLength={200} placeholder="Ví dụ: Đủ hàng, đúng quy cách, không hư hỏng" value={condition} onChange={e => setCondition(e.target.value)} />
        </label>
      </div>
    </section>

    <section className="panel">
      <h2>Đối chiếu số lượng giao</h2>
      <div className="table-scroll"><table className="data-table doc-edit-table">
        <thead><tr><th>Mã SKU</th><th>Tên mặt hàng</th><th>Đã duyệt</th><th>Thực xuất</th><th>Tình trạng</th></tr></thead>
        <tbody>{issue.lines.map((line, i) => <tr key={line.sku}>
          <td data-label="Mã SKU" className="code">{line.sku}</td>
          <td data-label="Tên mặt hàng">{line.name}</td>
          <td data-label="Đã duyệt">{line.approvedQuantity}</td>
          <td data-label="Thực xuất"><input className="qty-input" type="number" min="1" required aria-label={'Thực xuất ' + line.sku}
            aria-invalid={!full[i] || !!errors[line.sku]} value={issued[i]}
            onChange={e => { setIssued(issued.map((value, index) => i === index ? e.target.value : value)); setDelivered(false) }} /></td>
          <td data-label="Tình trạng">{full[i] ? <span className="badge ok">Đủ</span> : <span className="badge rejected">Cần giao đủ {line.approvedQuantity}</span>}</td>
        </tr>)}</tbody>
      </table></div>
    </section>

    <section className="panel handover-checks">
      <h2>Điều kiện hoàn tất</h2>
      <label className="doc-check"><input type="checkbox" required checked={delivered} disabled={mismatched} onChange={e => setDelivered(e.target.checked)} />Đã bàn giao đủ toàn bộ số lượng đã duyệt.</label>
      <label className="doc-check"><input type="checkbox" required checked={signed} onChange={e => setSigned(e.target.checked)} />Người giao và người nhận đã ký xác nhận.</label>
      <label className="doc-check"><input type="checkbox" required checked={left} onChange={e => setLeft(e.target.checked)} />Hàng đã rời kho, đã ghi nhận thời điểm rời kho.</label>
      <p className="handover-effect">Sau khi xác nhận: giảm tồn thực tế và lượng giữ chỗ đúng {total} sản phẩm; hoàn tất đề nghị gốc.</p>
      <IssueError error={error} />
    </section>
  </form>
}
