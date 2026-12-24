import { useEffect, useRef, useState } from 'react'

// Mỗi truy vấn có khóa riêng. Không hiển thị lại kết quả cũ khi đổi phiếu hoặc bộ lọc.
export function useRead(key, loader, refreshKey) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState({})
  const load = useRef(loader)
  useEffect(() => { load.current = loader })
  useEffect(() => {
    if (key == null) return
    const controller = new AbortController()
    const run = load.current
    const done = result => {
      if (controller.signal.aborted) return
      setState(prev => {
        // Lỗi mạng khi làm mới nền không làm mất phần người dùng đang nhập.
        const keep = prev.key === key && prev.revision === revision && result.error && !result.error.status
        return { key, revision, data: keep ? prev.data : null, ...result }
      })
    }
    Promise.resolve().then(() => !controller.signal.aborted && run(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])))
      .then(data => done({ data }), error => done({ error }))
    return () => controller.abort()
  }, [key, revision, refreshKey])
  const current = key != null && key === state.key && revision === state.revision
  return {
    data: current ? state.data : null, error: current ? state.error : null,
    loading: key != null && !current, reload: () => setRevision(v => v + 1),
  }
}

export function linkToSource(id, back) {
  return String(id) + '?back=' + encodeURIComponent(back)
}
