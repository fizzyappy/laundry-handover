import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLang } from '../lib/i18n.jsx'
import { useSession } from '../lib/session.jsx'
import { addCustomer, createOrder, listCustomers, openTags, uploadPhoto } from '../lib/data.js'
import { compressImage } from '../lib/image.js'
import {
  DEMO_PHONES, ITEM_KINDS, canSend, expectedFromChip, firstName, isValidExpected, isValidPhone, isoDate, matchCustomer, nextFreeTag,
  publicOrigin, receiptMessage, receiptUrl, totalItems, waLink,
} from '../lib/logic.js'
import { ErrorNote, ITEM_EMOJI, ITEM_TINT, Icon, MessagePreview, Screen, SmsLink, TopBar } from '../components/ui.jsx'

function Stepper({ value, onChange, min = 0, max = 99, label, size = 'md', hideValue = false }) {
  const b = size === 'lg' ? 'w-11 h-11 text-2xl' : 'w-10 h-10 text-xl'
  return (
    <div className="flex items-center gap-2">
      <button type="button" aria-label={`${label} −`} className={`${b} rounded-full bg-white border border-[#d8e5f0] font-bold disabled:opacity-30`} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
      {!hideValue && <span className="min-w-[28px] text-center text-[22px] font-extrabold tabular-nums" aria-live="polite">{value}</span>}
      <button type="button" aria-label={`${label} +`} className={`${b} rounded-full accent-grad text-white font-bold disabled:opacity-30`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
    </div>
  )
}

const MAX_BUNDLE = 3

function PhotoPick({ label, preview, onPick, big }) {
  const ref = useRef(null)
  return (
    <>
      <input ref={ref} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f) }} />
      <button type="button" onClick={() => ref.current?.click()} className={`w-full rounded-[22px] border-2 border-dashed ${preview ? 'border-transparent' : 'border-[#b9d6ea]'} bg-white/70 overflow-hidden flex items-center justify-center ${big ? 'h-48' : 'h-28'}`}>
        {preview ? (
          <img src={preview} alt={label} className="w-full h-full object-cover" />
        ) : (
          <span className="flex flex-col items-center gap-2 text-[var(--color-accent)] font-semibold">
            <Icon.camera />{label}
          </span>
        )}
      </button>
    </>
  )
}

export default function NewOrder() {
  const { t, lang } = useLang()
  const { shop } = useSession()
  const nav = useNavigate()

  // The database still keeps a shelf slot per open order; it is picked automatically and never shown.
  const [tag, setTag] = useState(1)
  const [customers, setCustomers] = useState([])
  const [customer, setCustomer] = useState(null)
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [nc, setNc] = useState({ name: '', room: '', phone: '' })
  const [qty, setQty] = useState(Object.fromEntries(ITEM_KINDS.map((k) => [k, 0])))
  const [damaged, setDamaged] = useState(Object.fromEntries(ITEM_KINDS.map((k) => [k, 0])))
  const [showDamage, setShowDamage] = useState(false)
  const [bundles, setBundles] = useState([]) // [{ blob, url }], up to MAX_BUNDLE
  const [closeUps, setCloseUps] = useState({}) // kind -> { blob, url }
  const [chip, setChip] = useState('tomorrow')
  const [customDate, setCustomDate] = useState('')
  const dateRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [sent, setSent] = useState(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    openTags().then((tags) => setTag(nextFreeTag(tags))).catch(setError)
    listCustomers().then(setCustomers).catch(setError)
  }, [])

  // Empty search shows the most recently added customers: most drop-offs are repeat customers.
  const matches = useMemo(
    () => (q.trim() ? customers.filter((c) => matchCustomer(c, q)) : [...customers].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))).slice(0, 4),
    [customers, q],
  )
  const items = ITEM_KINDS.filter((k) => qty[k] > 0).map((k) => ({ kind: k, qty: qty[k], damaged: Math.min(damaged[k], qty[k]) }))
  const count = totalItems(items)
  const dateOk = chip !== 'custom' || isValidExpected(customDate)
  const ready = canSend({ customer, items, bundlePhoto: bundles.length > 0, tag }) && dateOk
  const missing = [!customer && t.needCustomer, count === 0 && t.needItem, !bundles.length && t.needPhoto, !dateOk && t.expected].filter(Boolean)
  const today = new Date()
  const maxDate = new Date(today)
  maxDate.setDate(today.getDate() + 30)

  async function pick(file, set) {
    const blob = await compressImage(file)
    set({ blob, url: URL.createObjectURL(blob) })
  }

  async function saveCustomer() {
    setError(null)
    try {
      const c = await addCustomer(shop.id, nc)
      setCustomers((cs) => [...cs, c])
      setCustomer(c)
      setAdding(false)
      setNc({ name: '', room: '', phone: '' })
    } catch (e) {
      setError(e)
    }
  }

  async function send() {
    if (!ready || busy) return
    setBusy(true)
    setError(null)
    try {
      const photos = []
      for (const b of bundles) photos.push({ url: await uploadPhoto(shop.id, b.blob), kind: 'bundle' })
      for (const k of Object.keys(closeUps)) {
        if (damaged[k] > 0 && qty[k] > 0) photos.push({ url: await uploadPhoto(shop.id, closeUps[k].blob), kind: 'damage', item_kind: k })
      }
      const expected = chip === 'custom' ? customDate : expectedFromChip(chip)
      let order
      try {
        order = await createOrder({ customerId: customer.id, tag, expected, items, photos })
      } catch (e) {
        if (!String(e?.message).includes('orders_open_tag_unique')) throw e
        const free = nextFreeTag(await openTags()) // another phone took that slot a moment ago
        setTag(free)
        order = await createOrder({ customerId: customer.id, tag: free, expected, items, photos })
      }
      const url = receiptUrl(publicOrigin(), order.receipt_code)
      const when = expected ? new Date(expected + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : null
      const text = receiptMessage({ shop: shop.name, firstName: firstName(customer.name), orderNo: order.order_no, count, url, expected: when })
      setSent({ order, url, text, phone: customer.phone, wa: waLink(customer.phone, text), demo: DEMO_PHONES.has(customer.phone) })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <Screen nav={false}>
        <div className="px-4 pt-16 flex flex-col items-center text-center">
          <div className="w-24 h-24 rounded-full bg-[var(--color-good)] text-white flex items-center justify-center shadow-lg"><Icon.check width="44" height="44" /></div>
          <h1 className="text-2xl font-extrabold mt-5">{t.sent}</h1>
          <p className="text-[var(--color-ink-2)] mt-2 max-w-xs">{t.sentHint}</p>
          <div className="glass rounded-[26px] px-6 py-4 mt-5 w-full max-w-sm">
            <div className="text-sm font-semibold text-[var(--color-ink-2)]">{t.writeOnBundle}</div>
            <div className="big-num mt-1">#{sent.order.order_no}</div>
            <div className="text-sm text-[var(--color-ink-3)] mt-1 flex items-center justify-center gap-1.5"><Icon.lock /> {count} {t.items}</div>
          </div>
          <div className="w-full max-w-sm mt-6"><MessagePreview text={sent.text} demo={sent.demo} /></div>
          <a href={sent.wa} target="_blank" rel="noopener" className="btn btn-primary w-full max-w-sm mt-5 text-[17px] min-h-[56px]" style={{ background: '#25d366', boxShadow: '0 8px 22px rgba(37,211,102,.35)' }}>
            <Icon.whatsapp /> {t.openWhatsApp}
          </a>
          <SmsLink phone={sent.phone} text={sent.text} className="w-full max-w-sm mt-1" />
          <button type="button" className="btn btn-ghost w-full max-w-sm mt-3" onClick={() => { navigator.clipboard?.writeText(sent.url); setCopied(true) }}>{copied ? `✓ ${t.copied}` : t.copyLink}</button>
          <button type="button" className="btn btn-ghost w-full max-w-sm mt-3" onClick={() => nav(`/orders/${sent.order.id}`, { replace: true })}>{t.done}</button>
        </div>
      </Screen>
    )
  }

  return (
    <Screen nav={false}>
      <TopBar title={t.newOrder} />
      <div className="px-4 space-y-4 pb-36">
        {/* Customer */}
        <section className="glass rounded-[26px] p-4">
          <div className="text-sm font-semibold text-[var(--color-ink-2)] mb-2">{t.customer}</div>
          {customer ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-bold text-lg truncate">{customer.name}</div>
                <div className="text-sm text-[var(--color-ink-3)]">{customer.room ? `${customer.room} · ` : ''}…{customer.phone.slice(-4)}</div>
              </div>
              <button type="button" className="chip" onClick={() => setCustomer(null)}>{t.change}</button>
            </div>
          ) : adding ? (
            <div className="space-y-2">
              <input className="field" placeholder={`${t.name} *`} aria-required="true" value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} autoFocus />
              <input className="field" placeholder={`${t.phone} *`} aria-required="true" inputMode="numeric" value={nc.phone} onChange={(e) => setNc({ ...nc, phone: e.target.value })} />
              <input className="field" placeholder={t.room} value={nc.room} onChange={(e) => setNc({ ...nc, room: e.target.value })} />
              {nc.phone && !isValidPhone(nc.phone) && <p className="text-sm text-[var(--color-bad)]">{t.phoneHint}</p>}
              <div className="flex gap-2">
                <button type="button" className="btn btn-ghost flex-1" onClick={() => setAdding(false)}>{t.cancel}</button>
                <button type="button" className="btn btn-primary accent-grad flex-1" disabled={!nc.name.trim() || !isValidPhone(nc.phone)} onClick={saveCustomer}>{t.save}</button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <input className="field" placeholder={t.findCustomer} value={q} onChange={(e) => setQ(e.target.value)} />
              {!q.trim() && matches.length > 0 && <div className="text-xs font-semibold text-[var(--color-ink-3)] px-1">{t.recentCustomers}</div>}
              {matches.map((c) => (
                <button key={c.id} type="button" onClick={() => setCustomer(c)} className="w-full flex items-center justify-between rounded-2xl bg-white/80 border border-white px-4 min-h-[52px] text-left">
                  <span className="font-semibold">{c.name}</span>
                  <span className="text-sm text-[var(--color-ink-3)]">{c.room ? `${c.room} · ` : ''}…{c.phone.slice(-4)}</span>
                </button>
              ))}
              <button type="button" className="btn btn-ghost w-full" onClick={() => { setAdding(true); setNc({ name: /\d/.test(q) ? '' : q, room: '', phone: /^\d{10}$/.test(q) ? q : '' }) }}>+ {t.addCustomer}</button>
            </div>
          )}
        </section>

        {/* Clothes */}
        <section>
          <div className="flex items-baseline justify-between px-1 mb-2">
            <h2 className="font-bold text-[17px]">{t.clothes}</h2>
            <span className="text-sm font-semibold text-[var(--color-ink-3)]">{count} {t.items}</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {ITEM_KINDS.map((k) => (
              <div key={k} className={`glass rounded-[22px] p-3 ${k === 'other' ? 'col-span-2 flex items-center justify-between' : ''}`}>
                <div className="flex items-center gap-2">
                  <span className="w-10 h-10 rounded-full flex items-center justify-center text-xl" style={{ background: ITEM_TINT[k] }} aria-hidden="true">{ITEM_EMOJI[k]}</span>
                  <span className="font-semibold">{t[k]}</span>
                </div>
                <div className={`${k === 'other' ? '' : 'mt-2'} flex justify-end`}><Stepper value={qty[k]} onChange={(v) => setQty({ ...qty, [k]: v })} label={t[k]} /></div>
              </div>
            ))}
          </div>
        </section>

        {/* Bundle photo */}
        <section className="glass rounded-[26px] p-4">
          <div className="flex items-baseline justify-between mb-2">
            <span className="text-sm font-semibold text-[var(--color-ink-2)]">{t.bundlePhoto} *</span>
            {bundles.length > 0 && <span className="text-xs text-[var(--color-ink-3)]">{bundles.length}/{MAX_BUNDLE}</span>}
          </div>
          {bundles.length === 0 ? (
            <PhotoPick big label={t.takePhoto} onPick={(f) => pick(f, (v) => setBundles([v]))} />
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {bundles.map((b, i) => (
                <div key={b.url} className="relative h-28 rounded-[18px] overflow-hidden bg-white">
                  <img src={b.url} alt={`${t.bundlePhoto} ${i + 1}`} className="w-full h-full object-cover" />
                  <button type="button" aria-label={`${t.remove} ${i + 1}`} onClick={() => setBundles((bs) => bs.filter((x) => x !== b))}
                    className="absolute top-1 right-1 w-9 h-9 rounded-full bg-white/90 text-lg font-bold shadow">×</button>
                </div>
              ))}
              {bundles.length < MAX_BUNDLE && (
                <PhotoPick label={t.addPhoto} onPick={(f) => pick(f, (v) => setBundles((bs) => [...bs, v].slice(0, MAX_BUNDLE)))} />
              )}
            </div>
          )}
        </section>

        {/* Damage */}
        <section className="glass rounded-[26px] p-4">
          <button type="button" className="w-full flex items-center justify-between min-h-[44px]" onClick={() => setShowDamage((v) => !v)} aria-expanded={showDamage}>
            <span className="flex items-center gap-2 font-semibold"><Icon.alert className="text-[var(--color-warn)]" /> {t.damageHint}</span>
            <span className="chip">{showDamage ? '−' : '+'}</span>
          </button>
          {showDamage && (
            <div className="mt-3 space-y-3">
              {items.length === 0 && <p className="text-sm text-[var(--color-ink-3)]">{t.needItem}</p>}
              {items.map(({ kind }) => (
                <div key={kind} className="rounded-2xl bg-white/70 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{ITEM_EMOJI[kind]} {t[kind]} · {t.damaged}</span>
                    <Stepper value={damaged[kind]} onChange={(v) => setDamaged({ ...damaged, [kind]: v })} max={qty[kind]} label={`${t[kind]} ${t.damaged}`} />
                  </div>
                  {damaged[kind] > 0 && (
                    <div className="mt-2">
                      <PhotoPick label={t.closeUp} preview={closeUps[kind]?.url} onPick={(f) => pick(f, (v) => setCloseUps((c) => ({ ...c, [kind]: v })))} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Expected */}
        <section className="glass rounded-[26px] p-4">
          <div className="text-sm font-semibold text-[var(--color-ink-2)] mb-2">{t.expected}</div>
          <div className="grid grid-cols-4 gap-2">
            {[['today', t.today], ['tomorrow', t.tomorrow], ['two', t.twoDays]].map(([c, label]) => (
              <button key={c} type="button" className="chip justify-center px-1 whitespace-nowrap text-[14px]" aria-pressed={chip === c} onClick={() => setChip(c)}>{label}</button>
            ))}
            <button type="button" className="chip justify-center px-1 whitespace-nowrap text-[14px]" aria-pressed={chip === 'custom'}
              onClick={() => { setChip('custom'); try { dateRef.current?.showPicker?.() } catch { /* picker needs a tap */ } }}>
              {chip === 'custom' && isValidExpected(customDate)
                ? new Date(customDate + 'T12:00:00').toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short' })
                : t.pickDate}
            </button>
          </div>
          <input ref={dateRef} type="date" aria-label={t.pickDate} min={isoDate(today)} max={isoDate(maxDate)} value={customDate}
            onChange={(e) => { setCustomDate(e.target.value); setChip('custom') }}
            className={chip === 'custom' ? 'field mt-2' : 'sr-only'} tabIndex={chip === 'custom' ? 0 : -1} />
        </section>

        <ErrorNote error={error} />
      </div>

      <div className="dock fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 bg-gradient-to-t from-[#eef4fa] via-[#eef4fa]/95 to-transparent">
        <div className="mx-auto max-w-[480px]">
          {!ready && <p className="text-center text-sm text-[var(--color-ink-3)] mb-2">{t.needs}: {missing.join(', ')}</p>}
          <button type="button" className="btn btn-primary accent-grad accent-glow w-full text-[17px] min-h-[56px]" disabled={!ready || busy} onClick={send}>
            {busy ? t.sending : <><Icon.whatsapp /> {t.sendReceipt}</>}
          </button>
        </div>
      </div>
    </Screen>
  )
}
