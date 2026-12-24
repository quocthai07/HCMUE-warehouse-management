import { useEffect, useState } from 'react'
import { createRequest, listInventory, listRequesters } from './requestApi.js'
import { lineProblems, vietnamToday } from './requestFormat.js'
import { isStale, newRequestKey } from '../../api.js'
import { usePrintPreview } from '../../useActionFeedback.js'
import Icon from '../../Icon.jsx'
import PageHeader from '../../PageHeader.jsx'
import RequestError from './RequestError.jsx'
import './requests.css'

const blankLine = () => ({ sku: '', quantity: '' })

export default function CreateStockRequestForm({
  items: providedItems,
  loadInventory = listInventory,
  submit = createRequest,
  onCreated,
  onCancel,
  proxy = false,
  requester = '',
  initialRequest = null,
  onReloadLatest,
}) {
  const today = vietnamToday()
  const print = usePrintPreview()
  const isEdit = Boolean(initialRequest)
  const [requesters, setRequesters] = useState(null)
  const [requesterId, setRequesterId] = useState('')
  const [peopleError, setPeopleError] = useState('')
  const [retryPeople, setRetryPeople] = useState(0)
  const [fetchedInventory, setFetchedInventory] = useState([])
  const [inventoryReload, setInventoryReload] = useState(0)
  const [loadedReload, setLoadedReload] = useState(-1)
  const [inventoryError, setInventoryError] = useState(null)
  const [department, setDepartment] = useState(() => initialRequest?.department ?? '')
  const [receiver, setReceiver] = useState(() => initialRequest?.receiver ?? '')
  const [purpose, setPurpose] = useState(() => initialRequest?.purpose ?? '')
  const [neededOn, setNeededOn] = useState(() =>
    initialRequest?.neededOn && initialRequest.neededOn >= today ? initialRequest.neededOn : today
  )
  const [lines, setLines] = useState(() =>
    initialRequest?.lines?.length
      ? initialRequest.lines.map(line => ({ sku: line.sku, quantity: String(line.quantity) }))
      : [blankLine()]
  )
  const [clientRequestId] = useState(newRequestKey)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [hasConflict, setHasConflict] = useState(false)

  useEffect(() => {
    if (!proxy || isEdit) return
    const controller = new AbortController()
    listRequesters(AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      .then(data => { if (!controller.signal.aborted) setRequesters(data) })
      .catch(err => { if (!controller.signal.aborted) setPeopleError(err.message) })
    return () => controller.abort()
  }, [proxy, isEdit, retryPeople])

  function chooseRequester(id) {
    const selected = requesters.find(person => String(person.id) === id)
    setRequesterId(id)
    setDepartment(selected?.department ?? '')
    setReceiver(selected?.fullName ?? '')
    setError(null)
  }

  const hasProvidedItems = Array.isArray(providedItems)
  const inventoryLoading = !hasProvidedItems && loadedReload !== inventoryReload

  useEffect(() => {
    if (hasProvidedItems) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    loadInventory(signal)
      .then(data => {
        if (!controller.signal.aborted) {
          setFetchedInventory(Array.isArray(data) ? data : [])
          setInventoryError(null)
        }
      })
      .catch(err => {
        // shortcut: khi module Inventory của Sơn chưa bật API /api/inventory,
        // giữ fallback nhập SKU thủ công và hiển thị cảnh báo rõ ràng (backend vẫn kiểm tra tồn kho).
        if (!controller.signal.aborted) {
          setFetchedInventory([])
          setInventoryError(err)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadedReload(inventoryReload)
      })
    return () => controller.abort()
  }, [hasProvidedItems, loadInventory, inventoryReload])

  const inventory = hasProvidedItems ? providedItems : fetchedInventory
  const itemBySku = Object.fromEntries(inventory.map(item => [item.sku, item]))
  const useCatalog = inventory.length > 0
  const emptyCatalog = !inventoryLoading && !inventoryError && inventory.length === 0

  function retryInventory() {
    setInventoryError(null)
    setInventoryReload(value => value + 1)
  }

  function updateLines(next) {
    setLines(next)
    setError(null)
  }

  function editLine(index, key, value) {
    updateLines(lines.map((line, i) => (i === index ? { ...line, [key]: value } : line)))
  }

  function addLine() {
    const used = new Set(lines.map(l => l.sku.trim()))
    const nextSku = inventory.find(item => !used.has(item.sku))?.sku ?? ''
    updateLines([...lines, { sku: nextSku, quantity: '' }])
  }

  function removeLine(index) {
    if (lines.length === 1) return
    updateLines(lines.filter((_, i) => i !== index))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (busy || hasConflict || inventoryLoading || emptyCatalog || (!isEdit && proxy && !requesterId)) return
    setError(null)

    const trimmedDepartment = department.trim()
    const trimmedReceiver = receiver.trim()
    const trimmedPurpose = purpose.trim()
    if (!trimmedDepartment || !trimmedReceiver || !trimmedPurpose) {
      setError(new Error('Vui lòng nhập đầy đủ bộ phận, người nhận và mục đích.'))
      return
    }

    const currentToday = vietnamToday()
    if (!neededOn || neededOn < currentToday) {
      setError(new Error('Ngày cần không được nhỏ hơn ngày lập.'))
      return
    }

    const mapped = []
    const seen = new Set()
    const shortages = []
    for (const line of lines) {
      const sku = line.sku.trim()
      const qty = Number(line.quantity)
      if (!sku) {
        setError(new Error('Vui lòng chọn hoặc nhập mã SKU cho tất cả các dòng hàng.'))
        return
      }
      if (seen.has(sku)) {
        setError(new Error(`Mã hàng ${sku} bị trùng trong đề xuất. Vui lòng gộp các dòng trùng mã.`))
        return
      }
      seen.add(sku)
      if (!Number.isInteger(qty) || qty <= 0) {
        setError(new Error(`Số lượng của mặt hàng ${sku} phải là số nguyên dương.`))
        return
      }
      const stock = itemBySku[sku]
      if (stock && qty > stock.available) {
        shortages.push({ sku, requested: qty, available: stock.available })
      }
      mapped.push({ sku, quantity: qty })
    }

    if (shortages.length > 0) {
      setError(
        Object.assign(new Error('Không đủ tồn khả dụng để lập đề xuất.'), {
          status: 409,
          code: 'INSUFFICIENT_STOCK',
          items: shortages,
        })
      )
      return
    }

    setBusy(true)
    try {
      const payload = isEdit
        ? {
            department: trimmedDepartment,
            receiver: trimmedReceiver,
            purpose: trimmedPurpose,
            neededOn,
            lines: mapped,
          }
        : {
            clientRequestId,
            ...(proxy ? { requesterId: Number(requesterId) } : {}),
            department: trimmedDepartment,
            receiver: trimmedReceiver,
            purpose: trimmedPurpose,
            neededOn,
            lines: mapped,
          }
      const created = await submit(payload)
      onCreated?.(created)
    } catch (err) {
      if (isEdit && isStale(err)) {
        setHasConflict(true)
        setError(
          Object.assign(
            new Error('Phiếu đã được người khác cập nhật. Vui lòng tải lại dữ liệu mới nhất.'),
            { status: err.status, code: err.code, items: err.items ?? [] }
          )
        )
        return
      }
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const problems = lineProblems(error)
  const units = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0)
  const shortLines = lines.map(line => itemBySku[line.sku.trim()] && { stock: itemBySku[line.sku.trim()], quantity: Number(line.quantity) })
    .filter(line => line && line.quantity > line.stock.available)
  const short = shortLines.length > 0
  const locked = busy || hasConflict || inventoryLoading || emptyCatalog
  const field = (label, value, set, props) => (
    <label className={'field' + (props.wide ? ' span-2' : '')}>
      {label}
      <input required disabled={busy || hasConflict} value={value} {...props.input}
        onChange={e => { set(e.target.value); setError(null) }} />
    </label>
  )

  return (
    <form className={'document-page' + (proxy ? ' proxy-request' : '')} onSubmit={handleSubmit}>
      <PageHeader
        title={isEdit ? `Bổ sung đề nghị ${initialRequest.code}` : 'Lập đề nghị cấp quà'}
        note={isEdit
          ? 'BM02 · Chỉnh sửa nội dung và gửi lại trên cùng mã đề nghị'
          : proxy
            ? 'BM02 · Thủ kho lập đề nghị hộ người yêu cầu'
            : 'BM02 · Gửi đề nghị cấp phát quà lưu niệm cho Quản lý kho'}
      >
        {onCancel && <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>Hủy</button>}
        {hasConflict && onReloadLatest && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onReloadLatest}>
            Tải lại phiếu
          </button>
        )}
        {proxy && !isEdit && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={print}>
            <Icon name="report" size={18} />In bản nháp
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={locked || short || (!isEdit && proxy && (!requesterId || !useCatalog))}>
          <Icon name="upload" size={18} />
          {busy ? 'Đang gửi…' : inventoryLoading ? 'Đang tải tồn kho…' : isEdit ? 'Gửi lại đề nghị' : proxy ? 'Gửi đề nghị hộ' : 'Gửi đề nghị'}
        </button>
      </PageHeader>

      {isEdit && initialRequest.rejectionReason && (
        <div className="request-rejection-note" role="note">
          <b>Yêu cầu bổ sung từ Quản lý kho:</b> {initialRequest.rejectionReason}
        </div>
      )}

      <section className="panel">
        <h2>Thông tin đề nghị</h2>
        {peopleError && <p role="alert" className="error-banner">{peopleError} <button className="table-link" type="button"
          onClick={() => { setPeopleError(''); setRetryPeople(n => n + 1) }}>Thử lại</button></p>}
        <div className="form-grid">
          {proxy && !isEdit ? <label className="field">Người yêu cầu *
            <select value={requesterId} required disabled={busy || hasConflict || !requesters?.length} onChange={e => chooseRequester(e.target.value)}>
              <option value="">{peopleError ? 'Không tải được danh sách' : !requesters ? 'Đang tải…' : requesters.length ? 'Chọn người yêu cầu' : 'Chưa có người yêu cầu hoạt động'}</option>
              {requesters?.map(person => <option value={person.id} key={person.id}>{person.fullName} · {person.department}</option>)}
            </select>
          </label> : requester && <label className="field">Người yêu cầu *<input disabled value={requester} /></label>}
          {field('Bộ phận *', department, setDepartment, { input: { maxLength: 120, placeholder: 'Ví dụ: Khoa Công nghệ Thông tin' } })}
          {field('Ngày cần hàng *', neededOn, setNeededOn, { input: { type: 'date', min: today } })}
          {field('Người nhận hàng *', receiver, setReceiver, { input: { maxLength: 120, placeholder: 'Ví dụ: Nguyễn Văn Minh' } })}
          {field('Mục đích sử dụng *', purpose, setPurpose, { wide: true, input: { maxLength: 250, placeholder: 'Ví dụ: Quà tặng hội thảo khoa học' } })}
          {proxy && <label className="field">Người lập hộ<input readOnly value={requester} /></label>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <h2>Danh sách quà yêu cầu</h2>
          <button type="button" className="btn btn-secondary" disabled={locked} onClick={addLine}>
            <Icon name="plus" size={18} />Thêm mặt hàng
          </button>
        </div>

        {inventoryLoading && <p role="status" className="muted">Đang tải danh mục tồn kho từ máy chủ…</p>}

        {inventoryError && (
          <div role="alert" className="error-banner request-inventory-alert">
            <div>
              <b>Không tải được danh mục tồn kho:</b> {inventoryError.message} Tạm cho phép nhập mã
              SKU thủ công; máy chủ vẫn sẽ kiểm tra tồn khả dụng khi bạn gửi đề nghị.
            </div>
            <button type="button" className="btn btn-secondary doc-small-btn" disabled={busy} onClick={retryInventory}>Thử lại</button>
          </div>
        )}

        {emptyCatalog && (
          <div role="status" className="notice request-inventory-alert">
            <span>Danh mục tồn kho hiện chưa có mặt hàng nào để đề nghị.</span>
            <button type="button" className="btn btn-secondary doc-small-btn" disabled={busy} onClick={retryInventory}>Tải lại</button>
          </div>
        )}

        <div className="table-scroll">
          <table className="data-table doc-edit-table">
            <thead>
              <tr>
                <th>Mã SKU</th>
                {useCatalog && <><th>Tên mặt hàng</th><th>ĐVT</th><th>Khả dụng</th></>}
                <th>SL yêu cầu</th>
                {useCatalog && <th>Kiểm tra</th>}
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, i) => {
                const sku = line.sku.trim()
                const stock = itemBySku[sku]
                const hasProblem = Boolean(problems[sku])
                const enough = stock && Number(line.quantity) <= stock.available
                return (
                  <tr key={i} className={hasProblem ? 'request-shortage-row' : undefined}>
                    <td data-label="Mã SKU">
                      {useCatalog ? (
                        <select aria-label={'Mặt hàng dòng ' + (i + 1)} required disabled={locked} aria-invalid={hasProblem}
                          value={line.sku} onChange={e => editLine(i, 'sku', e.target.value)}>
                          <option value="">-- Chọn mặt hàng --</option>
                          {inventory.map(item => <option key={item.sku} value={item.sku}>{item.sku}</option>)}
                        </select>
                      ) : (
                        <input aria-label={'SKU dòng ' + (i + 1)} required maxLength={32} disabled={locked} aria-invalid={hasProblem}
                          placeholder={inventoryLoading ? 'Đang tải danh mục…' : 'Ví dụ: LY-SU'}
                          value={line.sku} onChange={e => editLine(i, 'sku', e.target.value)} />
                      )}
                    </td>
                    {useCatalog && <>
                      <td data-label="Tên mặt hàng">{stock?.name ?? '—'}</td>
                      <td data-label="ĐVT">{stock?.unit ?? '—'}</td>
                      <td data-label="Khả dụng">{stock?.available ?? '—'}</td>
                    </>}
                    <td data-label="SL yêu cầu">
                      <input className="qty-input" type="number" required min="1" step="1" max="2147483647" disabled={locked}
                        aria-label={'Số lượng dòng ' + (i + 1)} aria-invalid={hasProblem}
                        value={line.quantity} onChange={e => editLine(i, 'quantity', e.target.value)} />
                    </td>
                    {useCatalog && <td data-label="Kiểm tra">
                      {stock && line.quantity !== '' && (enough ? <span className="badge ok">Đủ hàng</span> : <span className="badge rejected">Thiếu tồn</span>)}
                    </td>}
                    <td>
                      <button type="button" className="table-link" aria-label={'Bỏ dòng ' + (i + 1)}
                        disabled={locked || lines.length === 1} onClick={() => removeLine(i)}>Bỏ</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <div className="request-lines-summary">
          <b>{lines.length} dòng hàng · {units} sản phẩm</b>
          {useCatalog && lines.every(line => itemBySku[line.sku.trim()] && Number.isInteger(Number(line.quantity)) && Number(line.quantity) > 0) && (short
            ? <span className="mg-text-danger">Chưa đủ hàng</span>
            : <span className="mg-text-success">Tất cả dòng đủ tồn khả dụng</span>)}
        </div>
        <RequestError error={error} />
      </section>

      {short
        ? <p className="notice danger" role="alert">Không thể gửi: cần giảm số lượng {shortLines.map(line => `${line.stock.name.toLowerCase()} xuống tối đa ${line.stock.available}`).join('; ')}. Không phát sinh giữ chỗ.</p>
        : <p className="notice">{proxy && !isEdit
            ? 'Hệ thống lưu đồng thời người yêu cầu thực tế và thủ kho lập hộ. Phiếu gửi thành công sẽ ở trạng thái Chờ duyệt và chưa giữ chỗ hàng.'
            : 'Khi gửi thành công, phiếu ở trạng thái Chờ duyệt. Tồn thực tế và lượng giữ chỗ chưa thay đổi.'}</p>}
    </form>
  )
}
