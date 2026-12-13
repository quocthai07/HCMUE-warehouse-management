// shortcut: tự gọi fetch, đổi sang helper của api.js (Long) khi ghép, dùng chung khóa sessionStorage 'accessToken'.
async function request(path, options = {}) {
  const token = sessionStorage.getItem('accessToken')
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    throw Object.assign(new Error(data?.title ?? `Lỗi ${res.status}`), {
      status: res.status,
      code: data?.code,
      items: data?.items ?? [],
    })
  }
  return data
}

export const getIssue = (issueId) => request(`/issues/${issueId}`)

export const createIssue = (requestId, body) =>
  request(`/requests/${requestId}/issues`, { method: 'POST', body: JSON.stringify(body) })

export const approveIssue = (issueId) => request(`/issues/${issueId}/approve`, { method: 'POST' })

export const completeIssue = (issueId, body) =>
  request(`/issues/${issueId}/complete`, { method: 'POST', body: JSON.stringify(body) })
