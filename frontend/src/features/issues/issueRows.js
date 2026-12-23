import { listRequests } from '../requests/requestApi.js'
import { listIssues } from './issueApi.js'

// Tổng quan thủ kho cần cả đề nghị chưa lập phiếu lẫn phiếu cần xử lý.
export async function loadIssueRows(signal) {
  const [requests, issues] = await Promise.all([listRequests(signal), listIssues(signal)])
  const byRequest = new Map(issues.map(issue => [issue.requestId, issue]))
  return requests.filter(r => r.status === 'APPROVED' || r.status === 'COMPLETED')
    .map(request => ({ request, issue: byRequest.get(request.id) ?? null }))
}
