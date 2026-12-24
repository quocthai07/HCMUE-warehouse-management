import { useState } from 'react'
import { DOCUMENTS } from '../../alerts.js'
import { listApprovals } from '../reports/reportApi.js'
import { linkToSource } from '../shared/useRead.js'

export default function NextApproval({ origin, page, mode, navigate }) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const params = new URLSearchParams(origin.split('?')[1])
  if ((params.get('status') || 'PENDING') !== 'PENDING') return null
  async function next() {
    setBusy(true)
    setNotice('')
    const current = window.location.hash
    try {
      const { items } = await listApprovals({
        type: params.get('type'), from: params.get('from'), to: params.get('to'),
        page: 1, pageSize: 2, status: 'PENDING',
      })
      if (current !== window.location.hash) return
      const row = items.find(i => DOCUMENTS[i.type] && (DOCUMENTS[i.type].page !== page || String(i.id) !== mode))
      if (!row) setNotice('Không còn phiếu chờ khác phù hợp bộ lọc.')
      else navigate(DOCUMENTS[row.type].page, linkToSource(row.id, origin))
    } catch (err) { setNotice(err.message) }
    finally { setBusy(false) }
  }
  return <>
    <button type="button" className="table-link" onClick={next} disabled={busy}>Mở phiếu chờ khác</button>
    {notice && <small role="status">{notice}</small>}
  </>
}
