// End-to-end walkthrough of every flow on a 390px phone screen.
// The Supabase backend is replaced by a small in-memory fake, so this checks the
// screens, buttons and WhatsApp links. The database rules themselves are checked
// separately against real Postgres (npm run test:db).
const { chromium } = require('playwright')
const fs = require('fs')
const base = process.argv[2] || 'http://localhost:4173'
const out = process.argv[3] || '/tmp/walk'
fs.mkdirSync(out, { recursive: true })

const results = []
const check = (cond, label, detail = '') => { results.push({ ok: !!cond, label, detail }); }

// ---------- in-memory backend ----------
const now = Date.now()
const ago = (d, h = 0) => new Date(now - d * 864e5 - h * 36e5).toISOString()
let seq = 100
let lastOrderId = null
const db = { shop: null, customers: [], orders: [], notes: [] }
function seed() {
  db.shop = { id: 's1', name: 'Hostel Laundry (Demo)', is_demo: true }
  db.customers = [
    { id: 'c1', name: 'Aarav Sharma', room: 'A-112', phone: '9810000001', created_at: ago(30) },
    { id: 'c2', name: 'Priya Verma', room: 'B-204', phone: '9810000002', created_at: ago(30) },
    { id: 'c3', name: 'Rohan Gupta', room: 'A-118', phone: '9810000003', created_at: ago(30) },
  ]
  const mk = (tag, d, status, cust) => ({
    id: 'o' + tag, tag, status, expected_date: null, created_at: ago(d, 2), sent_at: ago(d, 2),
    ready_at: status !== 'received' ? ago(d - 1 < 0 ? 0 : d - 1) : null, collected_at: null, returned_count: null,
    mismatch: false, receipt_code: 'code' + tag, customer_ack: null, customer_ack_note: null, customer_ack_at: null,
    customer_id: cust, items: [{ kind: 'shirt', qty: 3, damaged: 0 }, { kind: 'pant', qty: 2, damaged: 0 }],
    photos: [{ url: '/demo/bundle-1.svg', kind: 'bundle' }],
  })
  db.orders = [mk(11, 0, 'received', 'c1'), mk(12, 0, 'received', 'c2'), mk(13, 1, 'received', 'c3'), mk(14, 5, 'ready', 'c1')]
}
const view = (o) => ({ ...o, customer: db.customers.find((c) => c.id === o.customer_id), notes: db.notes.filter((n) => n.order_id === o.id) })
const count = (o) => o.items.reduce((s, i) => s + i.qty, 0)

async function handle(route) {
  const req = route.request()
  const u = new URL(req.url())
  const p = u.pathname
  const body = req.postData() ? (() => { try { return JSON.parse(req.postData()) } catch { return null } })() : null
  const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) })
  const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object')

  if (p.startsWith('/auth/v1/signup')) {
    return json({ access_token: fakeJwt(), token_type: 'bearer', expires_in: 3600, expires_at: 4e9, refresh_token: 'r', user: { id: 'u1', aud: 'authenticated', role: 'authenticated', is_anonymous: true } })
  }
  if (p.startsWith('/auth/v1/')) return json({ id: 'u1', aud: 'authenticated', role: 'authenticated' })
  if (p.startsWith('/storage/v1/object/public/')) return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: fs.readFileSync(__dirname + '/../public/demo/bundle-3.svg') })
  if (p.startsWith('/storage/v1/object/photos/')) return json({ Key: 'photos/' + p.split('/photos/')[1] })
  if (p === '/rest/v1/rpc/seed_demo_shop') { seed(); return json('s1') }
  if (p === '/rest/v1/rpc/create_order') {
    const id = 'o' + ++seq
    const o = { id, tag: body.p_tag, status: 'received', expected_date: body.p_expected, created_at: new Date().toISOString(), sent_at: new Date().toISOString(), ready_at: null, collected_at: null, returned_count: null, mismatch: false, receipt_code: 'code' + id, customer_ack: null, customer_ack_note: null, customer_ack_at: null, customer_id: body.p_customer_id, items: body.p_items, photos: body.p_photos }
    db.orders.unshift(o)
    lastOrderId = id
    return json(o)
  }
  if (p === '/rest/v1/rpc/get_receipt') {
    const o = db.orders.find((x) => x.receipt_code === body.p_code)
    if (!o) return json(null)
    const c = db.customers.find((x) => x.id === o.customer_id)
    return json({ shop: db.shop.name, is_demo: true, tag: o.tag, status: o.status, expected_date: o.expected_date, created_at: o.created_at, ready_at: o.ready_at, collected_at: o.collected_at, returned_count: o.returned_count, customer_first_name: c.name.split(' ')[0], customer_ack: o.customer_ack, customer_ack_note: o.customer_ack_note, customer_ack_at: o.customer_ack_at, items: o.items, photos: o.photos, notes: [] })
  }
  if (p === '/rest/v1/rpc/ack_receipt') {
    const o = db.orders.find((x) => x.receipt_code === body.p_code)
    if (!o || o.customer_ack) return json(false)
    Object.assign(o, { customer_ack: body.p_ack, customer_ack_note: body.p_note || null, customer_ack_at: new Date().toISOString() })
    return json(true)
  }
  if (p === '/rest/v1/shops') {
    if (req.method() === 'POST') { db.shop = { id: 's1', name: body.name, is_demo: false }; return json(null, 201) }
    return json(single ? db.shop : [db.shop].filter(Boolean))
  }
  if (p === '/rest/v1/customers') {
    if (req.method() === 'POST') {
      const c = { id: 'c' + ++seq, ...body, created_at: new Date().toISOString() }
      if (db.customers.some((x) => x.phone === c.phone)) return json({ message: 'duplicate key value violates unique constraint "customers_phone_per_shop"' }, 409)
      db.customers.push(c)
      return json(single ? c : [c], 201)
    }
    return json(db.customers)
  }
  if (p === '/rest/v1/order_notes') {
    db.notes.push({ id: 'n' + ++seq, order_id: body.order_id, body: body.body, created_at: new Date().toISOString() })
    return json(null, 201)
  }
  if (p === '/rest/v1/orders') {
    const idEq = u.searchParams.get('id')?.replace('eq.', '')
    if (req.method() === 'PATCH') {
      const o = db.orders.find((x) => x.id === idEq)
      if (body.status === 'ready' && o.status === 'received') { o.status = 'ready'; o.ready_at = new Date().toISOString() }
      if (body.status === 'collected') { o.status = 'collected'; o.collected_at = new Date().toISOString(); o.returned_count = body.returned_count; o.mismatch = body.returned_count !== count(o) }
      return json(null, 204)
    }
    if (u.searchParams.get('select') === 'tag') return json(db.orders.filter((o) => o.status !== 'collected').map((o) => ({ tag: o.tag })))
    if (idEq) { const o = db.orders.find((x) => x.id === idEq); return o ? json(view(o)) : json({ message: 'not found' }, 406) }
    return json(db.orders.map(view))
  }
  return json([])
}
function fakeJwt() {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${b({ alg: 'HS256' })}.${b({ sub: 'u1', exp: 4e9, role: 'authenticated' })}.sig`
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

;(async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, permissions: ['clipboard-read', 'clipboard-write'] })
  await ctx.route('https://x.supabase.co/**', handle)
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const shot = (n) => page.screenshot({ path: `${out}/${n}.png`, fullPage: true })
  const waHref = async (loc) => decodeURIComponent((await loc.getAttribute('href')) || '')

  // 1. Login -> demo
  await page.goto(base + '/login')
  await page.getByRole('button', { name: 'Try as demo launderer' }).click()
  await page.waitForURL(base + '/')
  await page.getByText('Ready to collect').waitFor()
  check(true, 'Demo button signs in and opens a sample shop')
  check(await page.getByText('Try it in 1 minute').isVisible(), 'Demo shows the 1-minute guide for evaluators')
  await shot('01-home')

  // 2. New order
  await page.getByRole('link', { name: 'New order' }).click()
  await page.getByText('Recent customers').waitFor()
  check(await page.getByRole('button', { name: /Aarav Sharma/ }).isVisible(), 'Empty customer search shows recent customers')
  const send = page.getByRole('button', { name: /Save & send receipt/ })
  check(await send.isDisabled(), 'Send button is off until customer, item and photo are added')
  check(await page.getByText('Needs: customer, at least 1 item, bundle photo').isVisible(), 'Tells the launderer what is missing')
  check((await page.locator('.big-num').first().textContent()) === '#1', 'Tag is pre-filled with the lowest free number (#1)')
  await page.getByRole('button', { name: '+ Add new customer' }).click()
  await page.getByPlaceholder('Name').fill('Meera Iyer')
  await page.getByPlaceholder('Room').fill('C-310')
  await page.getByPlaceholder('Phone number').fill('12345')
  check(await page.getByText('10-digit mobile number').isVisible(), 'Invalid phone shows a hint')
  check(await page.getByRole('button', { name: 'Save', exact: true }).isDisabled(), 'Cannot save a customer with an invalid phone')
  await page.getByPlaceholder('Phone number').fill('98765 43210')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Meera Iyer').waitFor()
  await page.getByRole('button', { name: 'Shirt +' }).click()
  await page.getByRole('button', { name: 'Shirt +' }).click()
  await page.getByRole('button', { name: 'Shirt +' }).click()
  await page.getByRole('button', { name: 'Pant +' }).click()
  await page.getByRole('button', { name: 'Pant +' }).click()
  check(await page.getByText('5 items').isVisible(), 'Item counts add up (3 shirts + 2 pants = 5)')
  await page.locator('input[type=file]').first().setInputFiles({ name: 'bundle.png', mimeType: 'image/png', buffer: PNG })
  await page.getByRole('button', { name: /Already damaged/ }).click()
  await page.getByRole('button', { name: 'Shirt damaged +' }).click()
  check(await page.getByText('Close-up photo').isVisible(), 'Marking damage offers a close-up photo')
  await page.getByRole('button', { name: '2 days' }).click()
  check(await send.isEnabled(), 'Send button turns on once everything is there')
  await shot('02-new-order-filled')
  const t0 = Date.now()
  await send.click()
  await page.getByText('Receipt sent').waitFor()
  check(Date.now() - t0 < 5000, 'Sending finishes quickly', `${Date.now() - t0} ms with fake backend`)
  const wa1 = page.getByRole('link', { name: /Open WhatsApp/ })
  const href1 = await waHref(wa1)
  check(href1.startsWith('https://wa.me/919876543210?text='), 'Receipt WhatsApp goes to the customer number with +91', href1.slice(0, 40))
  check(/Hi Meera, Hostel Laundry \(Demo\) received your clothes: tag 1, 5 items\. Expected: .+\. Check the photo and count here: http.+\/r\/code/.test(href1), 'Receipt message has name, tag, count, date and link', href1.split('text=')[1])
  check(await page.getByText('Message that will be sent').isVisible(), 'Message preview is shown before opening WhatsApp')
  await page.getByRole('button', { name: 'Copy receipt link' }).click()
  check(await page.getByRole('button', { name: /Copied/ }).isVisible(), 'Copy link confirms it was copied')
  const receiptLink = href1.match(/(http\S+\/r\/\S+)$/)[1]
  await shot('03-sent')

  // 3. Detail -> ready -> hand over with mismatch
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByText('Locked record').waitFor()
  check(await page.getByText('Shirt × 3').isVisible() && await page.getByText('1 damaged').isVisible(), 'Order shows items and damage')
  await page.getByRole('button', { name: 'Mark ready' }).click()
  const wa2 = page.getByRole('link', { name: /Send ready message/ })
  await wa2.waitFor()
  const href2 = await waHref(wa2)
  check(href2 === 'https://wa.me/919876543210?text=Hi Meera, your clothes (tag 1, 5 items) are ready for pickup at Hostel Laundry (Demo).', 'Ready message is correct', href2)
  await shot('04-ready')
  await page.getByRole('button', { name: 'Hand over' }).click()
  await page.getByText('How many items are you handing back?').waitFor()
  await page.getByRole('dialog').getByRole('button', { name: '−' }).click()
  check(await page.getByRole('dialog').getByText('Count mismatch: 4/5').isVisible(), 'Handing back fewer items warns before confirming')
  await shot('05-handover')
  await page.getByRole('button', { name: 'Confirm hand over' }).click()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  check(await page.getByText('4 returned').waitFor({ timeout: 4000 }).then(() => true, () => false), 'Timeline records the returned count')
  check(await page.getByText('Count mismatch: 4/5').isVisible(), 'Order is flagged as a count mismatch')
  await shot('05b-after-handover')
  await page.getByPlaceholder('Add a correction note').fill('Customer says 1 pant missing. Checking the line.')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Checking the line.').waitFor()
  check(true, 'Correction note is added and shown')

  // 4. Bulk mark ready + send queue
  await page.goto(base + '/orders?f=received')
  await page.getByRole('button', { name: 'Select' }).click()
  await page.getByRole('button', { name: /Aarav Sharma/ }).click()
  await page.getByRole('button', { name: /Priya Verma/ }).click()
  await page.getByRole('button', { name: 'Mark 2 ready' }).click()
  await page.getByRole('dialog', { name: 'Send ready messages' }).waitFor()
  const qLinks = page.getByRole('dialog').getByRole('link')
  check((await qLinks.count()) === 2, 'Bulk ready opens a queue with one WhatsApp message per order')
  const qh = decodeURIComponent(await qLinks.first().getAttribute('href'))
  check(qh.startsWith('https://wa.me/?text=Hi '), 'Demo customers never get a real message (no number in link)', qh.slice(0, 40))
  await shot('06-send-queue')
  await page.getByRole('button', { name: 'Done' }).click()
  check(db.orders.filter((o) => o.status === 'ready').length === 3, 'Both selected orders are now ready')

  // 5. Overdue reminder
  await page.goto(base + '/orders/o14')
  const rem = page.getByRole('link', { name: /Send reminder/ })
  await rem.waitFor()
  check((await waHref(rem)).includes('have been ready at Hostel Laundry (Demo) for 4 days'), 'Order ready for days gets a reminder message')

  // 6. Search by tag
  await page.goto(base + '/search')
  await page.getByRole('searchbox').fill('#13')
  await page.getByText('Rohan Gupta').waitFor()
  check((await page.locator('main, body').getByRole('button').filter({ hasText: /Tag/ }).count()) === 1, 'Search by tag finds exactly that order')
  await page.getByRole('searchbox').fill('999')
  check(await page.getByText('No order with that tag or name.').isVisible(), 'Unknown tag says nothing was found')

  // 7. Customer receipt page (no login)
  const rp = await ctx.newPage()
  await rp.goto(receiptLink.replace(/^https?:\/\/[^/]+/, base))
  await rp.getByText('Laundry receipt from').waitFor()
  check(await rp.getByText('#1', { exact: true }).isVisible(), 'Receipt opens from the link and shows the tag')
  check(await rp.getByText('1 already damaged').isVisible(), 'Receipt shows damage noted at drop-off')
  check(await rp.getByText('4 of 5 items returned.').isVisible(), 'Receipt shows the pickup count')
  await rp.getByRole('button', { name: "Something's wrong" }).click()
  await rp.getByRole('textbox').fill('I gave 3 pants, not 2.')
  await rp.getByRole('button', { name: 'Send' }).click()
  await rp.getByText('You reported a problem').waitFor()
  check(await rp.getByText('“I gave 3 pants, not 2.”').isVisible(), 'Customer can report a problem with a note')
  check(await rp.getByRole('button', { name: 'Looks right' }).count() === 0, 'Customer cannot answer twice')
  await rp.screenshot({ path: `${out}/07-receipt.png`, fullPage: true })
  await page.goto(base + '/orders/' + lastOrderId)
  await page.getByText('Customer said').waitFor()
  check(await page.getByText('Something is wrong').isVisible(), 'Launderer sees the customer report on the order')

  // 8. Hindi
  await page.goto(base + '/new')
  await page.getByRole('button', { name: 'हिं' }).click().catch(() => {})
  await page.goto(base + '/shop')
  await page.getByRole('button', { name: 'हिं' }).click()
  await page.goto(base + '/new')
  check(await page.getByText('गठरी की फ़ोटो *').isVisible() && await page.getByText('शर्ट').isVisible(), 'New order screen switches to Hindi')
  await shot('08-new-order-hindi')

  // 9. Width
  await page.setViewportSize({ width: 360, height: 780 })
  for (const path of ['/', '/new', '/orders', '/orders/o14', '/search', '/shop']) {
    await page.goto(base + path); await page.waitForTimeout(300)
    const w = await page.evaluate(() => document.documentElement.scrollWidth)
    check(w <= 360, `No sideways scroll at 360px: ${path}`, `${w}px`)
  }
  const small = await page.evaluate(() => [...document.querySelectorAll('button, a')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 36 || r.width < 36) }).map((e) => e.textContent.trim() || e.getAttribute('aria-label')))
  check(small.length === 0, 'Tap targets are at least 36px', small.join(', '))

  check(errors.length === 0, 'No JavaScript errors on any screen', errors.join(' | '))
  await browser.close()

  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.label}${r.detail && !r.ok ? '  -> ' + r.detail : ''}`)
  console.log(`\n${results.filter((r) => r.ok).length} passed, ${results.filter((r) => !r.ok).length} failed`)
})().catch((e) => { console.error('WALKTHROUGH STOPPED:', e.message); for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.label}`); process.exit(1) })
