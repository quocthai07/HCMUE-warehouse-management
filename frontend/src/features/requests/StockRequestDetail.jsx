import { PrintRequest } from '../print/Forms.jsx'
import { useActionFeedback } from '../../useActionFeedback.js'
import { useEffect, useState } from 'react'
import { isStale } from '../../api.js'
import { approveRequest, getRequest, rejectRequest, requestRequestInfo } from './requestApi.js'
import {
  REQUEST_STATUS_LABELS,
  formatIssueCode,
  formatTime,
  lineProblems,
} from './requestFormat.js'
import RequestError from './RequestError.jsx'
import { RequesterDetail } from './RequesterRequests.jsx'
import './requests.css'

export default function StockRequestDetail({
  requestId,
  role,
  loadRequest = getRequest,
  onApprove = approveRequest,
  onReject = rejectRequest,
  onRequestInfo = requestRequestInfo,
  onUpdated,
  onBack,
  onOpenIssue,
  onCreateIssue,
  onCreate,
}) {
  const [request, setRequest] = useState(null)
  const [error, setError] = useState(null)
  const notify = useActionFeedback()
  const [busy, setBusy] = useState(true)
  const [reload, setReload] = useState(0)
  const [reviewMode, setReviewMode] = useState('')
  const [reason, setReason] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    loadRequest(requestId, signal)
      .then(data => {
        if (!controller.signal.aborted) {
          setRequest(data)
          setError(null)
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setRequest(null)
          setError(err)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false)
      })
    return () => controller.abort()
  }, [requestId, reload, loadRequest])

  function refresh() {
    setBusy(true)
    setError(null)
    setReviewMode('')
    setReload(value => value + 1)
  }

  async function handleInvalidState(err) {
    setReviewMode('')
    try {
      const latest = await loadRequest(requestId)
      setRequest(latest)
      onUpdated?.(latest)
      if (latest.status === 'PENDING') {
        setError(err)
        return
      }
      setError(
        Object.assign(
          new Error('Đề xuất đã được xử lý trước đó. Hệ thống đã cập nhật lại trạng thái mới nhất.'),
          { status: err.status, code: err.code, items: err.items ?? [] }
        )
      )
    } catch {
      setRequest(null)
      setError(
        new Error('Không thể tải trạng thái mới nhất của đề xuất. Vui lòng thử lại.')
      )
    }
  }

  async function handleApprove() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const updated = await onApprove(requestId, request.version)
      setRequest(updated)
      setReviewMode('')
      notify(`Đã phê duyệt đề xuất ${updated.code} và giữ chỗ toàn phiếu.`)
      onUpdated?.(updated)
    } catch (err) {
      if (isStale(err)) {
        await handleInvalidState(err)
      } else {
        // Giữ nguyên giao diện và hiển thị chi tiết SKU khi thiếu tồn (INSUFFICIENT_STOCK).
        setError(err)
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleReasonSubmit(event) {
    event.preventDefault()
    if (busy) return
    const askingInfo = reviewMode === 'request-info'
    const trimmed = reason.trim()
    if (!trimmed) {
      setError(new Error(askingInfo ? 'Vui lòng nhập nội dung cần bổ sung.' : 'Vui lòng nhập lý do từ chối đề xuất.'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const action = askingInfo ? onRequestInfo : onReject
      const updated = await action(requestId, trimmed, request.version)
      setRequest(updated)
      setReviewMode('')
      setReason('')
      notify(askingInfo
        ? `Đã trả đề xuất ${updated.code} để yêu cầu bổ sung.`
        : `Đã từ chối đề xuất ${updated.code}. Tồn kho được giữ nguyên.`)
      onUpdated?.(updated)
    } catch (err) {
      if (isStale(err)) {
        await handleInvalidState(err)
      } else {
        setError(err)
      }
    } finally {
      setBusy(false)
    }
  }

  if (!request) {
    return (
      <section className="panel request-panel">
        {busy ? (
          <p role="status">Đang tải chi tiết đề xuất…</p>
        ) : (
          <>
            <RequestError error={error} />
            <div className="page-actions">
              {onBack && (
                <button type="button" className="btn btn-secondary" onClick={onBack}>
                  Quay lại danh sách
                </button>
              )}
              <button type="button" className="btn btn-secondary" onClick={refresh}>
                Thử lại
              </button>
            </div>
          </>
        )}
      </section>
    )
  }

  if (role === 'REQUESTER') {
    return (
      <RequesterDetail
        request={request}
        onBack={onBack}
        onCreate={onCreate}
        onReloadRequest={refresh}
        onResubmitted={updated => {
          setRequest(updated)
          notify(`Đã cập nhật và gửi lại đề nghị ${updated.code}.`)
          onUpdated?.(updated)
        }}
      />
    )
  }

  const problems = lineProblems(error)
  const hasShortages = Object.keys(problems).length > 0
  const issueCode = formatIssueCode(request.issueId)
  const canReview = role === 'MANAGER' && request.status === 'PENDING'
  const canOpenIssue = (role === 'CLERK' || role === 'MANAGER') && Boolean(issueCode)
  const canCreateIssue = role === 'CLERK' && request.status === 'APPROVED' && request.issueId == null

  const fields = [
    ['Bộ phận / Đơn vị', request.department],
    ['Người nhận', request.receiver],
    ['Ngày cần', formatTime(request.neededOn)],
    ['Mục đích', request.purpose],
    ['Thời gian lập', formatTime(request.createdAt)],
    ['Mã người yêu cầu', request.requesterId],
    ['Mã người lập', request.createdById],
    ['Mã người xử lý', request.reviewedById],
    ['Thời gian xử lý', formatTime(request.reviewedAt)],
  ]

  return (
    <section className="panel request-panel">
      <header className="panel-heading">
        <div className="page-actions">
          <h2>Đề xuất {request.code}</h2>
          <span role="status" className={'badge ' + request.status.toLowerCase()}>
            {REQUEST_STATUS_LABELS[request.status] ?? request.status}
          </span>
        </div>
        <div className="page-actions">
          {onBack && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={onBack}>
              Danh sách
            </button>
          )}
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={refresh}>
            Làm mới
          </button>
          <PrintRequest doc={request}/>
          {canOpenIssue && (
            onOpenIssue ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onOpenIssue(request.issueId)}
              >
                Mở phiếu xuất {issueCode}
              </button>
            ) : (
              <a className="btn btn-primary" href={'#issues/' + request.issueId}>
                Mở phiếu xuất {issueCode}
              </a>
            )
          )}
          {canCreateIssue && (
            onCreateIssue ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onCreateIssue(request)}
              >
                Lập phiếu xuất
              </button>
            ) : (
              <a className="btn btn-primary" href="#issues/new">
                Lập phiếu xuất
              </a>
            )
          )}
        </div>
      </header>


      {(request.status === 'REJECTED' || request.status === 'NEEDS_INFO') && request.rejectionReason && (
        <div className="request-rejection-note">
          <b>{request.status === 'NEEDS_INFO' ? 'Yêu cầu bổ sung:' : 'Lý do từ chối:'}</b> {request.rejectionReason}
        </div>
      )}

      <dl className="doc-meta-grid">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value ?? '—'}</dd>
          </div>
        ))}
      </dl>

      <div className="table-scroll">
        <table className="data-table request-lines">
          <thead>
            <tr>
              <th>Mã SKU</th>
              <th>Tên mặt hàng</th>
              <th className="doc-number">Số lượng đề xuất</th>
              <th className="doc-number">Khả dụng lúc lập</th>
              {hasShortages && <th className="doc-number">Khả dụng hiện tại</th>}
            </tr>
          </thead>
          <tbody>
            {request.lines.map(line => {
              const problem = problems[line.sku]
              const missing = problem ? Math.max(0, problem.requested - problem.available) : 0
              return (
                <tr key={line.sku} className={problem ? 'request-shortage-row' : undefined}>
                  <td>{line.sku}</td>
                  <td>
                    {line.name}
                    {problem && (
                      <span className="request-shortage-note">
                        Thiếu {missing} {line.unit} so với tồn khả dụng hiện tại
                      </span>
                    )}
                  </td>
                  <td className="doc-number">
                    {line.quantity} {line.unit}
                  </td>
                  <td className="doc-number">
                    {line.availableAtCreation} {line.unit}
                  </td>
                  {hasShortages && (
                    <td className="doc-number">
                      {problem ? `${problem.available} ${line.unit}` : 'Đủ'}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <RequestError error={error} lines={request.lines} />

      {canReview && (
        <div className="doc-review">
          <h3>Xét duyệt đề xuất</h3>
          <p className="muted">
            Hệ thống sẽ kiểm tra lại tồn khả dụng hiện tại của toàn bộ dòng hàng. Nếu thiếu bất kỳ
            mặt hàng nào, đề xuất giữ nguyên trạng thái chờ duyệt và không giữ hàng một phần.
          </p>

          {reviewMode ? (
            <form className="request-reject-box" onSubmit={handleReasonSubmit}>
              <label className="field">
                {reviewMode === 'request-info' ? 'Nội dung yêu cầu bổ sung' : 'Lý do từ chối'}
                <textarea
                  required
                  maxLength={250}
                  disabled={busy}
                  placeholder={reviewMode === 'request-info'
                    ? 'Nhập thông tin cần người lập bổ sung hoặc điều chỉnh…'
                    : 'Nhập lý do từ chối đề xuất…'}
                  value={reason}
                  onChange={e => {
                    setReason(e.target.value)
                    setError(null)
                  }}
                />
              </label>
              <div className="request-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => {
                    setReviewMode('')
                    setReason('')
                    setError(null)
                  }}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className={reviewMode === 'request-info' ? 'btn btn-primary' : 'btn btn-danger'}
                  disabled={busy}
                >
                  {busy
                    ? 'Đang xử lý…'
                    : reviewMode === 'request-info'
                      ? 'Xác nhận trả bổ sung'
                      : 'Xác nhận từ chối'}
                </button>
              </div>
            </form>
          ) : (
            <div className="request-actions">
              <button
                type="button"
                className="btn btn-danger"
                disabled={busy}
                onClick={() => {
                  setReviewMode('reject')
                  setError(null)
                }}
              >
                Từ chối
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => {
                  setReviewMode('request-info')
                  setError(null)
                }}
              >
                Trả bổ sung
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={handleApprove}
              >
                {busy ? 'Đang duyệt…' : 'Duyệt đề xuất'}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
