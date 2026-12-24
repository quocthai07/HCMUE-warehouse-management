import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluateLines, locationStatus } from '../src/features/stocktake/countSheet.js'
import { balanced, safeName, reportRoute } from '../src/features/reports/reportFormat.js'
import { auditQuery } from '../src/features/admin/adminApi.js'
import { buildEventAlerts, filterVisibleAlerts } from '../src/notifications.js'

const evaluate = (count, proposed, reason, held = 0, allLocationsCounted) => evaluateLines(
  [{ sku: 'LY', bookQuantity: 7 }], { LY: { count, proposed, reason, allLocationsCounted } }, new Map([['LY',held]]))[0]

test('BM05 không đổi tồn khi khớp, không coi chuỗi rỗng hay số quá lớn là số đếm', () => {
  assert.equal(evaluate('7','2').proposedQuantity,7)
  assert.equal(evaluate('0','0','Đã hết').difference,-7)
  for (const s of ['',' ', '-1','1.5','1e2','2147483648']) assert.ok(evaluate(s,s).problem)
})
test('BM05 chênh lệch cần đề xuất và lý do, không được giảm dưới số giữ chỗ', () => {
  assert.ok(evaluate('6','6','  ').problem)
  assert.ok(evaluate('6','','Thiếu').problem)
  assert.ok(evaluate('6','6','Thiếu',7).problem)
  assert.equal(evaluate('6','7','Đã tìm lại một ly',7,true).problem,'')
})
test('D04 · từng SKU lệch phải có xác nhận riêng, kể cả khi đếm 0', () => {
  for (const value of [undefined, false, 'true']) {
    assert.match(evaluate('0','0','Chỉ đếm kệ A',0,value).problem,/mọi vị trí/)
  }
  const rows = evaluateLines([{ sku: 'A', bookQuantity: 10 }, { sku: 'B', bookQuantity: 8 }], {
    A: { count: '0', proposed: '0', reason: 'Đã hết', allLocationsCounted: true },
    B: { count: '4', proposed: '4', reason: 'Mới đếm một kệ' },
  }, new Map([['A',0],['B',0]]))
  assert.equal(rows[0].problem,'')
  assert.match(locationStatus(rows[0]),/Đã đếm đủ/)
  assert.match(rows[1].problem,/mọi vị trí/)
  assert.match(locationStatus({ difference: -1 }),/Chưa có xác nhận/)
  assert.equal(locationStatus(evaluate('7','7','',0,true)),'')
  assert.equal(evaluate('7','7','').problem,'')
})
test('BM06 đối chiếu cả từng SKU lẫn tổng, tách riêng tồn đang giữ', () => {
  const line = { opening: 10, received: 4, issued: 7, adjustment: -1, closing: 6, currentReserved: 1 }
  const totals = { ...line, itemCount: 1 }
  assert.ok(balanced({ lines: [line], totals }))
  assert.equal(balanced({ lines: [line], totals: { ...totals, received: 5 } }),false)
  assert.equal(balanced({ lines: [{ ...line, closing: 5 }], totals: { ...totals, closing: 5 } }),false)
})
test('BM06 không biến phạm vi toàn kho thành mã SKU null khi mở chứng từ nguồn', () => {
  const hash = reportRoute({ from: '2026-12-20', sku: null, line: 'LY-SU' })
  const params = new URLSearchParams(hash.split('?')[1])
  assert.equal(params.get('sku'),'')
  assert.equal(params.get('line'),'LY-SU')
  assert.equal(params.get('from'),'2026-12-20')
})
test('Chỉ giữ tên file BM06 theo mã phát hành và định dạng đã chọn', () => {
  assert.equal(safeName('BM06-BC-0023.xlsx','xlsx'),'BM06-BC-0023.xlsx')
  assert.equal(safeName('BM06-BC-0001.csv','xlsx'),'BM06.xlsx')
  assert.equal(safeName('../abc.csv','csv'),'BM06.csv')
})
test('T48 · sự kiện kiểm kê có thể mở lại theo đúng quyền, không lẫn lịch sử khi đổi vai trò', () => {
  const events = [{ id: 2, entityType: 'STOCKTAKE', entityId: 9, action: 'RECOUNT', occurredAt: '2026-12-24T03:00:00Z' }]
  const [alert] = buildEventAlerts(events,'MANAGER')
  assert.equal(alert.page,'stocktake')
  assert.equal(alert.code,'KK-0009')
  assert.equal(filterVisibleAlerts({events},{role:'MANAGER',id:1})(alert),true)
  assert.equal(filterVisibleAlerts({events},{role:'REQUESTER',id:1})(alert),false)
  assert.deepEqual(buildEventAlerts(events,'REQUESTER'),[])
  assert.deepEqual(auditQuery({entityKey:'KK-0009'}),{ entityKey:'9',entityType:'STOCKTAKE' })
})
