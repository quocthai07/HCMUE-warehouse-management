import { usePrintPreview } from '../../useActionFeedback.js'
import { createPortal } from 'react-dom'
import { formatTime, ISSUE_STATUS_LABELS } from './issueFormat.js'

export default function PrintIssue({ issue, demo = false }) {
  const printPreview = usePrintPreview()
  const completed = issue.status === 'COMPLETED'
  return <>
    <button className="btn btn-secondary" type="button" onClick={printPreview}>In phiếu</button>
    {createPortal(<article className="print-issue">
      <header><b>KHO HÀNG QUÀ LƯU NIỆM HCMUE</b><span>Mẫu số BM03</span></header>
      <h1>PHIẾU XUẤT KHO VÀ BÀN GIAO</h1>
      <p className="print-status">{demo && 'BẢN MINH HỌA · '}{ISSUE_STATUS_LABELS[issue.status] || issue.status}</p>
      <p>Số phiếu xuất <b>{issue.code}</b></p>
      <p>Ngày lập {formatTime(issue.createdAt)}</p>
      <p>Căn cứ phiếu đề xuất số <b>{issue.requestCode}</b> · Duyệt ngày {formatTime(issue.requestReviewedAt)}</p>
      <p>Bộ phận nhận · {issue.department}</p>
      <p>Người nhận hàng · {issue.receiver}</p>
      <p>Mục đích xuất kho · {issue.purpose}</p>
      <h2>Danh sách quà bàn giao</h2>
      <table>
        <thead><tr><th>STT</th><th>Mã quà (SKU)</th><th>Tên quà lưu niệm</th><th>ĐVT</th><th>Đã duyệt</th><th>Thực xuất</th></tr></thead>
        <tbody>{issue.lines.map((line, i) => <tr key={line.sku}>
          <td>{i + 1}</td><td>{line.sku}</td><td>{line.name}</td><td>{line.unit}</td>
          <td>{line.approvedQuantity}</td><td>{completed ? line.issuedQuantity : ''}</td>
        </tr>)}</tbody>
      </table>
      <section>
        <h2>Xác nhận bàn giao</h2>
        <p>Tình trạng hàng khi giao · {issue.conditionNote || '...............................................................'}</p>
        <p>Thời điểm hàng rời kho · {issue.leftAt ? formatTime(issue.leftAt) : '....... giờ ....... phút, ngày ....... / ....... / ..............'}</p>
        <p>Người giao · {issue.handedOverById ? '#' + issue.handedOverById : '....................'} · {issue.signedReceipt ? 'Đã ký nhận' : 'Chưa ký nhận'}</p>
        <p>Ghi chú · {issue.notes || '.....................................................................................................'}</p>
        <footer>
          <div><b>Thủ kho / Người giao</b><br/><i>(Ký, ghi rõ họ tên)</i></div>
          <div><b>Người nhận hàng</b><br/><i>(Ký, ghi rõ họ tên)</i></div>
        </footer>
      </section>
    </article>, document.body)}
  </>
}
