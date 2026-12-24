import { useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import Icon from '../../Icon.jsx'
import { usePrintPreview } from '../../useActionFeedback.js'
import { formatTime, REQUEST_STATUS_LABELS } from '../requests/requestFormat.js'
import { RECEIPT_STATUS_LABELS } from '../receipts/receiptApi.js'
import { locationStatus } from '../stocktake/countSheet.js'
import { STOCKTAKE_STATUS_LABELS } from '../stocktake/stocktakeApi.js'
import { ACTION_LABELS } from '../admin/adminApi.js'
import { number, signed } from '../reports/reportFormat.js'
import './forms.css'

const actor = id => id == null ? '—' : '#' + id
const stamp = (id, at) => id == null ? '—' : actor(id) + ' · ' + formatTime(at)
const item = l => [l.sku, l.name, l.unit]
const columns = ['Mã SKU', 'Tên mặt hàng', 'ĐVT']
const review = doc => [['Xử lý',stamp(doc.reviewedById,doc.reviewedAt)],['Ý kiến', doc.rejectionReason]]

function Sheet({ name, title, label, code, fields, signatures, children, verify, disabled }) {
  const [open, setOpen] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const button = useRef(null)
  const print = usePrintPreview()
  async function show() {
    if (verify) {
      setWaiting(true)
      const verified = await verify()
      setWaiting(false)
      if (!verified || !button.current) return
    }
    flushSync(() => setOpen(true))
    try { print() } finally { setOpen(false) }
  }
  return <>
    <button ref={button} type="button" className="btn btn-secondary" disabled={waiting || disabled} onClick={show}>
      <Icon name="report" size={17}/>{waiting ? 'Đang đối chiếu…' : label || 'In ' + name}
    </button>
    {open && createPortal(<article className="wh-paper">
      <header><b>TRƯỜNG ĐẠI HỌC SƯ PHẠM TP. HỒ CHÍ MINH<br/>KHO QUÀ LƯU NIỆM HCMUE</b><b>Mẫu {name}<br/>{code}</b></header>
      <h1>{title}</h1>
      <dl>{fields.map(([key,value]) => <div key={key}><dt>{key}</dt><dd>{value ?? '—'}</dd></div>)}</dl>
      {children}
      <footer>{signatures.map(s => <div key={s}><b>{s}</b><br/><i>(Ký, ghi rõ họ tên)</i></div>)}</footer>
    </article>, document.body)}
  </>
}

function Grid({ headers, rows }) {
  return <table><thead><tr><th>STT</th>{headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((row,i) => <tr key={i}><td>{i+1}</td>{row.map((value,j) => <td key={j}>{value ?? '—'}</td>)}</tr>)}</tbody>
  </table>
}

export function PrintItem({ entry }) {
  const fields = [['name','Tên'],['categoryId','Mã nhóm'],['category','Nhóm'],['unit','Đơn vị tính'],
    ['specification','Quy cách'],['minimumStock','Ngưỡng tồn'],['isActive','Áp dụng']]
  const format = x => x === true ? 'Có' : x === false ? 'Không' : x
  return <Sheet name="BM01" code={entry.entityKey} title="Phiếu cập nhật danh mục quà lưu niệm"
    fields={[[entry.id ? 'Ngày cập nhật' : 'Thời điểm ghi nhận tại máy', formatTime(entry.occurredAt)],['Người cập nhật',entry.actorName],
      ['Thao tác', ACTION_LABELS[entry.action]], ['Lý do',entry.reason]]} signatures={['Người cập nhật','Quản lý danh mục']}>
    <Grid headers={['Nội dung','Trước','Sau']} rows={fields.filter(([k]) => k !== 'category' || entry.before?.category || entry.after?.category)
      .map(([k,label]) => [label,format(entry.before?.[k]),format(entry.after?.[k])])}/>
  </Sheet>
}

export function PrintRequest({ doc }) {
  return <Sheet name="BM02" title="Phiếu đề nghị cấp quà" code={doc.code} signatures={['Người yêu cầu','Người lập','Quản lý kho']}
    fields={[[ 'Ngày lập',formatTime(doc.createdAt)],['Bộ phận',doc.department],['Người yêu cầu',actor(doc.requesterId)],
      ['Người lập',actor(doc.createdById)],['Người nhận',doc.receiver],['Mục đích',doc.purpose],['Ngày cần',formatTime(doc.neededOn)],
      ['Kết quả',REQUEST_STATUS_LABELS[doc.status]],...review(doc)]}>
    <Grid headers={[...columns,'Số lượng','Khả dụng lúc lập']} rows={doc.lines.map(l => [...item(l),l.quantity,l.availableAtCreation])}/>
  </Sheet>
}

export function PrintReceipt({ doc }) {
  return <>
    <Sheet name="BM04" title="Phiếu nhập kho" code={doc.code} signatures={['Người giao','Thủ kho','Quản lý kho']}
      fields={[[ 'Ngày lập',formatTime(doc.createdAt)],['Thủ kho',actor(doc.createdById)],['Nhà cung cấp',doc.supplierName],
        ['Người giao',doc.deliveredBy],['Chứng từ',doc.deliveryNote],['Ngày giao',formatTime(doc.deliveredOn)],
        ['Kết quả',RECEIPT_STATUS_LABELS[doc.status]],...review(doc)]}>
      <Grid headers={[...columns,'Theo CT','Thực nhận','Đạt','Lỗi']} rows={doc.lines.map(l =>
        [...item(l),l.documentQuantity,l.receivedQuantity,l.acceptedQuantity,l.damagedQuantity])}/>
      <p>Lý do chênh lệch · {doc.discrepancyReason || '—'}</p>
      <p>Khu cách ly · {doc.isolationArea || '—'}</p><p>Ghi chú · {doc.notes || '—'}</p>
    </Sheet>
    {doc.reconciliations?.length > 0 && <Sheet name="BM04" label="In đối soát" code={doc.code} title="Biên bản đối soát nhà cung cấp"
      fields={[[ 'Nhà cung cấp',doc.supplierName],['Chứng từ giao',doc.deliveryNote],['Lý do',doc.discrepancyReason]]}
      signatures={['Đại diện nhà cung cấp','Thủ kho']}>
      <Grid headers={['Liên hệ','Thời điểm','Kết quả','Xử lý','Người ghi']} rows={doc.reconciliations.map(l =>
        [l.contactName,formatTime(l.occurredAt),l.outcome,l.actionTaken,actor(l.recordedById)])}/>
    </Sheet>}
  </>
}

export function PrintStocktake({ doc }) {
  return <Sheet name="BM05" title="Biên bản kiểm kê và đề nghị điều chỉnh tồn" code={doc.code}
    signatures={['Người đếm','Thủ kho','Quản lý kho']}
    fields={[[ 'Khu vực',doc.area],['Mốc kiểm kê',formatTime(doc.countedAt)],['Vòng đếm',doc.roundNumber],
      ['Người lập',actor(doc.createdById)],['Thành phần',doc.participants],
      ['Kết quả',doc.status === 'COUNTING' ? 'BẢN NHÁP' : STOCKTAKE_STATUS_LABELS[doc.status]],
      ...review(doc),['Áp dụng',stamp(doc.appliedById,doc.appliedAt)]]}>
    <Grid headers={[...columns,'Tồn sổ','Đếm','Chênh','Đề xuất','Sau cập nhật','Lý do']} rows={doc.lines.map(l =>
      [...item(l),l.bookQuantity,l.countedQuantity,l.difference == null ? null : signed(l.difference),l.proposedQuantity,
        doc.status === 'APPROVED' ? l.proposedQuantity : doc.status === 'CLOSED' ? l.bookQuantity : null,
        [l.reason, locationStatus(l)].filter(Boolean).join(' · ') || null])}/>
    <p>Đề xuất xử lý · {doc.proposedAction || '—'}</p>
  </Sheet>
}

export function PrintReport({ report, issued, author, remarks, verify, disabled }) {
  const [created] = useState(() => new Date().toISOString())
  const { filters, lines, totals } = report
  const amounts = l => [number(l.opening),number(l.received),number(l.issued),signed(l.adjustment),number(l.closing)]
  return <Sheet name="BM06" title="Báo cáo nhập – xuất – tồn" code={issued?.number || 'BẢN NHÁP'} verify={verify} disabled={disabled}
    signatures={['Người lập','Quản lý kho']} fields={[[ 'Kho', filters.warehouse],['Phạm vi',filters.sku || 'Tất cả mặt hàng'],
      ['Từ ngày',formatTime(filters.from)],['Đến ngày',formatTime(filters.to)],['Người lập',author],
      ['Ngày lập',formatTime(issued?.date || created)]]}>
    <Grid headers={[...columns,'Đầu kỳ','Nhập','Xuất','Điều chỉnh','Cuối kỳ']}
      rows={[...lines.map(l => [...item(l), ...amounts(l)]), ['Tổng', '', '', ...amounts(totals)]]}/>
    <p>Nhận xét · {remarks || '—'}</p>
  </Sheet>
}
