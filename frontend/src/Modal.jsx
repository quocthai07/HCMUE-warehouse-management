import { useEffect, useRef } from 'react'
import Icon from './Icon.jsx'

export default function Modal({ title, onClose, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    dialog.querySelector('input')?.focus()
    return () => dialog.close()
  }, [])
  return <dialog className="app-dialog" ref={ref} onCancel={onClose} aria-labelledby="dialog-title">
    <div className="panel-heading">
      <h2 id="dialog-title">{title}</h2>
      <button className="icon-button" aria-label="Đóng" onClick={onClose}><Icon name="close"/></button>
    </div>
    {children}
  </dialog>
}
