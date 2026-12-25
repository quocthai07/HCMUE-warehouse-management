// Chỉ dùng với PostgreSQL thử mới đã seed clean. Ca này tạo và duyệt chứng từ.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { WH_TEST_URL, WH_TEST_OUTPUT, Demo__Password } = process.env
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(WH_TEST_URL) || !WH_TEST_OUTPUT || !Demo__Password ||
    process.env.WH_TEST_CONFIRM !== 'clean') throw new Error('Cần môi trường clean cục bộ và thư mục lưu minh chứng.')
const output = name => path.join(WH_TEST_OUTPUT, name)
fs.mkdirSync(WH_TEST_OUTPUT, { recursive: true })
const route = (page, hash) => page.goto(WH_TEST_URL + '/#' + hash)
const button = (page, name) => page.getByRole('button', { name, exact: true }).first()
const click = (page, name) => button(page, name).click()
const fill = (page, name, value) => page.getByLabel(name).first().fill(value)
const see = (page, text) => page.locator('main').getByText(text).first().waitFor()
const shot = async (page, name) => {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: output(name + '.png'), fullPage: true, style: '.toast-region{visibility:hidden}' })
}
const api = (page, route) => page.evaluate(async endpoint => {
  const response = await fetch('/api' + endpoint, { headers: { Authorization: 'Bearer ' + sessionStorage.accessToken } })
  if (!response.ok) throw new Error(endpoint + ' HTTP ' + response.status)
  return response.json()
}, route)

async function write(page, name, expected) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(expected)),
    click(page, name),
  ])
  const doc = await response.json()
  assert.ok(response.ok(), response.status() + ' ' + doc.title)
  console.log(name, doc.code, doc.status, doc.version)
  return doc
}

async function stock(page, expected) {
  const inventory = await api(page, '/inventory')
  const cup = inventory.find(i => i.sku === 'LY-SU')
  assert.deepEqual([cup.onHand,cup.reserved,cup.available],expected)
  assert.equal(inventory.find(i => i.sku === 'SO-TAY').onHand,5)
  console.log('LY-SU',expected.join('/'))
}

async function checkAccountScreens(manager) {
  await manager.setViewportSize({ width: 390, height: 844 })
  await click(manager, 'Tài khoản của tôi')
  const dialog = manager.getByRole('dialog')
  await dialog.getByText('demo_quanly · Quản lý kho').waitFor()
  await dialog.getByRole('button', { name: 'Đổi mật khẩu' }).click()
  await click(manager, 'Hiện mật khẩu hiện tại')
  assert.equal(await manager.locator('.password-panel input[type=password]').count(), 2)
  await click(manager, 'Hủy')
  assert.equal(await manager.locator('.password-panel input[type=password]').count(), 3)

  await route(manager, 'users')
  await manager.locator('#profile-title').waitFor()
  await click(manager, 'Thêm người dùng')
  await dialog.getByLabel('Mật khẩu ban đầu').waitFor()
  const username = dialog.getByLabel('Tên đăng nhập')
  const role = dialog.getByLabel('Nhóm người dùng')
  assert.ok((await username.boundingBox()).y < (await role.boundingBox()).y)
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
  await manager.setViewportSize({ width: 1440, height: 1120 })
  assert.equal((await username.boundingBox()).y, (await role.boundingBox()).y)
  assert.ok(await dialog.evaluate(el => el.scrollHeight <= el.clientHeight))
  for (const [value, fields] of [['CLERK', ['Khu vực', 'Ca làm việc']], ['MANAGER', ['Cấp duyệt', 'Hạn mức duyệt']]]) {
    await role.selectOption(value)
    for (const label of fields) assert.ok(await dialog.getByLabel(label).evaluate(input => input.required))
  }
  await manager.keyboard.press('Escape')
  await manager.setViewportSize({ width: 390, height: 844 })
  await dialog.waitFor({ state: 'hidden' })
  await route(manager, 'permissions')
  const table = manager.locator('.permission-matrix .table-scroll')
  await table.waitFor()
  assert.ok(await table.evaluate(el => el.scrollWidth <= el.clientWidth))
  assert.equal(await table.locator('input:enabled').count(), 0)
  await manager.setViewportSize({ width: 1440, height: 1050 })

  await click(manager, 'Tìm kiếm nhanh')
  const results = dialog.getByRole('region', { name: 'Kết quả tìm nhanh' })
  await results.getByText(/LY-SU/).first().waitFor()
  assert.ok(await results.evaluate(el => {
    el.scrollTop = el.scrollHeight
    return el.scrollTop > 0 && el.closest('dialog').scrollTop === 0
  }))
  await dialog.getByRole('searchbox').fill('LY-SU')
  assert.equal(await results.evaluate(el => el.scrollTop), 0)
  await results.getByRole('button', { name: /LY-SU/ }).click()
  await manager.waitForURL('**/#inventory/sku-LY-SU')
  await dialog.waitFor({ state: 'hidden' })
}

async function openQueue(page, doc) {
  await route(page, 'approvals')
  await click(page,'Mở ' + doc.code)
  await see(page, 'Trở về hàng chờ')
}

async function checkReadyAlert(page, request) {
  // Người yêu cầu mở BM02 từ chuông, kể cả sau khi tải lại lịch sử. BM03 chỉ dành cho nhân viên kho.
  await route(page, 'inventory')
  const bell = page.locator('button.bell')
  const ready = page.getByRole('tabpanel').getByRole('button', { name: /sẵn sàng bàn giao/ })
  await bell.click()
  await ready.click()
  await page.waitForURL('**/#requests/' + request.id)
  await see(page, request.code)
  await page.reload()
  await bell.click()
  await page.getByRole('tab', { name: /Lịch sử thông báo/ }).click()
  assert.match(await ready.innerText(), /Đã đọc/)
  await ready.click()
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.waitForURL('**/#requests/' + request.id)
  await see(page, request.code)
}

async function print(page, code) {
  // Sao chép phần in ngay khi trình duyệt nhận lệnh, để lưu PDF sau khi React đóng bản xem trước.
  await page.evaluate(() => {
    window.print = () => {
      const paper = document.querySelector('.wh-paper, .print-issue')
      window.printCopy = paper?.cloneNode(true)
    }
  })
  await click(page, code === 'BM03' ? 'In phiếu' : 'In ' + code)
  await page.waitForFunction(() => window.printCopy)
  await page.evaluate(() => {
    if (!document.querySelector('.print-issue')) document.body.appendChild(window.printCopy)
  })
  await page.pdf({ path: output(code + '.pdf'), preferCSSPageSize: true })
  await page.evaluate(() => { window.printCopy.remove(); window.printCopy = null })
  console.log('PDF',code)
}

async function run() {
  const browser = await chromium.launch({ headless: true, ...(process.env.WH_BROWSER && { channel: process.env.WH_BROWSER }) })
  const errors = []
  const pages = []
  async function login(role) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, locale: 'vi-VN' })
    pages.push(page)
    page.setDefaultTimeout(8500)
    page.on('pageerror', err => errors.push(err.message))
    await page.goto(WH_TEST_URL)
    await page.locator('input').first().fill('demo_' + role)
    await page.locator('input[type=password]').fill(Demo__Password)
    await page.locator('input[type=password]').press('Enter')
    await page.locator('#main-content').waitFor()
    return page
  }
  try {
    const [r,c,m] = await Promise.all(['yeucau','thukho','quanly'].map(login))
    await checkAccountScreens(m)
    await stock(m,[10,0,10])
    for (const p of ['/requests','/issues','/receipts','/stocktakes']) assert.equal((await api(m,p)).length,0,'Cần DB clean')
    for (const [page,label] of [[r,'01-nguoi-yeu-cau'],[c,'02-thu-kho'],[m,'03-quan-ly']]) {
      await route(page,'inventory')
      await see(page,'LY-SU')
      const row = page.locator('tbody tr').filter({ hasText: 'LY-SU' })
      assert.deepEqual((await row.locator('td').allTextContents()).slice(4,7), ['10','0','10'])
      const campus = await page.locator('.sidebar .campus').boundingBox()
      const logout = await page.locator('.sidebar-foot button').boundingBox()
      assert.ok(campus && logout && campus.height > 0 && campus.y + campus.height <= logout.y + 1)
      assert.ok(logout.y + logout.height <= page.viewportSize().height)
      await shot(page,label)
    }
    await r.locator('input[name=search]').fill('khong-co-ma-nay')
    await click(r,'Tìm kiếm')
    await see(r,'Không tìm thấy mặt hàng')
    await route(r,'requests/new')
    await fill(r,'Bộ phận','Khoa Công nghệ thông tin')
    await fill(r,'Người nhận hàng','Nhóm WinNux')
    await fill(r,'Mục đích sử dụng','Quà giao lưu sinh viên')
    await r.getByLabel('Mặt hàng dòng 1').selectOption('LY-SU')
    await fill(r,'Số lượng dòng 1','7')
    const req = await write(r,'Gửi đề nghị','/requests')
    await openQueue(m,req)
    await write(m,'Duyệt đề xuất','/approve')
    await stock(m,[10,7,3])
    await route(m,'inventory/sku-LY-SU')
    await see(m,'Ly sứ HCMUE')
    await shot(m,'03b-giu-cho')
    await c.goto(WH_TEST_URL + '/#requests/' + req.id)
    await click(c,'Lập phiếu xuất')
    const issue = await write(c,'Trình duyệt','/issues')
    await openQueue(m,issue)
    await m.locator('main input[type=checkbox]').check()
    await write(m,'Duyệt phiếu xuất','/approve')
    await checkReadyAlert(r, req)
    await route(c,'issues/' + issue.id)
    await c.reload()
    await fill(c,'Tình trạng hàng khi giao','Đủ 7 ly, nguyên vẹn')
    for (const box of await c.locator('main input[type=checkbox]').all()) await box.check()
    const departure = c.getByLabel('Thời điểm rời kho *', { exact: true })
    assert.equal(await departure.getAttribute('step'), '1')
    const input = await departure.inputValue()
    const handedOver = await write(c,'Xác nhận hoàn tất','/complete')
    const local = new Date(handedOver.leftAt).toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).replace(' ', 'T')
    assert.equal(local, input.length === 16 ? input + ':00' : input)
    await stock(c,[3,0,3])
    for (const page of [m,c,r]) {
      await route(page,'inventory/sku-LY-SU')
      await page.reload()
      const row = page.locator('tbody tr').filter({ hasText: 'LY-SU' })
      await row.waitFor()
      assert.equal((await row.innerText()).includes('Tồn thấp'),page !== r)
    }
    await shot(c,'03c-canh-bao-ton')
    if (!(await api(c,'/suppliers')).length) {
      await route(c,'suppliers')
      await click(c,'Thêm nhà cung cấp')
      await fill(c,'Tên nhà cung cấp *','Gốm sứ Minh An')
      await fill(c,'Người liên hệ *','Bộ phận giao hàng')
      await c.locator('form.request-info button[type=submit]').click()
      await see(c,'Gốm sứ Minh An')
    }
    await route(c,'receipts/new')
    await c.getByLabel('Nhà cung cấp *').selectOption({ index: 1 })
    await fill(c,'Người giao *','Nhà cung cấp mẫu')
    await fill(c,'Số chứng từ giao','PGH-WINNUX')
    await fill(c,'Vị trí cách ly','Kệ B')
    await c.getByLabel('Mặt hàng dòng 1').selectOption('LY-SU')
    for (const [label,value] of [['Theo CT','5'],['Thực nhận','5'],['Đạt chuẩn','4'],['Lỗi/hỏng','1']]) await fill(c,label + ' dòng 1',value)
    await fill(c,'Lý do chênh lệch','Một ly bị mẻ')
    const receipt = await write(c,'Trình duyệt','/receipts')
    await openQueue(m,receipt)
    await write(m,'Duyệt nhập kho','/approve')
    await stock(c,[7,0,7])
    await route(c,'stocktake')
    await click(c,'Lập biên bản')
    await fill(c,'Thành phần tham gia','Thủ kho và tổ kiểm kê')
    const count = await write(c,'Mở đợt kiểm kê','/stocktakes')
    const countRow = c.locator('.wh-count tbody tr').filter({ hasText: 'LY-SU' })
    await countRow.getByRole('cell', { name: 'LY-SU', exact: true }).waitFor()
    assert.ok(await countRow.locator('td').nth(1).innerText())
    await fill(c,'Thực đếm LY-SU','0')
    await click(c,'Lưu nháp')
    await c.reload()
    await c.getByLabel('Thực đếm LY-SU').waitFor()
    assert.equal(await c.getByLabel('Thực đếm LY-SU').inputValue(),'0')
    assert.equal(await c.getByLabel('Thực đếm SO-TAY').inputValue(),'')
    for (const round of [1,2]) {
      await fill(c,'Thực đếm LY-SU','6')
      await fill(c,'Thực đếm SO-TAY','5')
      await fill(c,'Lý do LY-SU','Thiếu một ly tại kệ A')
      await fill(c,'Đề xuất xử lý','Điều chỉnh giảm một ly sau kiểm đếm.')
      const fullCount = c.getByRole('checkbox', { name: 'Đã đếm đủ mọi vị trí LY-SU' })
      const submit = button(c,'Gửi đề nghị điều chỉnh')
      assert.equal(await fullCount.isChecked(),false)
      assert.equal(await submit.isDisabled(),true)
      if (round === 1) {
        await c.setViewportSize({ width: 390, height: 844 })
        assert.equal(await fullCount.evaluate(el => {
          const cell = el.closest('td').getBoundingClientRect()
          const box = el.getBoundingClientRect()
          return box.bottom <= cell.bottom && box.top >= cell.top && document.documentElement.scrollWidth === 390
        }),true)
        await fullCount.check()
        await c.setViewportSize({ width: 1440, height: 1050 })
      } else await fullCount.check()
      await fill(c,'Thực đếm LY-SU','4')
      assert.equal(await fullCount.isChecked(),false)
      await fill(c,'Thực đếm LY-SU','6')
      await fullCount.check()
      assert.equal(await submit.isEnabled(),true)
      await shot(c,'04-kiem-ke')
      const pending = await write(c,'Gửi đề nghị điều chỉnh','/submit')
      assert.equal(pending.roundNumber, round)
      assert.equal(pending.lines.find(l => l.sku === 'LY-SU').allLocationsCounted,true)
      assert.equal(pending.lines.find(l => l.sku === 'SO-TAY').allLocationsCounted ?? null,null)
      assert.equal(pending.status,'PENDING')
      await stock(c,[7,0,7])
      await route(m,'approvals')
      await m.locator('select[name=type]').selectOption('STOCKTAKE')
      await click(m,'Lọc')
      await button(m,'Mở '+count.code).waitFor()
      await shot(m,'05-hang-cho')
      await click(m,'Mở '+count.code)
      await see(m,'Đã đếm đủ mọi vị trí')
      if (round === 1) {
        await click(m,'Trả bổ sung')
        await m.locator('textarea[name=reason]').fill('Đề nghị kiểm tra lại kệ A')
        await write(m,'Xác nhận trả bổ sung','/request-info')
        await c.reload()
        await click(c,'Đếm lại')
        await c.locator('textarea[name=reason]').fill('Đối chiếu lại với thủ kho')
        await write(c,'Xác nhận mở vòng đếm lại','/recount')
      }
    }
    await click(m,'Duyệt điều chỉnh')
    const applied = await write(m,'Xác nhận duyệt điều chỉnh','/approve')
    assert.equal(applied.status,'APPROVED')
    await stock(m,[6,0,6])
    await see(m,'Vòng 1 ·')
    await shot(m,'06-lich-su')
    await click(m,'Trở về hàng chờ')
    assert.equal(await m.locator('select[name=type]').inputValue(),'STOCKTAKE')
    await route(m,'reports')
    await see(m,'LY-SU')
    const result = await m.locator('tbody tr').filter({ hasText:'LY-SU' }).locator('td').allTextContents()
    assert.deepEqual(result.slice(2,7),['10','4','7','-1','6'])
    await fill(m,'Nhận xét','Đã đối chiếu số dư và biên bản kiểm kê.')
    for (const [label,ext] of [['Xuất CSV','csv'],['Xuất Excel','xlsx']]) {
      const [dl] = await Promise.all([m.waitForEvent('download'),click(m,label)])
      assert.match(dl.suggestedFilename(),/^BM06-BC-\d+\.(csv|xlsx)$/)
      await dl.saveAs(output(dl.suggestedFilename()))
      console.log('Xuất',dl.suggestedFilename(),ext)
    }
    await print(m,'BM06')
    await click(m,'Biến động LY-SU')
    await see(m,count.code)
    await shot(m,'07-bao-cao')
    await click(m,count.code)
    await see(m,'Trở về báo cáo')
    await print(m,'BM05')
    await click(m,'Trở về báo cáo')
    await see(m,count.code)
    await route(m,'receipts/'+receipt.id)
    await print(m,'BM04')
    await route(m,'issues/'+issue.id)
    await print(m,'BM03')
    await route(r,'requests/'+req.id)
    await print(r,'BM02')
    await route(m,'catalog')
    const row = m.locator('tbody tr').filter({hasText:'LY-SU'}).first()
    await row.getByText('Sửa',{exact:true}).click()
    await see(m,'Cập nhật mặt hàng')
    assert.ok(await m.getByLabel('Mã SKU').first().isDisabled())
    await fill(m,'Quy cách','Hộp một ly')
    await click(m,'Lưu thay đổi')
    await click(m,'Xác nhận lưu')
    await m.getByRole('dialog').getByText('Vui lòng nhập lý do.').waitFor()
    await fill(m,'Lý do sửa','Ghi bổ sung thông tin đóng gói')
    await click(m,'Xác nhận lưu')
    await button(m,'In BM01').waitFor()
    await row.getByText('Lịch sử / In').click()
    await print(m,'BM01')
    // Ba ngữ cảnh độc lập không dùng chung BroadcastChannel. Chờ nhịp đọc chuông thông báo.
    await c.locator('main').getByText('Đã cập nhật tồn').first().waitFor({timeout:20000})
    await c.setViewportSize({width:390,height:844})
    await shot(c,'08-mobile')
    assert.equal(await c.evaluate(() => document.documentElement.scrollWidth),390)
    for (const page of [c,r]) {
      for (const key of ['reports','approvals','audit']) {
        await route(page,key)
        await see(page,'Tổng quan')
      }
    }
    assert.deepEqual(errors,[])
  } catch (error) {
    for (const page of pages) {
      console.log('Màn hình khi lỗi',page.url())
    }
    console.log(errors)
    throw error
  } finally { await browser.close() }
}
run().catch(err => { console.error(err.message.slice(0,480)); process.exitCode = 1 })
