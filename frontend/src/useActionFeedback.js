import { createContext, useContext } from 'react'

// Chỉ gọi sau khi máy chủ xác nhận thành công. Thông báo vẫn hiện khi chuyển sang chi tiết.
export const ActionFeedbackContext = createContext(() => {})
export function useActionFeedback() {
  return useContext(ActionFeedbackContext)
}

// Hộp thoại in có thể bị hủy. Chỉ xác nhận bản xem trước, không kết luận máy in đã in.
export function usePrintPreview() {
  const notify = useActionFeedback()
  return () => {
    window.print()
    notify('Bản in đã sẵn sàng.', { refresh: false })
  }
}
