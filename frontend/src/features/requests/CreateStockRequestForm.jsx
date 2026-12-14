import { useEffect, useState } from 'react'
import { createRequest, listInventory } from './requestApi.js'
import { lineProblems, vietnamToday } from './requestFormat.js'
import RequestError from './RequestError.jsx'
import './requests.css'

const blankLine = () => ({ sku: '', quantity: '' })

export default function CreateStockRequestForm({
  items: providedItems,
  loadInventory = listInventory,
  submit = createRequest,
  onCreated,
  onCancel,
}) {
  const today = vietnamToday()
  const [fetchedInventory, setFetchedInventory] = useState([])
  const [inventoryReload, setInventoryReload] = useState(0)
  const [loadedReload, setLoadedReload] = useState(-1)
  const [inventoryError, setInventoryError] = useState(null)
  const [department, setDepartment] = useState('')
  const [receiver, setReceiver] = useState('')
  const [purpose, setPurpose] = useState('')
  const [neededOn, setNeededOn] = useState(today)
  const [lines, setLines] = useState([blankLine()])
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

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
    if (busy || inventoryLoading || emptyCatalog) return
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
      const created = await submit({
        department: trimmedDepartment,
        receiver: trimmedReceiver,
        purpose: trimmedPurpose,
        neededOn,
        lines: mapped,
      })
      onCreated?.(created)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const problems = lineProblems(error)

  return (
    <form className="document-page" onSubmit={handleSubmit}>
      <section className="panel request-panel">
        <div className="panel-heading">
          <h2>Thông tin đề xuất cấp quà</h2>
          <span className="badge pending">BM02</span>
        </div>
        <div className="form-grid">
          <label className="field">
            Bộ phận / Đơn vị đề xuất
            <input
              required
              maxLength={120}
              disabled={busy}
              placeholder="Ví dụ: CLB HCMUE"
              value={department}
              onChange={e => {
                setDepartment(e.target.value)
                setError(null)
              }}
            />
          </label>
          <label className="field">
            Người nhận
            <input
              required
              maxLength={120}
              disabled={busy}
              placeholder="Ví dụ: Nguyễn Minh Anh"
              value={receiver}
              onChange={e => {
                setReceiver(e.target.value)
                setError(null)
              }}
            />
          </label>
          <label className="field">
            Ngày cần
            <input
              type="date"
              required
              min={today}
              disabled={busy}
              value={neededOn}
              onChange={e => {
                setNeededOn(e.target.value)
                setError(null)
              }}
            />
            <small>Từ ngày lập ({today.split('-').reverse().join('/')}) trở đi theo giờ Việt Nam.</small>
          </label>
          <label className="field">
            Mục đích
            <input
              required
              maxLength={250}
              disabled={busy}
              placeholder="Ví dụ: Quà hội thảo"
              value={purpose}
              onChange={e => {
                setPurpose(e.target.value)
                setError(null)
              }}
            />
          </label>
        </div>
      </section>

      <section className="panel request-panel">
        <div className="panel-heading">
          <h2>Chi tiết mặt hàng đề xuất</h2>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || inventoryLoading || emptyCatalog}
            onClick={addLine}
          >
            + Thêm dòng hàng
          </button>
        </div>

        {inventoryLoading && (
          <p role="status" className="muted">
            Đang tải danh mục tồn kho từ máy chủ…
          </p>
        )}

        {inventoryError && (
          <div role="alert" className="error-banner request-inventory-alert">
            <div>
              <b>Không tải được danh mục tồn kho:</b> {inventoryError.message} Tạm cho phép nhập mã
              SKU thủ công; máy chủ vẫn sẽ kiểm tra tồn khả dụng khi bạn gửi đề xuất.
            </div>
            <button
              type="button"
              className="btn btn-secondary doc-small-btn"
              disabled={busy}
              onClick={retryInventory}
            >
              Thử lại
            </button>
          </div>
        )}

        {emptyCatalog && (
          <div role="status" className="doc-info-note request-inventory-alert">
            <span>Danh mục tồn kho hiện chưa có mặt hàng nào để đề xuất.</span>
            <button
              type="button"
              className="btn btn-secondary doc-small-btn"
              disabled={busy}
              onClick={retryInventory}
            >
              Tải lại
            </button>
          </div>
        )}

        <div className="table-scroll">
          <table className="data-table doc-edit-table">
            <thead>
              <tr>
                <th>{useCatalog ? 'Mặt hàng' : 'Mã SKU'}</th>
                {useCatalog && <th className="doc-number">Khả dụng</th>}
                <th>Số lượng</th>
                <th aria-label="Xóa dòng" />
              </tr>
            </thead>
            <tbody>
              {lines.map((line, i) => {
                const sku = line.sku.trim()
                const stock = itemBySku[sku]
                const hasProblem = Boolean(problems[sku])
                return (
                  <tr key={i} className={hasProblem ? 'request-shortage-row' : undefined}>
                    <td data-label={useCatalog ? 'Mặt hàng' : 'Mã SKU'}>
                      {useCatalog ? (
                        <select
                          aria-label={'Mặt hàng dòng ' + (i + 1)}
                          required
                          disabled={busy}
                          aria-invalid={hasProblem}
                          value={line.sku}
                          onChange={e => editLine(i, 'sku', e.target.value)}
                        >
                          <option value="">-- Chọn mặt hàng --</option>
                          {inventory.map(item => (
                            <option key={item.sku} value={item.sku}>
                              {item.sku} · {item.name} ({item.unit})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          aria-label={'SKU dòng ' + (i + 1)}
                          required
                          maxLength={32}
                          disabled={busy || inventoryLoading || emptyCatalog}
                          aria-invalid={hasProblem}
                          placeholder={inventoryLoading ? 'Đang tải danh mục…' : 'Ví dụ: LY-SU'}
                          value={line.sku}
                          onChange={e => editLine(i, 'sku', e.target.value)}
                        />
                      )}
                    </td>
                    {useCatalog && (
                      <td data-label="Khả dụng" className="doc-number">
                        {stock ? `${stock.available} ${stock.unit}` : '—'}
                      </td>
                    )}
                    <td data-label="Số lượng">
                      <input
                        type="number"
                        required
                        min="1"
                        step="1"
                        max="2147483647"
                        disabled={busy || inventoryLoading || emptyCatalog}
                        aria-label={'Số lượng dòng ' + (i + 1)}
                        aria-invalid={hasProblem}
                        value={line.quantity}
                        onChange={e => editLine(i, 'quantity', e.target.value)}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="doc-remove"
                        aria-label={'Xóa dòng ' + (i + 1)}
                        disabled={busy || inventoryLoading || lines.length === 1}
                        onClick={() => removeLine(i)}
                      >
                        Xóa
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <p className="muted">
          Gửi đề xuất chỉ lưu tồn khả dụng lúc lập và chưa giữ chỗ. Hàng chỉ được giữ khi quản lý phê duyệt.
        </p>
        <RequestError error={error} />

        <div className="request-actions">
          {onCancel && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>
              Hủy
            </button>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || inventoryLoading || emptyCatalog}
          >
            {busy ? 'Đang gửi đề xuất…' : inventoryLoading ? 'Đang tải tồn kho…' : 'Gửi đề xuất (BM02)'}
          </button>
        </div>
      </section>
    </form>
  )
}
