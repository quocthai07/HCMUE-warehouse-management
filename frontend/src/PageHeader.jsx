// Tiêu đề trang theo bản thiết kế: tên trang, dòng mô tả và các nút thao tác ở bên phải.
export default function PageHeader({ title, note, children }) {
  return <header className="page-header">
    <div><h1>{title}</h1>{note && <p>{note}</p>}</div>
    {children && <div className="page-actions">{children}</div>}
  </header>
}
