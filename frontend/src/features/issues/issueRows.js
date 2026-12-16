import { listRequests } from '../requests/requestApi.js'
import { getIssue } from './issueApi.js'

// Không có API liệt kê BM03: dựng từ các BM02 đã duyệt/hoàn tất rồi đọc từng phiếu xuất của chúng.
// issue = null: đề nghị chưa có phiếu xuất; issue.status = null: phiếu không đọc được.
export async function loadIssueRows(signal) {
  const requests = await listRequests(signal)
  const visible = requests.filter(request => request.status === 'APPROVED' || request.status === 'COMPLETED')
  return Promise.all(visible.map(async request => {
    if (request.issueId == null) return { request, issue: null }
    try {
      return { request, issue: await getIssue(request.issueId, signal) }
    } catch {
      return { request, issue: { status: null } }
    }
  }))
}
