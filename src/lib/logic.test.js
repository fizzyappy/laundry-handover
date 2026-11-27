import { describe, it, expect } from 'vitest'
import * as L from './logic.js'
import { STRINGS } from './i18n.jsx'

describe('phone number', () => {
  it('accepts a valid 10-digit Indian mobile', () => expect(L.isValidPhone('9876543210')).toBe(true))
  it('accepts +91 and spaces', () => expect(L.isValidPhone('+91 98765 43210')).toBe(true))
  it('rejects short numbers', () => expect(L.isValidPhone('98765')).toBe(false))
  it('rejects numbers starting 0-5', () => expect(L.isValidPhone('5876543210')).toBe(false))
})

describe('tag number', () => {
  it('starts at 1', () => expect(L.nextFreeTag([])).toBe(1))
  it('fills the lowest free number', () => expect(L.nextFreeTag([1, 2, 4])).toBe(3))
  it('never returns a tag already open', () => {
    const open = [1, 2, 3, 5, 6]
    expect(open).not.toContain(L.nextFreeTag(open))
  })
})

describe('send button', () => {
  const base = { customer: { id: 1 }, items: [{ kind: 'shirt', qty: 2 }], bundlePhoto: 'blob', tag: 4 }
  it('is enabled with customer, item and photo', () => expect(L.canSend(base)).toBe(true))
  it('needs a customer', () => expect(L.canSend({ ...base, customer: null })).toBe(false))
  it('needs a photo', () => expect(L.canSend({ ...base, bundlePhoto: null })).toBe(false))
  it('needs at least one item', () => expect(L.canSend({ ...base, items: [{ kind: 'shirt', qty: 0 }] })).toBe(false))
})

describe('WhatsApp messages', () => {
  it('ready message has name, order number and count', () => {
    const m = L.readyMessage({ shop: 'Hostel Laundry', firstName: 'Priya', orderNo: 1042, count: 6 })
    expect(m).toBe('Hi Priya, your clothes (order #1042, 6 items) are ready for pickup at Hostel Laundry.')
  })
  it('uses singular for one item', () => {
    expect(L.readyMessage({ shop: 'S', firstName: 'A', orderNo: 1001, count: 1 })).toContain('1 item)')
  })
  it('receipt message contains the receipt link', () => {
    const url = L.receiptUrl('https://app.example', 'abc123')
    const m = L.receiptMessage({ shop: 'S', firstName: 'A', orderNo: 1003, count: 5, url })
    expect(m).toContain('https://app.example/r/abc123')
    expect(m).toContain('order #1003, 5 items')
  })
  it('no customer message mentions the reusable tag', () => {
    const args = { shop: 'S', firstName: 'A', tag: 7, orderNo: 1003, count: 5, returned: 5, days: 3, url: 'u', note: 'n' }
    for (const f of [L.receiptMessage, L.readyMessage, L.reminderMessage, L.pickupMessage, L.resolvedMessage]) {
      expect(f(args)).not.toMatch(/tag/i)
    }
  })
  it('pickup message asks the customer to confirm the count', () => {
    const m = L.pickupMessage({ shop: 'S', firstName: 'A', orderNo: 1003, returned: 4, count: 5, url: 'https://x/r/1' })
    expect(m).toBe('Hi A, you collected order #1003 from S: 4 of 5 items handed back. Got everything? Please confirm here: https://x/r/1')
  })
  it('update message carries what the launderer did', () => {
    const m = L.resolvedMessage({ shop: 'S', firstName: 'A', orderNo: 1003, note: 'Found your pant.', url: 'https://x/r/1' })
    expect(m).toBe('Hi A, about your order #1003 at S: Found your pant. Details: https://x/r/1')
  })
  it('demo customers never get a real message: no number in the link', () => {
    expect(L.waLink('9810000003', 'hi')).toBe('https://wa.me/?text=hi')
  })
  it('reminder mentions how many days it has been ready', () => {
    expect(L.reminderMessage({ shop: 'S', firstName: 'A', orderNo: 1009, count: 4, days: 5 })).toContain('ready at S for 5 days')
  })
  it('SMS link goes to the same number with the same text', () =>
    expect(L.smsLink('98765 43210', 'hi there')).toBe('sms:+919876543210?body=hi%20there'))
  it('demo customers never get a real SMS either', () => expect(L.smsLink('9810000003', 'hi')).toBe('sms:?body=hi'))
  it('link goes to the right number with India code', () => {
    const link = L.waLink('98765 43210', 'hi there')
    expect(link).toBe('https://wa.me/919876543210?text=hi%20there')
  })
})

describe('receipt link address', () => {
  it('a Vercel preview address still makes public receipt links', () =>
    expect(L.publicOrigin({ hostname: 'laundry-handover-git-main-x.vercel.app', origin: 'https://laundry-handover-git-main-x.vercel.app' }, '')).toBe('https://laundry-handover.vercel.app'))
  it('local testing keeps its own address', () =>
    expect(L.publicOrigin({ hostname: 'localhost', origin: 'http://localhost:5173' }, '')).toBe('http://localhost:5173'))
})

describe('search', () => {
  const c = { name: 'Priya Verma', room: 'B-204', phone: '9810000002' }
  it('finds customer by last phone digits', () => expect(L.matchCustomer(c, '0002')).toBe(true))
  it('finds customer by room', () => expect(L.matchCustomer(c, 'b-204')).toBe(true))
  it('finds customer by name', () => expect(L.matchCustomer(c, 'pri')).toBe(true))
  it('finds order by exact order number only', () => {
    expect(L.matchOrder({ order_no: 1042 }, '1042')).toBe(true)
    expect(L.matchOrder({ order_no: 1042 }, '#1042')).toBe(true)
    expect(L.matchOrder({ order_no: 11042 }, '1042')).toBe(false)
  })
  it('the hidden shelf slot is not searchable', () => expect(L.matchOrder({ tag: 2, order_no: 1042 }, '2')).toBe(false))
})

describe('problems to resolve', () => {
  it('a drop-off problem is open until resolved', () => {
    expect(L.hasOpenIssue({ customer_ack: 'issue' })).toBe(true)
    expect(L.hasOpenIssue({ customer_ack: 'issue', issue_resolved_at: '2026-11-27T10:00:00Z' })).toBe(false)
  })
  it('a pickup problem counts too', () => expect(L.hasOpenIssue({ customer_ack: 'ok', pickup_ack: 'issue' })).toBe(true))
  it('confirmed orders have no problem', () => expect(L.hasOpenIssue({ customer_ack: 'ok', pickup_ack: 'ok' })).toBe(false))
})

describe('custom ready-by date', () => {
  const now = new Date('2026-11-27T12:00:00')
  it('accepts a date later this month', () => expect(L.isValidExpected('2026-12-03', now)).toBe(true))
  it('accepts today', () => expect(L.isValidExpected('2026-11-27', now)).toBe(true))
  it('rejects a past date', () => expect(L.isValidExpected('2026-11-26', now)).toBe(false))
  it('rejects more than 30 days ahead', () => expect(L.isValidExpected('2027-01-05', now)).toBe(false))
  it('rejects an empty date', () => expect(L.isValidExpected('', now)).toBe(false))
})

describe('waiting 3+ days', () => {
  const now = new Date('2026-11-27T12:00:00')
  it('flags open orders older than 3 days', () =>
    expect(L.isOverdue({ status: 'ready', created_at: '2026-11-23T10:00:00' }, now)).toBe(true))
  it('ignores collected orders', () =>
    expect(L.isOverdue({ status: 'collected', created_at: '2026-11-01T10:00:00' }, now)).toBe(false))
})

describe('Hindi and English labels', () => {
  it('every English label has a Hindi version', () => {
    const missing = Object.keys(STRINGS.en).filter((k) => !(k in STRINGS.hi))
    expect(missing).toEqual([])
  })
  it('no Hindi label is empty', () => {
    const empty = Object.entries(STRINGS.hi).filter(([, v]) => typeof v === 'string' && !v.trim())
    expect(empty).toEqual([])
  })
})
