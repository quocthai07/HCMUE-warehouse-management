import { useEffect, useRef } from 'react'
import Icon from './Icon.jsx'

export default function Modal({ title, onClose, children, busy = false, className = '' }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    dialog.querySelector('input')?.focus()
    return () => dialog.close()
  }, [])
  return <dialog className={('app-dialog ' + className).trim()} ref={ref} onCancel={event => { event.preventDefault(); if (!busy) onClose() }} aria-labelledby="dialog-title">
    <div className="panel-heading">
      <h2 id="dialog-title">{title}</h2>
      <button className="icon-button" aria-label="Đóng" disabled={busy} onClick={onClose}><Icon name="close"/></button>
    </div>
    {children}
  </dialog>
}
