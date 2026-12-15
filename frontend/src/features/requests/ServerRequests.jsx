import { useCallback, useEffect, useState } from 'react'
import { listRequests } from './requestApi.js'
import { REQUEST_ROLE_LABELS, documentId } from './requestFormat.js'
import CreateStockRequestForm from './CreateStockRequestForm.jsx'
import StockRequestDetail from './StockRequestDetail.jsx'
import StockRequestList from './StockRequestList.jsx'
import './requests.css'

// Vai trò lấy từ phiên đăng nhập (/api/auth/me). Máy chủ vẫn kiểm tra quyền ở từng API.
export default function ServerRequests({ role, mode, navigate, onOpenIssue, onCreateIssue }) {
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
        navigate('requests', nextMode)
      } else {
        window.location.hash = nextMode ? `requests/${nextMode}` : 'requests'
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

  if (!hasRole) {
    return <p className="error-banner" role="alert">Tài khoản không có vai trò được phép xem đề xuất cấp quà.</p>
  }

  return (
    <div className="document-page">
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
