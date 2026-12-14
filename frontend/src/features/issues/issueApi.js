import { request as fetchApi } from '../../api.js'
import { documentId } from './issueFormat.js'

async function request(path, options) {
  const data = await fetchApi(path, options)
  if (!data?.id || !/^PX-\d+$/.test(data.code) || !['PENDING', 'READY', 'COMPLETED', 'REJECTED'].includes(data.status) || !Array.isArray(data.lines)) {
    throw new Error('Phản hồi không đúng định dạng phiếu xuất. Hãy kiểm tra cấu hình API.')
  }
  return data
}

const issuePath = id => '/issues/' + documentId(id, 'PX')
export const getIssue = async (issueId, signal) => request(issuePath(issueId), { signal })
export const createIssue = (requestId, body) =>
  request('/requests/' + documentId(requestId, 'DX') + '/issues', { method: 'POST', body: JSON.stringify(body) })
export const approveIssue = issueId => request(issuePath(issueId) + '/approve', { method: 'POST' })
export const completeIssue = (issueId, body) =>
  request(issuePath(issueId) + '/complete', { method: 'POST', body: JSON.stringify(body) })

export const rejectIssue = (issueId, reason) =>
  request(issuePath(issueId) + '/reject', { method: 'POST', body: JSON.stringify({ reason }) })
