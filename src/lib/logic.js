// Pure helpers. No network, no React: easy to test.

export const ITEM_KINDS = ['shirt', 'pant', 'saree', 'bedsheet', 'other']

export function normalizePhone(raw) {
  let d = String(raw ?? '').replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return d
}

export const isValidPhone = (raw) => /^[6-9]\d{9}$/.test(normalizePhone(raw))

export const isValidPin = (pin) => /^\d{6}$/.test(String(pin ?? ''))

// Lowest tag number not used by an open (not collected) order.
export function nextFreeTag(openTags) {
  const used = new Set(openTags.map(Number))
  let n = 1
  while (used.has(n)) n++
  return n
}

export const totalItems = (items) => items.reduce((s, i) => s + (Number(i.qty) || 0), 0)
export const totalDamaged = (items) => items.reduce((s, i) => s + (Number(i.damaged) || 0), 0)

// Can the New order form be sent?
export function canSend({ customer, items, bundlePhoto, tag }) {
  return Boolean(customer && bundlePhoto && Number(tag) >= 1 && totalItems(items) > 0)
}

export const receiptUrl = (origin, code) => `${origin}/r/${code}`

// Receipt links must always point at the public address. Vercel preview
// addresses (…-git-main-….vercel.app) sit behind a Vercel login, so a
// customer or evaluator could not open a receipt made there.
export const PUBLIC_URL = 'https://laundry-handover.vercel.app'
export function publicOrigin(loc = globalThis.location, configured = import.meta.env?.VITE_PUBLIC_URL) {
  if (configured) return configured.replace(/\/$/, '')
  if (loc?.hostname?.endsWith('.vercel.app')) return PUBLIC_URL
  return loc?.origin ?? PUBLIC_URL
}

// Phone numbers of the seeded demo customers (see seed_demo_shop in schema.sql).
// They may belong to real people, so demo messages never go to them:
// WhatsApp opens with the text and lets the tester pick a chat (e.g. themselves).
export const DEMO_PHONES = new Set(Array.from({ length: 8 }, (_, i) => `981000000${i + 1}`))

export function waLink(phone, text) {
  const p = normalizePhone(phone)
  const to = p && !DEMO_PHONES.has(p) ? `91${p}` : ''
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`
}

// For customers without WhatsApp: the phone's own SMS app, same text.
export function smsLink(phone, text) {
  const p = normalizePhone(phone)
  const to = p && !DEMO_PHONES.has(p) ? `+91${p}` : ''
  return `sms:${to}?body=${encodeURIComponent(text)}`
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// Customers see the permanent order number. The tag is reused every week,
// so it only helps the launderer find the bundle on the shelf.
export function receiptMessage({ shop, firstName, orderNo, count, url, expected }) {
  const when = expected ? ` Expected ready: ${expected}.` : ''
  return `Hi ${firstName}, ${shop} received your clothes: order #${orderNo}, ${plural(count, 'item', 'items')}.${when} Check the photo and count here: ${url}`
}

export function readyMessage({ shop, firstName, orderNo, count }) {
  return `Hi ${firstName}, your clothes (order #${orderNo}, ${plural(count, 'item', 'items')}) are ready for pickup at ${shop}.`
}

export function reminderMessage({ shop, firstName, orderNo, count, days }) {
  return `Hi ${firstName}, a reminder: your clothes (order #${orderNo}, ${plural(count, 'item', 'items')}) have been ready at ${shop} for ${plural(days, 'day', 'days')}. Please collect them when you can.`
}

export function pickupMessage({ shop, firstName, orderNo, returned, count, url }) {
  return `Hi ${firstName}, you collected order #${orderNo} from ${shop}: ${returned} of ${plural(count, 'item', 'items')} handed back. Got everything? Please confirm here: ${url}`
}

export function resolvedMessage({ shop, firstName, orderNo, note, url }) {
  return `Hi ${firstName}, about your order #${orderNo} at ${shop}: ${String(note ?? '').trim()} Details: ${url}`
}

// A problem the customer reported (at drop-off or pickup) that the launderer has not answered yet.
export const hasOpenIssue = (o) =>
  (o.customer_ack === 'issue' || o.pickup_ack === 'issue') && !o.issue_resolved_at

export const firstName = (name) => String(name ?? '').trim().split(/\s+/)[0] || 'there'

export function daysSince(iso, now = new Date()) {
  return Math.floor((now - new Date(iso)) / 86400000)
}

export const isOverdue = (order, now = new Date()) =>
  order.status !== 'collected' && daysSince(order.created_at, now) >= 3

// Matches a customer by name, room, or last digits of phone.
export function matchCustomer(c, q) {
  const s = String(q ?? '').trim().toLowerCase()
  if (!s) return false
  if (/^\d+$/.test(s)) return c.phone.endsWith(s) || String(c.room ?? '').toLowerCase().includes(s)
  return c.name.toLowerCase().includes(s) || String(c.room ?? '').toLowerCase().includes(s)
}

// Matches an order by exact tag number, exact order number, or customer name.
export function matchOrder(o, q) {
  const s = String(q ?? '').trim().toLowerCase().replace(/^#/, '')
  if (!s) return true
  if (/^\d+$/.test(s)) return String(o.tag) === s || String(o.order_no) === s
  return (o.customer?.name ?? '').toLowerCase().includes(s)
}

export function isoDate(d) {
  const z = new Date(d)
  return `${z.getFullYear()}-${String(z.getMonth() + 1).padStart(2, '0')}-${String(z.getDate()).padStart(2, '0')}`
}

// A date the launderer picked: not in the past, at most 30 days ahead.
export function isValidExpected(iso, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso ?? ''))) return false
  const max = new Date(now)
  max.setDate(max.getDate() + 30)
  return iso >= isoDate(now) && iso <= isoDate(max)
}

export function expectedFromChip(chip, now = new Date()) {
  const add = { today: 0, tomorrow: 1, two: 2 }[chip]
  if (add === undefined) return null
  const d = new Date(now)
  d.setDate(d.getDate() + add)
  return isoDate(d)
}
