// Phân trang cho danh sách máy chủ trả { items, page, pageSize, total }.
export default function Pager({ data, label, onPage }) {
  const { page, pageSize, total, items } = data
  if (!total) return null
  const first = (page - 1) * pageSize + 1
  return <div className="request-toolbar">
    <p className="table-footnote">{items.length ? `Hiển thị ${first}–${first + items.length - 1} / ${total} ${label}` : `Trang này không còn ${label} nào.`}</p>
    <div className="request-actions">
      <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Trang trước</button>
      <button type="button" className="btn btn-secondary" disabled={page * pageSize >= total} onClick={() => onPage(page + 1)}>Trang sau</button>
    </div>
  </div>
}
