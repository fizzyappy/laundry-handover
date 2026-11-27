// Screenshots of every screen with a mocked Supabase backend (no real data).
const { chromium } = require('playwright')
const base = process.argv[2] || 'http://localhost:4173'
const out = process.argv[3] || '/tmp/shots'
const now = Date.now()
const ago = (d, h = 0) => new Date(now - d * 864e5 - h * 36e5).toISOString()
const cust = [
  { id: 'c1', name: 'Aarav Sharma', room: 'A-112', phone: '9810000001' },
  { id: 'c2', name: 'Priya Verma', room: 'B-204', phone: '9810000002' },
  { id: 'c3', name: 'Rohan Gupta', room: 'A-118', phone: '9810000003' },
]
const mk = (i, d, status, extra = {}) => ({
  id: 'o' + i, tag: 10 + i, status, expected_date: ago(d - 1).slice(0, 10), created_at: ago(d, 2 + i), sent_at: ago(d, 2 + i),
  ready_at: status !== 'received' ? ago(d - 1) : null, collected_at: status === 'collected' ? ago(d - 1, -3) : null,
  returned_count: status === 'collected' ? 5 : null, mismatch: false, receipt_code: 'abc' + i, customer_ack: i % 3 ? null : 'ok',
  customer_ack_note: null, customer_ack_at: null, customer: cust[i % 3],
  items: [{ kind: 'shirt', qty: 3, damaged: i === 2 ? 1 : 0 }, { kind: 'pant', qty: 2, damaged: 0 }], ...extra,
})
const orders = [mk(1, 0, 'received'), mk(2, 0, 'received'), mk(3, 0, 'ready'), mk(4, 1, 'ready'), mk(5, 4, 'ready'), mk(6, 2, 'collected', { mismatch: true, returned_count: 4 })]
const detail = { ...orders[1], photos: [{ url: '/demo/bundle-2.svg', kind: 'bundle' }, { url: '/demo/damage-1.svg', kind: 'damage', item_kind: 'shirt' }], notes: [{ id: 'n1', body: 'Correction: one shirt is a kurta.', created_at: ago(0, 1) }] }
const shop = { id: 's1', name: 'Hostel Laundry (Demo)', is_demo: true }
const receipt = { shop: shop.name, is_demo: true, tag: 12, status: 'received', expected_date: ago(-1).slice(0, 10), created_at: ago(0, 3), customer_first_name: 'Priya', customer_ack: null, items: detail.items, photos: detail.photos, notes: [] }

;(async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
  await ctx.route('https://x.supabase.co/**', async (route) => {
    const u = new URL(route.request().url())
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) })
    if (u.pathname.includes('/rpc/get_receipt')) return json(receipt)
    if (u.pathname.startsWith('/auth/')) return json({ user: { id: 'u1', aud: 'authenticated', role: 'authenticated', is_anonymous: true } })
    if (u.pathname.endsWith('/shops')) return json(shop)
    if (u.pathname.endsWith('/customers')) return json(cust)
    if (u.pathname.endsWith('/orders')) {
      if (u.searchParams.get('id')) return json(detail)
      if (u.searchParams.get('select') === 'tag') return json(orders.filter((o) => o.status !== 'collected').map((o) => ({ tag: o.tag })))
      return json(orders)
    }
    return json([])
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
  await page.goto(base + '/login')
  await page.screenshot({ path: `${out}/1-login.png`, fullPage: true })
  // fake a stored session so protected screens render
  await page.evaluate(() => localStorage.setItem('sb-x-auth-token', JSON.stringify({
    access_token: 'h.' + btoa(JSON.stringify({ sub: 'u1', exp: 4e9, role: 'authenticated' })) + '.s', token_type: 'bearer',
    expires_in: 3600, expires_at: 4e9, refresh_token: 'r', user: { id: 'u1', aud: 'authenticated', role: 'authenticated' } })))
  const shots = [['/', '2-home'], ['/new', '3-new-order'], ['/orders', '4-orders'], ['/orders/o2', '5-detail'], ['/search', '6-search'], ['/r/abc2', '7-receipt']]
  for (const [path, name] of shots) {
    await page.goto(base + path)
    await page.waitForTimeout(700)
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: true })
  }
  await page.goto(base + '/')
  await page.getByRole('button', { name: 'हिं' }).click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/8-home-hindi.png`, fullPage: true })
  // overflow check at 360px
  await page.setViewportSize({ width: 360, height: 780 })
  for (const [path] of shots) {
    await page.goto(base + path); await page.waitForTimeout(400)
    const w = await page.evaluate(() => document.documentElement.scrollWidth)
    console.log('360px', path, w > 360 ? `OVERFLOW ${w}` : 'ok')
  }
  await browser.close()
})()
