import { supabase, shopEmail } from './supabase.js'
import { normalizePhone } from './logic.js'

const ORDER_FIELDS =
  'id, tag, order_no, status, expected_date, created_at, sent_at, ready_at, collected_at, returned_count, mismatch, receipt_code, customer_ack, customer_ack_note, customer_ack_at, pickup_ack, pickup_ack_note, pickup_ack_at, issue_resolved_at, customer:customers(id, name, room, phone), items:order_items(kind, qty, damaged)'

function check({ data, error }) {
  if (error) throw error
  return data
}

export async function getShop() {
  return check(await supabase.from('shops').select('*').maybeSingle())
}

export async function startDemo() {
  const { data: s } = await supabase.auth.getSession()
  if (!s.session) check(await supabase.auth.signInAnonymously())
  check(await supabase.rpc('seed_demo_shop'))
}

export async function signIn(phone, pin) {
  check(await supabase.auth.signInWithPassword({ email: shopEmail(normalizePhone(phone)), password: pin }))
}

export async function signUp(name, phone, pin) {
  const res = check(await supabase.auth.signUp({ email: shopEmail(normalizePhone(phone)), password: pin }))
  if (!res.session) throw new Error('Sign-up needs "Confirm email" turned off in Supabase.')
  await createShop(name)
}

export async function createShop(name) {
  check(await supabase.from('shops').insert({ name: name.trim() }))
}

export async function signOut() {
  await supabase.auth.signOut()
}

export async function listOrders() {
  return check(await supabase.from('orders').select(ORDER_FIELDS).order('created_at', { ascending: false }))
}

export async function getOrder(id) {
  return check(
    await supabase
      .from('orders')
      .select(`${ORDER_FIELDS}, photos:order_photos(url, kind, item_kind), notes:order_notes(id, body, created_at)`)
      .eq('id', id)
      .single(),
  )
}

export async function openTags() {
  const rows = check(await supabase.from('orders').select('tag').neq('status', 'collected'))
  return rows.map((r) => r.tag)
}

export async function listCustomers() {
  return check(await supabase.from('customers').select('id, name, room, phone, created_at').order('name'))
}

export async function addCustomer(shopId, { name, room, phone }) {
  return check(
    await supabase
      .from('customers')
      .insert({ shop_id: shopId, name: name.trim(), room: room?.trim() || null, phone: normalizePhone(phone) })
      .select('id, name, room, phone, created_at')
      .single(),
  )
}

export async function uploadPhoto(shopId, blob) {
  const path = `${shopId}/${crypto.randomUUID()}.jpg`
  check(await supabase.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false }))
  return supabase.storage.from('photos').getPublicUrl(path).data.publicUrl
}

export async function createOrder({ customerId, tag, expected, items, photos }) {
  return check(
    await supabase.rpc('create_order', {
      p_customer_id: customerId,
      p_tag: tag,
      p_expected: expected,
      p_items: items,
      p_photos: photos,
    }),
  )
}

export async function markReady(id) {
  check(await supabase.from('orders').update({ status: 'ready' }).eq('id', id))
}

export async function handOver(id, returnedCount) {
  check(await supabase.from('orders').update({ status: 'collected', returned_count: returnedCount }).eq('id', id))
}

export async function addNote(orderId, body) {
  check(await supabase.from('order_notes').insert({ order_id: orderId, body: body.trim() }))
}

export async function getReceipt(code) {
  return check(await supabase.rpc('get_receipt', { p_code: code }))
}

export async function ackReceipt(code, ack, note) {
  return check(await supabase.rpc('ack_receipt', { p_code: code, p_ack: ack, p_note: note ?? null }))
}

export async function ackPickup(code, ack, note) {
  return check(await supabase.rpc('ack_pickup', { p_code: code, p_ack: ack, p_note: note ?? null }))
}

// Saves what the launderer did as a note and closes the customer's problem.
export async function resolveIssue(orderId, note) {
  return check(await supabase.rpc('resolve_issue', { p_order: orderId, p_note: note.trim() }))
}
