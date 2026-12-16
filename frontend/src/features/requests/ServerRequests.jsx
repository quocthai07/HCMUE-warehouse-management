import { useCallback, useEffect, useState } from 'react'
import { listRequests } from './requestApi.js'
import { REQUEST_ROLE_LABELS, documentId } from './requestFormat.js'
import PageHeader from '../../PageHeader.jsx'
import ClerkRequests from './ClerkRequests.jsx'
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
  const clerk = role === 'CLERK'
  // Thủ kho "lập hộ" chỉ có giao diện: API chỉ nhận đề nghị do chính người yêu cầu gửi.
  const creating = mode === 'new' && (role === 'REQUESTER' || clerk)
  const selectedId =
    /^[1-9]\d{0,18}$/.test(mode ?? '') && BigInt(mode) <= 9223372036854775807n
      ? mode
      : null
  // Thủ kho xem danh sách và chi tiết cùng một màn hình nên luôn cần danh sách.
  const shouldFetchList = hasRole && !creating && (clerk || !selectedId)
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

      {!creating && !clerk && <PageHeader title="Đề nghị cấp quà" note="Lập, tra cứu và xét duyệt đề nghị cấp quà." />}
      {creating ? (
        <CreateStockRequestForm
          proxy={clerk}
          onCancel={() => goTo('')}
          onCreated={created => {
            const newId = documentId(created.code, 'DX')
            setCreatedNotice(`Đã lập đề xuất ${created.code} ở trạng thái Chờ duyệt.`)
            goTo(newId)
          }}
        />
      ) : clerk ? (
        <ClerkRequests
          requests={requests}
          loading={loading}
          error={error}
          selectedId={selectedId}
          onSelect={goTo}
          onCreate={() => goTo('new')}
          onCreateIssue={onCreateIssue}
          onOpenIssue={onOpenIssue}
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
