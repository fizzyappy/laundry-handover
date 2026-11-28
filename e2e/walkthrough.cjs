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
    order_no: tag + 90, pickup_ack: null, pickup_ack_note: null, pickup_ack_at: null, issue_resolved_at: null,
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
    const o = { id, tag: body.p_tag, status: 'received', expected_date: body.p_expected, created_at: new Date().toISOString(), sent_at: new Date().toISOString(), ready_at: null, collected_at: null, returned_count: null, mismatch: false, receipt_code: 'code' + id, customer_ack: null, customer_ack_note: null, customer_ack_at: null, order_no: Math.max(...db.orders.map((x) => x.order_no)) + 1, pickup_ack: null, pickup_ack_note: null, pickup_ack_at: null, issue_resolved_at: null, customer_id: body.p_customer_id, items: body.p_items, photos: body.p_photos }
    db.orders.unshift(o)
    lastOrderId = id
    return json(o)
  }
  if (p === '/rest/v1/rpc/get_receipt') {
    const o = db.orders.find((x) => x.receipt_code === body.p_code)
    if (!o) return json(null)
    const c = db.customers.find((x) => x.id === o.customer_id)
    return json({ shop: db.shop.name, is_demo: true, order_no: o.order_no, pickup_ack: o.pickup_ack, pickup_ack_note: o.pickup_ack_note, pickup_ack_at: o.pickup_ack_at, issue_resolved_at: o.issue_resolved_at, status: o.status, expected_date: o.expected_date, created_at: o.created_at, ready_at: o.ready_at, collected_at: o.collected_at, returned_count: o.returned_count, customer_first_name: c.name.split(' ')[0], customer_ack: o.customer_ack, customer_ack_note: o.customer_ack_note, customer_ack_at: o.customer_ack_at, items: o.items, photos: o.photos, notes: db.notes.filter((n) => n.order_id === o.id).map(({ body, created_at }) => ({ body, created_at })) })
  }
  if (p === '/rest/v1/rpc/ack_receipt') {
    const o = db.orders.find((x) => x.receipt_code === body.p_code)
    if (!o || o.customer_ack) return json(false)
    Object.assign(o, { customer_ack: body.p_ack, customer_ack_note: body.p_note || null, customer_ack_at: new Date().toISOString() })
    return json(true)
  }
  if (p === '/rest/v1/rpc/ack_pickup') {
    const o = db.orders.find((x) => x.receipt_code === body.p_code)
    if (!o || o.status !== 'collected' || o.pickup_ack) return json(false)
    Object.assign(o, { pickup_ack: body.p_ack, pickup_ack_note: body.p_note || null, pickup_ack_at: new Date().toISOString() })
    if (body.p_ack === 'issue') o.issue_resolved_at = null
    return json(true)
  }
  if (p === '/rest/v1/rpc/resolve_issue') {
    const o = db.orders.find((x) => x.id === body.p_order)
    db.notes.push({ id: 'n' + ++seq, order_id: o.id, body: body.p_note, created_at: new Date().toISOString() })
    o.issue_resolved_at = new Date().toISOString()
    return json(o)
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
  await shot('01-home'); await page.waitForTimeout(900); await page.screenshot({ path: `${out}/01-home-view.png` })

  // 2. New order
  await page.getByRole('link', { name: 'New order' }).click()
  await page.getByText('Recent customers').waitFor()
  check(await page.getByRole('button', { name: /Aarav Sharma/ }).isVisible(), 'Empty customer search shows recent customers')
  const send = page.getByRole('button', { name: /Save & send receipt/ })
  check(await send.isDisabled(), 'Send button is off until customer, item and photo are added')
  check(await page.getByText('Needs: customer, at least 1 item, bundle photo').isVisible(), 'Tells the launderer what is missing')
  check(await page.getByText('Tag', { exact: true }).count() === 0, 'No tag to pick: the order number is given automatically')
  await page.getByRole('button', { name: '+ Add new customer' }).click()
  check(await page.getByPlaceholder('Name *').isVisible() && await page.getByPlaceholder('Phone number *').isVisible() && await page.getByPlaceholder('Room (optional)').isVisible(), 'Required fields have a star, room says optional')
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
  await page.getByText('1/3').waitFor()
  await page.locator('input[type=file]').first().setInputFiles({ name: 'bundle2.png', mimeType: 'image/png', buffer: PNG })
  await page.locator('input[type=file]').first().setInputFiles({ name: 'bundle3.png', mimeType: 'image/png', buffer: PNG })
  await page.getByText('3/3').waitFor()
  check(await page.getByRole('button', { name: 'Add photo' }).count() === 0, 'Bundle photos stop at 3')
  await page.getByRole('button', { name: 'Remove photo 3' }).click()
  check(await page.getByText('2/3').isVisible(), 'A bundle photo can be removed before sending')
  await page.getByRole('button', { name: /Already damaged/ }).click()
  await page.getByRole('button', { name: 'Shirt damaged +' }).click()
  check(await page.getByText('Close-up photo').isVisible(), 'Marking damage offers a close-up photo')
  await page.locator('input[type=file]').nth(1).setInputFiles({ name: 'tear.png', mimeType: 'image/png', buffer: PNG })
  check(await page.getByPlaceholder('Room (optional)').count() === 0, 'Customer form closed after saving')
  await page.getByRole('button', { name: 'Pick date' }).click()
  check(await send.isDisabled(), 'Custom ready-by needs a date before sending')
  const pick = new Date(Date.now() + 5 * 864e5)
  const pickIso = `${pick.getFullYear()}-${String(pick.getMonth() + 1).padStart(2, '0')}-${String(pick.getDate()).padStart(2, '0')}`
  await page.getByLabel('Pick date', { exact: true }).and(page.locator('input')).fill(pickIso)
  const pickLabel = pick.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
  check(await send.isEnabled(), 'Send button turns on once everything is there (custom date picked)')
  await shot('02-new-order-filled')
  const t0 = Date.now()
  await send.click()
  await page.getByText('Receipt sent').waitFor()
  check(Date.now() - t0 < 5000, 'Sending finishes quickly', `${Date.now() - t0} ms with fake backend`)
  const wa1 = page.getByRole('link', { name: /Open WhatsApp/ })
  const href1 = await waHref(wa1)
  check(href1.startsWith('https://wa.me/919876543210?text='), 'Receipt WhatsApp goes to the customer number with +91', href1.slice(0, 40))
  check(/Hi Meera, Hostel Laundry \(Demo\) received your clothes: order #105, 5 items\. Expected ready: .+\. Check the photo and count here: http.+\/r\/code/.test(href1), 'Receipt message has name, order number, count, date and link', href1.split('text=')[1])
  check(href1.includes(`Expected ready: ${pickLabel}.`), 'Receipt message carries the custom ready-by date', pickLabel)
  check(!/tag/i.test(href1.split('text=')[1]), 'Customer message does not mention the shelf tag')
  check(await page.getByText('Message that will be sent').isVisible(), 'Message preview is shown before opening WhatsApp')
  const sms1 = decodeURIComponent(await page.getByRole('link', { name: /Send as SMS/ }).getAttribute('href'))
  check(sms1 === 'sms:+919876543210?body=' + href1.split('text=')[1], 'SMS option sends the same receipt text to the same number', sms1.slice(0, 40))
  await page.getByRole('button', { name: 'Copy receipt link' }).click()
  check(await page.getByRole('button', { name: /Copied/ }).isVisible(), 'Copy link confirms it was copied')
  check(await page.getByText('Write this number on the bundle').isVisible() && await page.getByText('#105', { exact: true }).isVisible(), 'After saving, the launderer is told which number to write on the bundle')
  const receiptLink = href1.match(/(http\S+\/r\/\S+)$/)[1]
  await shot('03-sent')

  // Customer opens the receipt and reports a drop-off problem.
  const rp = await ctx.newPage()
  await rp.goto(receiptLink.replace(/^https?:\/\/[^/]+/, base))
  await rp.getByText('Laundry receipt from').waitFor()
  check(await rp.getByText('#105', { exact: true }).isVisible(), 'Receipt opens from the link and shows the order number')
  check(!/\btag\b/i.test(await rp.locator('main').innerText()), 'Receipt does not show the shelf tag')
  check(await rp.getByText('1 already damaged').isVisible(), 'Receipt shows damage noted at drop-off')
  check(await rp.getByRole('button', { name: /^Bundle photo/ }).count() === 2, 'Receipt shows both bundle photos')
  check(await rp.getByRole('button', { name: 'Shirt damage close-up' }).count() === 1, 'Damage close-up sits with the damaged shirt, not with the bundle photos')
  await rp.getByRole('button', { name: 'Shirt damage close-up' }).click()
  check(await rp.getByRole('dialog').isVisible(), 'Tapping the close-up enlarges it')
  await rp.getByRole('button', { name: 'Close', exact: true }).click()
  await rp.getByRole('button', { name: "Something's wrong" }).click()
  check(await rp.getByRole('button', { name: 'Send' }).isDisabled(), 'Customer must say what is wrong before sending')
  await rp.getByRole('textbox').fill('I gave 3 pants, not 2.')
  await rp.getByRole('button', { name: 'Send' }).click()
  await rp.getByText('You reported a problem at drop-off').waitFor()
  check(await rp.getByText('“I gave 3 pants, not 2.”').isVisible(), 'Customer can report a problem with a note')
  check(await rp.getByRole('button', { name: 'Looks right' }).count() === 0, 'Customer cannot answer twice')
  check(await rp.getByText('Waiting for Hostel Laundry (Demo) to reply').isVisible(), 'Receipt tells the customer a reply is pending')
  await rp.screenshot({ path: `${out}/07a-receipt-dropoff-issue.png`, fullPage: true })

  // 3. Detail -> ready -> hand over with mismatch
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByText('Locked record').waitFor()
  check(await page.getByText('Shirt × 3').isVisible() && await page.getByText('1 damaged').isVisible(), 'Order shows items and damage')
  check(await page.getByRole('heading', { name: 'Order #105' }).isVisible() || await page.getByText('Order #105').first().isVisible(), 'Order screen is titled by its order number')
  check(!/\bTag\b/.test(await page.locator('body').innerText()), 'Launderer screens no longer show a tag')
  check(await page.getByText('Customer reported a problem').isVisible(), 'Launderer sees the open problem on the order')
  await page.getByRole('button', { name: 'Mark ready' }).click()
  const wa2 = page.getByRole('link', { name: /Send ready message/ })
  await wa2.waitFor()
  const href2 = await waHref(wa2)
  check(href2 === 'https://wa.me/919876543210?text=Hi Meera, your clothes (order #105, 5 items) are ready for pickup at Hostel Laundry (Demo).', 'Ready message is correct', href2)
  check(await page.getByRole('link', { name: /Send as SMS/ }).count() === 1, 'Ready message can also go by SMS')
  await shot('04-ready')
  await page.getByRole('button', { name: 'Hand over' }).click()
  await page.getByText('How many items are you handing back?').waitFor()
  await page.getByRole('dialog').getByRole('button', { name: '−' }).click()
  check(await page.getByRole('dialog').getByText('Count mismatch: 4/5').isVisible(), 'Handing back fewer items warns before confirming')
  await shot('05-handover')
  await page.getByRole('button', { name: 'Confirm hand over' }).click()
  await page.getByRole('dialog', { name: 'Handed over' }).waitFor()
  const wa3 = page.getByRole('dialog').getByRole('link', { name: /Send pickup message/ })
  const href3 = await waHref(wa3)
  check(/^https:\/\/wa\.me\/919876543210\?text=Hi Meera, you collected order #105 from Hostel Laundry \(Demo\): 4 of 5 items handed back\. Got everything\? Please confirm here: http.+\/r\/code/.test(href3), 'After hand over, a pickup message asks the customer to confirm', href3)
  await shot('05a-pickup-message')
  await page.getByRole('button', { name: 'Done' }).click()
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
  await page.getByText('Quick view').waitFor(); await page.getByText('Recent orders').waitFor()
  check(await page.getByRole('button', { name: /^Ready/ }).isVisible() && await page.getByText('Recent customers').isVisible() && await page.getByText('Recent orders').isVisible(), 'Search shows quick filters, recent customers and recent orders before typing')
  await page.waitForTimeout(700); await page.screenshot({ path: `${out}/09-search-empty.png` })
  await page.getByRole('button', { name: /^Ready/ }).click()
  check(/\/orders\?f=ready/.test(page.url()), 'Quick filter opens the matching order list')
  await page.goto(base + '/search')
  await page.getByRole('searchbox').fill('#103')
  await page.getByText('Rohan Gupta').waitFor()
  check((await page.getByRole('button').filter({ hasText: /Rohan Gupta/ }).count()) === 1, 'Search by order number finds exactly that order')
  await page.getByRole('searchbox').fill('999')
  check(await page.getByText('No order with that number or name.').isVisible(), 'Unknown number says nothing was found')

  // 7. Pickup problem -> launderer answers -> customer sees it resolved
  await rp.reload()
  await rp.getByText('Did you get all 5 items back?').waitFor()
  check(await rp.getByText('4 of 5 items returned.').isVisible(), 'Receipt shows the pickup count')
  await rp.getByRole('button', { name: "Something's missing" }).click()
  await rp.getByRole('textbox').fill('One pant is missing.')
  await rp.getByRole('button', { name: 'Send' }).click()
  await rp.getByText('You reported a problem at pickup').waitFor()
  check(await rp.getByRole('button', { name: 'Got everything' }).count() === 0, 'Pickup can be confirmed only once')
  await rp.screenshot({ path: `${out}/07b-receipt-pickup-issue.png`, fullPage: true })

  await page.goto(base + '/')
  const banner = page.getByRole('button', { name: /1 customer problem to answer/ })
  await banner.waitFor({ timeout: 4000 }).catch(() => {})
  check(await banner.isVisible(), 'Home shows how many customer problems need an answer')
  await shot('01b-home-problem')
  {
    await page.waitForTimeout(600)
    const xs = await page.evaluate(async () => { const el = document.querySelector('.nav-bubble'); const s = [Math.round(el.getBoundingClientRect().left)]; document.querySelector('a[href="/orders"]').click(); for (let i = 0; i < 10; i++) { await new Promise((r) => setTimeout(r, 50)); s.push(Math.round(document.querySelector('.nav-bubble').getBoundingClientRect().left)) } return s })
    const mid = xs.slice(1, -1).some((x) => x > xs[0] && x < xs[xs.length - 1])
    check(xs[xs.length - 1] > xs[0] && mid, 'Tab bubble slides smoothly to the new tab', xs.join(','))
    await page.goto(base + '/')
    await banner.waitFor({ timeout: 4000 }).catch(() => {})
  }
  await banner.click()
  await page.getByText('Meera Iyer').waitFor()
  check(await page.getByText('Problem to answer').isVisible(), 'Problems filter lists the order with a badge')
  await page.getByRole('button', { name: /Meera Iyer/ }).click()
  await page.getByText('Customer reported a problem').waitFor()
  check(await page.getByText('“I gave 3 pants, not 2.”').first().isVisible() && await page.getByText('“One pant is missing.”').first().isVisible(), 'Both reports (drop-off and pickup) are shown together')
  const resolveBtn = page.getByRole('button', { name: 'Save & mark resolved' })
  check(await resolveBtn.isDisabled(), 'Cannot mark resolved without writing what was done')
  await page.getByLabel('What did you do about it? The customer will see this.').fill('Found your pant on the drying line. Kept it aside for you.')
  await resolveBtn.click()
  const wa4 = page.getByRole('link', { name: /Send update on WhatsApp/ })
  await wa4.waitFor()
  check((await waHref(wa4)).startsWith('https://wa.me/919876543210?text=Hi Meera, about your order #105 at Hostel Laundry (Demo): Found your pant on the drying line. Kept it aside for you. Details: http'), 'Answer goes to the customer on WhatsApp with the receipt link', await waHref(wa4))
  check(await page.getByText('Customer reported a problem').count() === 0, 'Problem is closed once answered')
  await shot('09-resolved')
  await rp.reload()
  await rp.getByText('Hostel Laundry (Demo) resolved this').waitFor()
  check(await rp.getByText('Found your pant on the drying line. Kept it aside for you.').first().isVisible(), 'Customer sees the answer on the receipt')
  await rp.screenshot({ path: `${out}/07c-receipt-resolved.png`, fullPage: true })

  // Search by order number
  await page.goto(base + '/search')
  await page.getByRole('searchbox').fill("105")
  await page.getByText('Meera Iyer').waitFor()
  check(true, 'Search by order number finds the order')

  // 8. Hindi
  await page.goto(base + '/new')
  await page.getByRole('button', { name: 'हिं' }).click().catch(() => {})
  await page.goto(base + '/shop')
  await page.getByRole('button', { name: 'हिं' }).click()
  await page.goto(base + '/new')
  const hi = await page.getByText('गठरी की फ़ोटो *').waitFor({ timeout: 4000 }).then(() => true, () => false)
  check(hi && await page.getByText('शर्ट', { exact: true }).isVisible(), 'New order screen switches to Hindi')
  await shot('08-new-order-hindi')
  await page.waitForTimeout(900); await page.screenshot({ path: `${out}/08b-new-order-viewport.png` })

  // 9. Width
  await page.setViewportSize({ width: 360, height: 780 })
  for (const path of ['/', '/new', '/orders', '/orders/o14', '/search', '/shop']) {
    await page.goto(base + path); await page.waitForTimeout(300)
    const w = await page.evaluate(() => document.documentElement.scrollWidth)
    check(w <= 360, `No sideways scroll at 360px: ${path}`, `${w}px`)
  }
  const small = await page.evaluate(() => [...document.querySelectorAll('button, a')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 36 || r.width < 36) }).map((e) => e.textContent.trim() || e.getAttribute('aria-label')))
  check(small.length === 0, 'Tap targets are at least 36px', small.join(', '))

  // Bottom bar: bubble centred on its icon, glides, and the bar never re-mounts between tabs.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(base + '/orders'); await page.waitForTimeout(2000)
  const off = await page.evaluate(() => { const b = document.querySelector('.nav-bubble').getBoundingClientRect(), a = document.querySelector('a[href="/orders"]').getBoundingClientRect(); return [Math.abs((b.left + b.width / 2) - (a.left + a.width / 2)), Math.abs((b.top + b.height / 2) - (a.top + a.height / 2))] })
  check(off[0] < 0.6 && off[1] < 0.6, 'Tab bubble is centred on the active icon', off.join(','))
  const same = await page.evaluate(async () => { window.__nav = document.querySelector('nav.nav-wrap'); document.querySelector('a[href="/search"]').click(); await new Promise((r) => setTimeout(r, 500)); return window.__nav === document.querySelector('nav.nav-wrap') })
  check(same, 'Bottom bar stays in place between tabs (no flash)')
  for (const motion of ['reduce']) {
    const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: motion }); await c2.route('https://x.supabase.co/**', handle)
    const p2 = await c2.newPage(); await p2.addInitScript(() => localStorage.setItem('lang', 'en'))
    await p2.goto(base + '/login'); await p2.waitForTimeout(1700)
    await p2.getByRole('button', { name: 'Try as demo launderer' }).click(); await p2.waitForURL(base + '/'); await p2.waitForTimeout(800)
    const xs = await p2.evaluate(async () => { const s = []; document.querySelector('a[href="/shop"]').click(); for (let i = 0; i < 10; i++) { await new Promise((r) => setTimeout(r, 50)); s.push(Math.round(document.querySelector('.nav-bubble').getBoundingClientRect().left)) } return s })
    check(new Set(xs).size > 2, 'Bubble still glides when the phone has Reduce Motion on', xs.join(','))
    await c2.close()
  }
  {
    const c3 = await browser.newContext({ viewport: { width: 390, height: 844 } }); await c3.route('https://x.supabase.co/**', handle)
    const p3 = await c3.newPage(); await p3.goto(base + '/login'); await p3.waitForTimeout(300)
    const during = await p3.locator('.splash').isVisible(); await p3.waitForTimeout(1800)
    check(during && (await p3.locator('.splash').count()) === 0, 'Logo splash shows on open, then goes away')
    await c3.close()
  }
  if (process.env.VIDEO) {
    const c4 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, recordVideo: { dir: process.env.VIDEO, size: { width: 390, height: 844 } } }); await c4.route('https://x.supabase.co/**', handle)
    const p4 = await c4.newPage(); await p4.addInitScript(() => localStorage.setItem('lang', 'en'))
    await p4.goto(base + '/login'); await p4.waitForTimeout(2600)
    await p4.getByRole('button', { name: 'Try as demo launderer' }).click(); await p4.waitForURL(base + '/'); await p4.waitForTimeout(1500)
    for (const to of ['/orders', '/search', '/shop', '/']) { await p4.click(`a[href="${to}"]`); await p4.waitForTimeout(1300) }
    await p4.click('a[href="/new"]'); await p4.waitForTimeout(1300); await p4.goBack(); await p4.waitForTimeout(1300)
    await c4.close()
  }

  check(errors.length === 0, 'No JavaScript errors on any screen', errors.join(' | '))
  await browser.close()

  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.label}${r.detail && !r.ok ? '  -> ' + r.detail : ''}`)
  console.log(`\n${results.filter((r) => r.ok).length} passed, ${results.filter((r) => !r.ok).length} failed`)
})().catch((e) => { console.error('WALKTHROUGH STOPPED:', e.message); for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.label}`); process.exit(1) })
