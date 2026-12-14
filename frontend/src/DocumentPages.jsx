import { useEffect, useMemo, useRef, useState } from 'react';
import { DOC_LABELS, STATUS_LABELS, today, available, visibleDocuments } from './warehouse.js';
import CreateStockIssueForm from './features/issues/CreateStockIssueForm.jsx';
import PrintIssue from './features/issues/PrintIssue.jsx';
import HandoverForm from './features/issues/HandoverForm.jsx';
import { formatTime } from './features/issues/issueFormat.js';
import './documents.css';

const CONFIG = {
  requests: { type: 'request', create: 'Lập đề xuất xuất kho' },
  receipts: { type: 'receipt', create: 'Lập phiếu nhập kho' },
  issues: { type: 'issue', create: 'Lập phiếu xuất kho' },
  stocktake: { type: 'count', create: 'Tạo đợt kiểm kê' },
  approvals: {},
};
const n = value => Number(value || 0).toLocaleString('vi-VN');
const label = (map, key) => map?.[key] || key;
const docTotal = doc => (doc.lines || []).reduce((sum, line) => sum + Number(doc.type === 'receipt' ? line.accepted : doc.type === 'count' ? line.counted : line.qty || 0), 0);
const dateLabel = value => value ? new Date(`${String(value).slice(0, 10)}T12:00:00`).toLocaleDateString('vi-VN') : '—';
const activeItem = item => item.active !== false;
const newLine = (type, item) => ({ sku: item?.sku || '', qty: 1, expected: 0, received: 0, accepted: 0, damaged: 0, book: item?.onHand || 0, counted: item?.onHand || 0 });
function Field({ title, children, hint, wide = false }) {
  return <label className={`field${wide ? ' doc-wide' : ''}`}><span>{title}</span>{children}{hint && <small className="muted">{hint}</small>}</label>;
}
function Status({ status }) {
  return <span className={`badge ${status}`}>{label(STATUS_LABELS, status)}</span>;
}
function ErrorBanner({ message }) {
  return message ? <div className="error-banner" role="alert">{message}</div> : null;
}

export default function DocumentPages({ page, state, actor, dispatch, initialMode, sessionKey }) {
  const config = CONFIG[page] || CONFIG.requests;
  const canCreate = actor.role === 'keeper' || (actor.role === 'requester' && page === 'requests');
  const creating = initialMode === 'new' && canCreate;
  const selectedId = initialMode?.startsWith('detail-') ? initialMode.slice(7) : null;
  const open = id => { window.location.hash = page + '/detail-' + id; };
  const close = () => { window.location.hash = page; };
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(page === 'approvals' ? 'pending' : ['pending', 'completed'].includes(initialMode) ? initialMode : 'all');
  const documents = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi');
    return visibleDocuments(state, actor).filter(doc =>
      (page === 'approvals' || doc.type === config.type) &&
      (status === 'all' || doc.status === status) &&
      (!query || [doc.id, doc.title, doc.department, doc.recipient, doc.supplier, doc.reference, label(DOC_LABELS, doc.type)].some(value => String(value || '').toLocaleLowerCase('vi').includes(query)))
    ).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)));
  }, [state, actor, config.type, page, search, status]);
  const selected = visibleDocuments(state, actor).find(doc => doc.id === selectedId && (page === 'approvals' || doc.type === config.type));
  const pendingCount = visibleDocuments(state, actor).filter(doc => doc.status === 'pending' && (page === 'approvals' || doc.type === config.type)).length;
  if (page === 'approvals' && actor.role !== 'manager') return <div className="empty-state">Chức năng phê duyệt dành cho Quản lý kho.</div>;
  if (creating && canCreate && page === 'issues') return <LocalIssueForm state={state} dispatch={dispatch} onClose={close} onCreated={doc => open(doc.id)} />;
  if (creating && canCreate) return <DocumentForm key={`${page}-${sessionKey || ''}`} type={config.type} state={state} actor={actor} dispatch={dispatch} onClose={close} />;
  if (selected) return <DocumentDetail key={selected.id} doc={selected} state={state} actor={actor} dispatch={dispatch} onClose={close} />;
  return <div className="document-page">
    {(canCreate || page === 'issues') && <div className="page-actions doc-top-actions">
      {page === 'issues' && <a className="btn btn-secondary" href="#server">Phiếu xuất trên máy chủ</a>}
      {canCreate && config.type && <button className="btn btn-primary" onClick={() => { window.location.hash = page + '/new'; }}>+ {config.create}</button>}</div>}
    <section className="panel doc-list-panel" aria-label="Danh sách chứng từ">
      <div className="doc-list-heading"><div><h2>{page === 'approvals' ? 'Hồ sơ xét duyệt' : 'Danh sách chứng từ'}</h2><p className="muted">{documents.length} chứng từ hiển thị <span aria-hidden="true">·</span> {pendingCount} đang chờ duyệt</p></div></div>
      <div className="doc-filters">
        <Field title="Tìm kiếm"><input type="search" placeholder="Mã phiếu, đơn vị, người nhận..." value={search} onChange={event => setSearch(event.target.value)} /></Field>
        <Field title="Trạng thái"><select value={status} onChange={event => setStatus(event.target.value)}><option value="all">Tất cả trạng thái</option>{['pending', 'approved', 'rejected', 'completed', 'recorded'].map(value => <option key={value} value={value}>{label(STATUS_LABELS, value)}</option>)}</select></Field>
      </div>
      <div className="table-scroll"><table className="data-table"><thead><tr><th>Mã chứng từ</th><th>{page === 'approvals' ? 'Loại chứng từ' : 'Nội dung / Đơn vị'}</th><th>Ngày lập</th><th>Trạng thái</th><th className="doc-number">Số lượng</th><th><span className="doc-sr-only">Thao tác</span></th></tr></thead><tbody>
        {documents.map(doc => <tr key={doc.id}><td><button className="doc-link" onClick={() => open(doc.id)}>{doc.id}</button></td><td><strong>{page === 'approvals' ? label(DOC_LABELS, doc.type) : doc.title || doc.department || doc.supplier || doc.area || label(DOC_LABELS, doc.type)}</strong><small className="doc-cell-sub">{doc.recipient || doc.reference || doc.area || 'Kho Trung tâm CS1'}</small></td><td data-label="Ngày lập">{dateLabel(doc.date)}</td><td><Status status={doc.status} /></td><td data-label="Số lượng" className="doc-number">{n(docTotal(doc))}<small className="doc-cell-sub">{doc.lines?.length || 0} mặt hàng</small></td><td><button className="btn btn-secondary doc-small-btn" onClick={() => open(doc.id)} aria-label={`Xem chứng từ ${doc.id}`}>Chi tiết</button></td></tr>)}
      </tbody></table></div>
      {documents.length === 0 && <div className="empty-state"><strong>Không có chứng từ phù hợp</strong><p>Thử thay đổi từ khóa hoặc trạng thái lọc.{canCreate ? ' Bạn cũng có thể lập chứng từ mới.' : ''}</p></div>}
    </section>
  </div>;
}

function LocalIssueForm({ state, dispatch, onClose, onCreated }) {
  const [id, setId] = useState('');
  const choices = state.documents.filter(doc => doc.type === 'request' && doc.status === 'approved'
    && !state.documents.some(other => other.type === 'issue' && other.requestId === doc.id));
  const request = choices.find(doc => doc.id === id);
  function submit(requestId, body) {
    const next = dispatch({
      kind: 'createDocument',
      doc: {
        type: 'issue', title: request.title || request.purpose, requestId,
        preparedInFull: body.preparedInFull,
        lines: body.lines.map(line => ({ sku: line.sku, qty: line.preparedQuantity })),
      },
    });
    return next.documents.find(doc => doc.type === 'issue' && doc.requestId === requestId);
  }
  return <div className="document-page">
    <div className="page-actions doc-top-actions">
      <button className="doc-link" onClick={onClose}>Trở về danh sách</button>
      <a className="btn btn-secondary" href="#server/new">Lập trên máy chủ</a>
    </div>
    <div className="panel">
      {choices.length ? <Field title="Đề xuất đã duyệt (BM02)">
        <select value={id} onChange={event => setId(event.target.value)}>
          <option value="">Chọn đề xuất đã duyệt</option>
          {choices.map(doc => <option key={doc.id} value={doc.id}>{doc.id} · {doc.department} · {doc.recipient}</option>)}
        </select>
      </Field> : <p className="muted">Chưa có đề xuất đã duyệt đủ điều kiện lập phiếu xuất.</p>}
    </div>
    {request && <CreateStockIssueForm key={id} submit={submit} onCreated={onCreated} onCancel={onClose} request={{
      id, code: id, department: request.department, receiver: request.recipient, purpose: request.purpose,
      lines: request.lines.map(line => ({ ...state.items.find(item => item.sku === line.sku), quantity: line.qty })),
    }}/>}
  </div>;
}

function DocumentForm({ type, state, actor, dispatch, onClose }) {
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(() => ({ type, date: today(), title: '', requesterId: actor.role === 'requester' ? actor.id : '', department: actor.role === 'requester' ? actor.department : '', recipient: actor.role === 'requester' ? actor.name : '', neededOn: today(), purpose: '', supplier: '', reference: '', area: 'Kho Trung tâm CS1', reason: '', note: '', requestId: '', lines: [newLine(type)] }));
  const [submitting, setSubmitting] = useState(false);
  const inventory = state.items.filter(activeItem);
  const requesters = state.users.filter(user => user.active !== false && user.role === 'requester');
  const change = (key, value) => { setDraft(previous => ({ ...previous, [key]: value })); setError(''); };
  const updateLine = (index, key, value) => {
    setDraft(previous => ({ ...previous, lines: previous.lines.map((line, row) => {
      if (row !== index) return line;
      if (key === 'sku') {
        const item = inventory.find(candidate => candidate.sku === value);
        return { ...line, sku: value, book: item?.onHand || 0, counted: item?.onHand || 0 };
      }
      return { ...line, [key]: value };
    }) }));
    setError('');
  };
  const selectRequester = id => {
    const user = requesters.find(candidate => candidate.id === id);
    setDraft(previous => ({ ...previous, requesterId: id, department: user?.department || '', recipient: user?.name || '' })); setError('');
  };
  const delta = draft.lines.reduce((sum, line) => sum + Number(line.counted || 0) - Number(line.book || 0), 0);
  const changedCount = draft.lines.filter(line => Number(line.counted || 0) !== Number(line.book || 0)).length;
  const quantity = draft.lines.reduce((sum, line) => sum + Number(type === 'receipt' ? line.accepted || 0 : type === 'count' ? line.counted || 0 : line.qty || 0), 0);
  const submit = event => {
    event.preventDefault();
    if (submitting) return;
    setError(''); setSubmitting(true);
    try {
      const doc = { ...draft, lines: draft.lines.map(line => ({ ...line, qty: Number(line.qty || 0), expected: Number(line.expected || 0), received: Number(line.received || 0), accepted: Number(line.accepted || 0), damaged: Number(line.damaged || 0), counted: Number(line.counted || 0), book: Number(line.book || 0) })) };
      if (doc.lines.length === 0) throw new Error('Vui lòng thêm ít nhất một mặt hàng.');
      if (doc.lines.some(line => !line.sku)) throw new Error('Vui lòng chọn mặt hàng cho tất cả các dòng.');
      dispatch({ kind: 'createDocument', doc });
      onClose();
    } catch (failure) { setError(failure.message || 'Chưa thể lưu chứng từ. Vui lòng kiểm tra lại thông tin.'); }
    finally { setSubmitting(false); }
  };
  const title = type === 'request' ? 'Thông tin đề xuất cấp phát' : type === 'receipt' ? 'Thông tin phiếu nhập' : 'Thông tin đợt kiểm kê';
  return <form className="document-page" onSubmit={submit}>
    <div className="page-actions doc-top-actions"><button type="button" className="doc-link" onClick={onClose}>Trở về danh sách</button><span className="muted">{label(DOC_LABELS, type)} mới</span></div>
    <section className="panel doc-form-panel"><h2>{title}</h2><div className="form-grid">
      <Field title="Mã chứng từ"><input value="Tự động cấp khi lưu" readOnly /></Field>
      <Field title="Ngày lập *"><input type="date" required value={draft.date} onChange={event => change('date', event.target.value)} /></Field>
      <Field title="Người lập"><input value={actor.name} readOnly /></Field>
      {type === 'request' && <>
        {actor.role === 'keeper' ? <Field title="Người yêu cầu thực tế *" hint="Hệ thống lưu đồng thời người yêu cầu và thủ kho lập hộ."><select required value={draft.requesterId} onChange={event => selectRequester(event.target.value)}><option value="">Chọn người yêu cầu</option>{requesters.map(user => <option key={user.id} value={user.id}>{user.name} · {user.department}</option>)}</select></Field> : <Field title="Người yêu cầu"><input value={actor.name} readOnly /></Field>}
        <Field title="Đơn vị / Phòng ban *"><input required value={draft.department} onChange={event => change('department', event.target.value)} placeholder="Ví dụ: Khoa Công nghệ Thông tin" /></Field>
        <Field title="Người nhận hàng *"><input required value={draft.recipient} onChange={event => change('recipient', event.target.value)} placeholder="Họ tên người trực tiếp nhận hàng" /></Field>
        <Field title="Ngày cần hàng *"><input type="date" required min={draft.date} value={draft.neededOn} onChange={event => change('neededOn', event.target.value)} /></Field>
        <Field title="Mục đích cấp phát *" wide><textarea required rows="2" value={draft.purpose} onChange={event => change('purpose', event.target.value)} placeholder="Tên hoạt động, sự kiện và nhu cầu sử dụng" /></Field>
      </>}
      {type === 'receipt' && <>
        <Field title="Nhà cung cấp *"><input required value={draft.supplier} onChange={event => change('supplier', event.target.value)} placeholder="Tên đơn vị giao hàng" /></Field>
        <Field title="Số chứng từ giao nhận *"><input required value={draft.reference} onChange={event => change('reference', event.target.value)} placeholder="Ví dụ: BBGN-2026-024" /></Field>
        <Field title="Diễn giải"><input value={draft.title} onChange={event => change('title', event.target.value)} placeholder="Bổ sung quà lưu niệm tháng 12" /></Field>
      </>}
      {type === 'count' && <>
        <Field title="Kho / Phạm vi kiểm kê *"><input required value={draft.area} onChange={event => change('area', event.target.value)} placeholder="Kho Trung tâm CS1 — Kệ A" /></Field>
        <Field title="Diễn giải"><input value={draft.title} onChange={event => change('title', event.target.value)} placeholder="Kiểm kê định kỳ tháng 12" /></Field>
      </>}
    </div></section>
    <section className="panel doc-form-panel"><div className="doc-section-heading"><div><h2>{type === 'count' ? 'Đối chiếu số lượng thực đếm' : 'Chi tiết hàng hóa'}</h2><p className="muted">{type === 'receipt' ? 'Số thực nhận phải bằng số đạt chuẩn cộng số lỗi. Chỉ hàng đạt được cộng tồn sau khi duyệt.' : type === 'count' ? 'Chênh lệch = Thực đếm − Tồn ghi nhận. Tồn chỉ được điều chỉnh khi quản lý phê duyệt.' : 'Đề xuất chỉ được gửi khi đủ tồn khả dụng cho toàn bộ các dòng hàng.'}</p></div></div>
      <div className="table-scroll"><table className="data-table doc-edit-table"><thead><tr><th>Mặt hàng *</th><th>ĐVT</th>{type === 'receipt' ? <><th>Theo chứng từ</th><th>Thực nhận *</th><th>Đạt chuẩn</th><th>Lỗi / Hỏng</th></> : type === 'count' ? <><th>Tồn ghi nhận</th><th>Thực đếm *</th><th>Chênh lệch</th></> : <><th>Khả dụng</th><th>Số lượng *</th></>}<th><span className="doc-sr-only">Xóa dòng</span></th></tr></thead><tbody>
        {draft.lines.map((line, index) => {
          const item = state.items.find(candidate => candidate.sku === line.sku);
          const difference = Number(line.counted || 0) - Number(line.book || 0);
          const balance = Number(line.received || 0) - Number(line.accepted || 0) - Number(line.damaged || 0);
          return <tr key={index}><td data-label="Mặt hàng"><select aria-label={`Mặt hàng dòng ${index + 1}`} required value={line.sku} onChange={event => updateLine(index, 'sku', event.target.value)}><option value="">Chọn mã / tên mặt hàng</option>{inventory.map(candidate => <option key={candidate.sku} value={candidate.sku} disabled={draft.lines.some((other, row) => row !== index && other.sku === candidate.sku)}>{candidate.sku} · {candidate.name}</option>)}</select>{type === 'receipt' && balance !== 0 && <small className="doc-line-error">Chưa cân bằng: lệch {n(balance)} sản phẩm.</small>}</td><td data-label="Đơn vị tính">{item?.unit || '—'}</td>
          {type === 'receipt' ? ['expected', 'received', 'accepted', 'damaged'].map((field, column) => <td key={field} data-label={['Theo chứng từ', 'Thực nhận', 'Đạt chuẩn', 'Lỗi / Hỏng'][column]}><input type="number" min={field === 'received' ? '1' : '0'} step="1" required aria-label={`${['Theo chứng từ', 'Thực nhận', 'Đạt chuẩn', 'Lỗi hỏng'][column]} dòng ${index + 1}`} value={line[field]} onChange={event => updateLine(index, field, event.target.value)} /></td>) : type === 'count' ? <><td data-label="Tồn ghi nhận">{n(line.book)}</td><td data-label="Thực đếm"><input type="number" min="0" step="1" required aria-label={`Thực đếm dòng ${index + 1}`} value={line.counted} onChange={event => updateLine(index, 'counted', event.target.value)} /></td><td data-label="Chênh lệch"><span className={difference === 0 ? 'muted' : 'doc-difference'}>{difference > 0 ? '+' : ''}{n(difference)}</span></td></> : <><td data-label="Khả dụng">{n(item ? available(item) : 0)}</td><td data-label="Số lượng"><input type="number" min="1" step="1" required aria-label={`Số lượng dòng ${index + 1}`} value={line.qty} onChange={event => updateLine(index, 'qty', event.target.value)} />{type === 'request' && item && Number(line.qty) > available(item) && <small className="doc-line-error">Vượt tồn khả dụng.</small>}</td></>}
          <td><button type="button" className="doc-remove" aria-label={`Xóa dòng hàng ${index + 1}`} onClick={() => setDraft(previous => ({ ...previous, lines: previous.lines.filter((_, row) => row !== index) }))}>Xóa</button></td></tr>;
        })}
      </tbody></table></div>
      <div className="doc-line-footer"><button type="button" className="btn btn-secondary" onClick={() => setDraft(previous => ({ ...previous, lines: [...previous.lines, newLine(type)] }))}>+ Thêm dòng hàng</button><span className="muted">{draft.lines.length} dòng hàng {type === 'count' ? `· ${changedCount} mặt hàng chênh lệch` : `· ${n(quantity)} ${type === 'receipt' ? 'sản phẩm đạt chuẩn' : 'sản phẩm'}`}</span></div>
    </section>
    <section className="panel doc-form-panel"><div className="form-grid">
      {type === 'count' && <Field title={`Lý do chênh lệch${changedCount ? ' *' : ''}`} wide hint="Nêu nguyên nhân và hướng xử lý để quản lý có cơ sở xét duyệt."><textarea rows="3" required={changedCount > 0} value={draft.reason} onChange={event => change('reason', event.target.value)} placeholder="Ví dụ: Phát hiện 2 sản phẩm hỏng khi đối chiếu kiểm kê..." /></Field>}
      <Field title={type === 'receipt' && draft.lines.some(line => Number(line.damaged) > 0) ? 'Tình trạng / Lý do hàng lỗi *' : 'Ghi chú'} wide><textarea rows="2" required={type === 'receipt' && draft.lines.some(line => Number(line.damaged) > 0)} value={draft.note} onChange={event => change('note', event.target.value)} placeholder={type === 'receipt' ? 'Ghi nhận hàng giao thiếu, tình trạng hàng lỗi và biện pháp cách ly...' : 'Thông tin bổ sung cho chứng từ'} /></Field>
    </div><ErrorBanner message={error} /></section>
    <section className="panel doc-submit-panel"><div><span className="doc-eyebrow">{type === 'count' ? 'KẾT QUẢ ĐỐI CHIẾU' : 'TỔNG SỐ LƯỢNG'}</span><strong className="doc-summary-number">{type === 'count' ? `${changedCount} mặt hàng chênh lệch` : `${n(quantity)} ${type === 'receipt' ? 'đạt chuẩn' : 'sản phẩm'}`}</strong><small className="muted">{type === 'count' ? `Chênh lệch tổng: ${delta > 0 ? '+' : ''}${n(delta)}. ${changedCount ? 'Cần quản lý phê duyệt.' : 'Kết quả khớp sẽ được lưu, không điều chỉnh tồn.'}` : 'Gửi chứng từ chưa làm thay đổi tồn thực tế.'}</small></div><div className="doc-button-row"><button type="button" className="btn btn-secondary" onClick={onClose}>Hủy</button><button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Đang lưu...' : type === 'count' && !changedCount ? 'Lưu kết quả kiểm kê' : 'Gửi phê duyệt'}</button></div></section>
  </form>;
}

function DocumentDetail({ doc, state, actor, dispatch, onClose }) {
  const detailRef = useRef(null);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      detailRef.current?.focus({ preventScroll: true });
      detailRef.current?.scrollIntoView({ block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const issueData = doc.type === 'issue' && {
    code: doc.id, createdAt: doc.date, requestCode: doc.requestId,
    requestReviewedAt: state.documents.find(request => request.id === doc.requestId)?.reviewedAt,
    department: doc.department, receiver: doc.recipient, purpose: doc.purpose,
    status: doc.status === 'approved' ? 'READY' : doc.status === 'rejected' ? 'Từ chối' : doc.status.toUpperCase(),
    conditionNote: doc.conditionNote, notes: doc.handoverNote, leftAt: doc.leftAt,
    lines: doc.lines.map(line => ({
      ...state.items.find(item => item.sku === line.sku), approvedQuantity: line.qty, issuedQuantity: line.qty,
    })),
  };
  const author = state.users.find(user => user.id === doc.createdBy);
  const requester = state.users.find(user => user.id === doc.requesterId);
  const reviewer = state.users.find(user => user.id === doc.reviewedBy);
  const runAction = action => {
    if (working) return;
    setError(''); setWorking(true);
    try { dispatch(action); }
    catch (failure) { setError(failure.message || 'Không thể xử lý chứng từ. Vui lòng kiểm tra lại.'); }
    finally { setWorking(false); }
  };
  const impact = doc.type === 'request' ? 'Duyệt đề xuất sẽ giữ chỗ đủ số lượng. Tồn thực tế chưa giảm.' : doc.type === 'issue' ? 'Duyệt phiếu xuất chưa ghi giảm tồn. Thủ kho cần xác nhận bàn giao sau khi có ký nhận và hàng rời kho.' : doc.type === 'receipt' ? 'Duyệt phiếu nhập chỉ cộng tồn số hàng đạt chuẩn. Hàng lỗi được lưu riêng để đối soát.' : 'Duyệt điều chỉnh sẽ cập nhật tồn theo số thực đếm, đồng thời lưu dấu vết người lập và người duyệt.';
  const details = [['Loại chứng từ', label(DOC_LABELS, doc.type)], ['Ngày lập', dateLabel(doc.date)], ['Người lập', author?.name || doc.createdBy || '—'], ['Người yêu cầu', requester?.name], ['Đơn vị nhận', doc.department], ['Người nhận', doc.recipient], ['Ngày cần hàng', doc.neededOn ? dateLabel(doc.neededOn) : ''], ['Mục đích', doc.purpose], ['Nhà cung cấp', doc.supplier], ['Chứng từ giao nhận', doc.reference], ['Phạm vi kiểm kê', doc.area], ['Đề xuất liên kết', doc.requestId], ['Người bàn giao', state.users.find(user => user.id === doc.handoverBy)?.name], ['Tình trạng hàng', doc.conditionNote], ['Rời kho', doc.leftAt ? formatTime(doc.leftAt) : ''], ['Ngày bàn giao', doc.handoverAt ? dateLabel(doc.handoverAt) : ''], ['Người xét duyệt', reviewer?.name || doc.reviewedBy], ['Ngày xét duyệt', doc.reviewedAt ? formatTime(doc.reviewedAt) : '']].filter(([, value]) => value);
  return <section ref={detailRef} tabIndex={-1} className="panel doc-detail" aria-label={`Chi tiết chứng từ ${doc.id}`}>
    <div className="doc-detail-heading"><div><span className="doc-eyebrow">CHI TIẾT CHỨNG TỪ</span><h2>{doc.id}</h2></div><div className="doc-button-row"><Status status={doc.status} />{issueData && <PrintIssue issue={issueData} demo/>}<button className="btn btn-secondary doc-small-btn" onClick={onClose}>Đóng chi tiết</button></div></div>
    <dl className="doc-meta-grid">{details.map(([title, value]) => <div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>
    <div className="table-scroll"><table className="data-table"><thead><tr><th>Mã / Tên hàng</th><th>ĐVT</th>{doc.type === 'receipt' ? <><th>Theo chứng từ</th><th>Thực nhận</th><th>Đạt chuẩn</th><th>Lỗi / Hỏng</th></> : doc.type === 'count' ? <><th>Tồn ghi nhận</th><th>Thực đếm</th><th>Chênh lệch</th></> : <th>Số lượng</th>}</tr></thead><tbody>{(doc.lines || []).map(line => {
      const item = state.items.find(candidate => candidate.sku === line.sku);
      const difference = Number(line.counted) - Number(line.book);
      return <tr key={line.sku}><td><strong>{item?.name || line.sku}</strong><small className="doc-cell-sub">{line.sku}</small></td><td data-label="Đơn vị tính">{item?.unit || '—'}</td>{doc.type === 'receipt' ? <><td>{n(line.expected)}</td><td>{n(line.received)}</td><td>{n(line.accepted)}</td><td>{n(line.damaged)}</td></> : doc.type === 'count' ? <><td>{n(line.book)}</td><td>{n(line.counted)}</td><td className={difference ? 'doc-difference' : ''}>{difference > 0 ? '+' : ''}{n(difference)}</td></> : <td>{n(line.qty)}</td>}</tr>;
    })}</tbody></table></div>
    {(doc.reason || doc.note || doc.decisionReason || doc.handoverNote) && <div className="doc-notes">{doc.reason && <p><strong>Lý do chênh lệch:</strong> {doc.reason}</p>}{doc.note && <p><strong>Ghi chú:</strong> {doc.note}</p>}{doc.decisionReason && <p><strong>Ý kiến xét duyệt:</strong> {doc.decisionReason}</p>}{doc.handoverNote && <p><strong>Bàn giao:</strong> {doc.handoverNote}</p>}</div>}
    {actor.role === 'manager' && doc.status === 'pending' && <div className="doc-review"><h3>Xét duyệt chứng từ</h3><p className="muted">{impact}</p><Field title="Ý kiến xét duyệt" hint="Bắt buộc ghi rõ lý do nếu từ chối."><textarea rows="2" value={reason} onChange={event => { setReason(event.target.value); setError(''); }} placeholder="Ghi nội dung đối soát hoặc lý do từ chối..." /></Field><ErrorBanner message={error} /><div className="doc-button-row"><button type="button" className="btn btn-danger" disabled={working} onClick={() => { if (!reason.trim()) { setError('Vui lòng ghi lý do từ chối để người lập đối soát.'); return; } runAction({ kind: 'reviewDocument', id: doc.id, decision: 'reject', reason }); }}>Từ chối</button><button type="button" className="btn btn-primary" disabled={working} onClick={() => runAction({ kind: 'reviewDocument', id: doc.id, decision: 'approve', reason })}>Phê duyệt chứng từ</button></div></div>}
    {actor.role === 'keeper' && doc.type === 'issue' && doc.status === 'approved' && <div className="doc-review">
      <HandoverForm busy={working} errors={{}} issue={issueData} onSubmit={body => runAction({ kind: 'handover', id: doc.id, ...body })}/>
      <ErrorBanner message={error}/>
    </div>}
    {doc.status === 'pending' && actor.role !== 'manager' && <p className="doc-info-note">Chứng từ đang chờ Quản lý kho xét duyệt. Tồn thực tế chưa thay đổi.</p>}
    {doc.type === 'issue' && doc.status === 'completed' && <p className="doc-info-note">Đã hoàn tất bàn giao. Tồn thực tế và lượng giữ chỗ đã được ghi giảm.</p>}
    {doc.status === 'recorded' && <p className="doc-info-note">Số thực đếm khớp tồn ghi nhận. Kết quả kiểm kê đã lưu và không phát sinh điều chỉnh.</p>}
  </section>;
}


