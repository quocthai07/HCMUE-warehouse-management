import { useCallback, useEffect, useState } from 'react'
import { listRequests } from './requestApi.js'
import { REQUEST_ROLE_LABELS, documentId, requestRole } from './requestFormat.js'
import CreateStockRequestForm from './CreateStockRequestForm.jsx'
import StockRequestDetail from './StockRequestDetail.jsx'
import StockRequestList from './StockRequestList.jsx'
import RequestError from './RequestError.jsx'
import './requests.css'

function storedRole() {
  try {
    return requestRole(sessionStorage.getItem('accessToken'))
  } catch {
    return null
  }
}

export default function ServerRequests({ mode, navigate, onOpenIssue, onCreateIssue }) {
  const [role, setRole] = useState(storedRole)
  const [requests, setRequests] = useState([])
  const [loadedKey, setLoadedKey] = useState(null)
  const [error, setError] = useState(null)
  const [createdNotice, setCreatedNotice] = useState('')
  const [reload, setReload] = useState(0)

  const hasRole = Object.hasOwn(REQUEST_ROLE_LABELS, role)
  const creating = mode === 'new' && role === 'REQUESTER'
  const selectedId =
    /^[1-9]\d{0,18}$/.test(mode ?? '') && BigInt(mode) <= 9223372036854775807n
      ? mode
      : null
  const shouldFetchList = hasRole && !creating && !selectedId
  const listKey = shouldFetchList ? `${role}:${reload}` : null
  const loading = shouldFetchList && loadedKey !== listKey

  const goTo = useCallback(
    nextMode => {
      if (navigate) {
        navigate('server-requests', nextMode)
      } else {
        window.location.hash = nextMode ? `server-requests/${nextMode}` : 'server-requests'
      }
    },
    [navigate]
  )

  useEffect(() => {
    if (!shouldFetchList) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    listRequests(signal)
      .then(data => {
        if (!controller.signal.aborted) {
          setRequests(data)
          setError(null)
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadedKey(listKey)
      })
    return () => controller.abort()
  }, [shouldFetchList, listKey])

  function connect(event) {
    event.preventDefault()
    const token = new FormData(event.currentTarget).get('jwt').trim().replace(/^Bearer\s+/i, '')
    const nextRole = requestRole(token)
    if (!Object.hasOwn(REQUEST_ROLE_LABELS, nextRole)) {
      setError(new Error('Mã truy cập cần có vai trò REQUESTER, CLERK hoặc MANAGER.'))
      return
    }
    try {
      sessionStorage.setItem('accessToken', token)
      setError(null)
      setRole(nextRole)
    } catch {
      setError(new Error('Trình duyệt không cho lưu phiên truy cập.'))
    }
  }

  function disconnect() {
    sessionStorage.removeItem('accessToken')
    setRole(null)
    setRequests([])
    setError(null)
    setCreatedNotice('')
    goTo('')
  }

  if (!hasRole) {
    return (
      <section className="panel request-panel request-connection">
        <h2>Truy cập đề xuất cấp quà (BM02)</h2>
        <p className="muted">
          Dùng mã truy cập JWT của người yêu cầu, thủ kho hoặc quản lý kho. Mã chỉ được lưu trong thẻ
          trình duyệt này.
        </p>
        <form className="request-panel" onSubmit={connect}>
          <label className="field">
            Mã truy cập
            <input
              type="password"
              name="jwt"
              required
              autoComplete="off"
              placeholder="Dán JWT của hệ thống kho"
            />
          </label>
          <RequestError error={error} />
          <div className="page-actions">
            <button type="submit" className="btn btn-primary">
              Tiếp tục
            </button>
            <a className="btn btn-secondary" href="#dashboard">
              Dùng dữ liệu minh họa
            </a>
          </div>
        </form>
      </section>
    )
  }

  return (
    <div className="document-page">
      <div className="panel-heading request-toolbar">
        <span className="badge approved">Máy chủ · {REQUEST_ROLE_LABELS[role]}</span>
        <button type="button" className="btn btn-secondary" onClick={disconnect}>
          Xóa mã truy cập
        </button>
      </div>

      {createdNotice && (
        <p role="status" className="doc-info-note">
          {createdNotice}
        </p>
      )}

      {creating ? (
        <CreateStockRequestForm
          onCancel={() => goTo('')}
          onCreated={created => {
            const newId = documentId(created.code, 'DX')
            setCreatedNotice(`Đã lập đề xuất ${created.code} ở trạng thái Chờ duyệt.`)
            goTo(newId)
          }}
        />
      ) : selectedId ? (
        <StockRequestDetail
          key={selectedId}
          requestId={selectedId}
          role={role}
          onBack={() => {
            setCreatedNotice('')
            goTo('')
          }}
          onUpdated={() => setReload(v => v + 1)}
          onOpenIssue={onOpenIssue}
          onCreateIssue={onCreateIssue}
        />
      ) : (
        <StockRequestList
          requests={requests}
          loading={loading}
          error={error}
          role={role}
          onSelect={id => {
            setCreatedNotice('')
            goTo(id)
          }}
          onCreate={() => {
            setCreatedNotice('')
            goTo('new')
          }}
          onRefresh={() => setReload(v => v + 1)}
          onOpenIssue={onOpenIssue}
        />
      )}
    </div>
  )
}
