import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ackReceipt, getReceipt } from '../lib/data.js'
import { totalItems, totalDamaged } from '../lib/logic.js'
import { ITEM_EMOJI, ITEM_TINT, Icon, Loading } from '../components/ui.jsx'

// Public page the customer opens from WhatsApp. English only, no login.
const LABEL = { shirt: 'Shirt', pant: 'Pant', saree: 'Saree', bedsheet: 'Bedsheet', other: 'Other' }
const STATUS = {
  received: { text: 'Being washed', cls: 'status-received' },
  ready: { text: 'Ready for pickup', cls: 'status-ready' },
  collected: { text: 'Collected', cls: 'status-collected' },
}
const fmt = (iso, opts) => new Date(iso).toLocaleString('en-IN', opts)

export default function Receipt() {
  const { code } = useParams()
  const [r, setR] = useState(undefined)
  const [photo, setPhoto] = useState(0)
  const [issue, setIssue] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  const load = useCallback(() => getReceipt(code).then(setR).catch(() => setR(null)), [code])
  useEffect(() => { document.documentElement.lang = 'en'; load() }, [load])

  async function ack(kind) {
    setBusy(true)
    setErr(null)
    try { await ackReceipt(code, kind, kind === 'issue' ? note : null); await load() } catch { setErr('Could not save. Please try again.') } finally { setBusy(false) }
  }

  if (r === undefined) return <div className="app-bg"><Loading /></div>
  if (r === null) {
    return (
      <div className="app-bg flex items-center justify-center p-6">
        <div className="glass rounded-3xl p-6 text-center max-w-sm">
          <h1 className="text-xl font-bold">Receipt not found</h1>
          <p className="text-[var(--color-ink-2)] mt-2">Check that you opened the full link from WhatsApp.</p>
        </div>
      </div>
    )
  }

  const count = totalItems(r.items)
  const dmg = totalDamaged(r.items)
  const photos = [...r.photos].sort((a, b) => (a.kind === 'bundle' ? -1 : 1) - (b.kind === 'bundle' ? -1 : 1))
  const st = STATUS[r.status]

  return (
    <div className="app-bg">
      <main className="mx-auto max-w-[480px] px-4 pt-[max(20px,env(safe-area-inset-top))] pb-12 space-y-3">
        {r.is_demo && <div className="rounded-2xl bg-white/60 border border-white px-4 py-2 text-[13px] font-medium text-[var(--color-ink-2)]">Demo receipt with sample data.</div>}

        <header className="text-center pt-2">
          <div className="text-sm text-[var(--color-ink-3)]">Laundry receipt from</div>
          <h1 className="text-[24px] font-extrabold">{r.shop}</h1>
        </header>

        <section className="glass rounded-[28px] p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-[var(--color-ink-2)]">Hi {r.customer_first_name}, your tag</div>
              <div className="big-num mt-1">#{r.tag}</div>
            </div>
            <span className={`${st.cls} rounded-full px-3 py-1.5 text-sm font-bold`}>{st.text}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 mt-5">
            <div className="rounded-2xl bg-white/80 p-3">
              <div className="text-xs text-[var(--color-ink-3)]">Dropped off</div>
              <div className="font-bold">{fmt(r.created_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
            </div>
            <div className="rounded-2xl bg-white/80 p-3">
              <div className="text-xs text-[var(--color-ink-3)]">{r.status === 'received' ? 'Expected ready' : r.status === 'ready' ? 'Ready since' : 'Collected'}</div>
              <div className="font-bold">
                {r.status === 'received' && (r.expected_date ? fmt(r.expected_date, { weekday: 'short', day: 'numeric', month: 'short' }) : '—')}
                {r.status === 'ready' && fmt(r.ready_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                {r.status === 'collected' && fmt(r.collected_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              </div>
            </div>
          </div>
        </section>

        <section className="glass rounded-[26px] p-2">
          <img src={photos[photo]?.url} alt="Photo of your clothes at drop-off" className="w-full h-60 object-cover rounded-[20px] bg-white" />
          {photos.length > 1 && (
            <div className="flex gap-2 mt-2 px-1">
              {photos.map((p, i) => (
                <button key={i} type="button" onClick={() => setPhoto(i)} aria-label={p.kind === 'bundle' ? 'Bundle photo' : 'Damage close-up'} className={`w-14 h-14 rounded-xl overflow-hidden border-2 ${i === photo ? 'border-[var(--color-accent)]' : 'border-white'}`}>
                  <img src={p.url} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
          <p className="text-xs text-[var(--color-ink-3)] px-2 py-2 flex items-center gap-1.5"><Icon.lock /> Photo and count were locked at drop-off and cannot be edited.</p>
        </section>

        <section className="glass rounded-[26px] p-4">
          <div className="flex items-baseline justify-between mb-2">
            <span className="font-bold">Clothes</span>
            <span><span className="text-2xl font-extrabold">{count}</span> <span className="text-sm text-[var(--color-ink-3)]">items</span></span>
          </div>
          <div className="space-y-2">
            {r.items.map((i) => (
              <div key={i.kind} className="rounded-2xl bg-white/80 px-3 py-2.5 flex items-center gap-3">
                <span className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: ITEM_TINT[i.kind] }} aria-hidden="true">{ITEM_EMOJI[i.kind]}</span>
                <span className="flex-1 font-semibold">{LABEL[i.kind]}</span>
                {i.damaged > 0 && <span className="text-xs font-bold text-[var(--color-warn)] bg-amber-50 rounded-full px-2 py-0.5">{i.damaged} already damaged</span>}
                <span className="font-extrabold text-lg">× {i.qty}</span>
              </div>
            ))}
          </div>
          {dmg > 0 && <p className="text-sm text-[var(--color-ink-2)] mt-3">The launderer noted {dmg} item{dmg > 1 ? 's' : ''} as already damaged when dropped off.{photos.some((p) => p.kind === 'damage') ? ' See the close-up photo.' : ''}</p>}
          {r.status === 'collected' && r.returned_count != null && (
            <p className={`text-sm mt-3 font-semibold ${r.returned_count !== count ? 'text-[var(--color-bad)]' : 'text-[var(--color-good)]'}`}>{r.returned_count} of {count} items returned.</p>
          )}
        </section>

        {r.notes.length > 0 && (
          <section className="glass rounded-[26px] p-4">
            <div className="font-bold mb-2">Notes from the launderer</div>
            {r.notes.map((n, i) => (
              <div key={i} className="rounded-2xl bg-white/80 p-3 mb-2">
                <div className="text-xs text-[var(--color-ink-3)]">{fmt(n.created_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
                <div>{n.body}</div>
              </div>
            ))}
          </section>
        )}

        <section className="glass rounded-[26px] p-4">
          {r.customer_ack ? (
            <div className="text-center">
              <div className={`font-bold ${r.customer_ack === 'ok' ? 'text-[var(--color-good)]' : 'text-[var(--color-bad)]'}`}>
                {r.customer_ack === 'ok' ? '✓ You confirmed this receipt' : 'You reported a problem'}
              </div>
              {r.customer_ack_note && <p className="text-[var(--color-ink-2)] mt-1">“{r.customer_ack_note}”</p>}
              <p className="text-xs text-[var(--color-ink-3)] mt-1">{fmt(r.customer_ack_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
            </div>
          ) : (
            <>
              <div className="font-bold">Do the photo and count look right?</div>
              <p className="text-sm text-[var(--color-ink-3)] mt-1">Your answer is saved with this receipt and can't be changed later.</p>
              {issue ? (
                <div className="mt-3 space-y-2">
                  <textarea className="field py-3 min-h-[90px]" maxLength={500} placeholder="What's wrong? For example: I gave 6 shirts, not 5." value={note} onChange={(e) => setNote(e.target.value)} />
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-ghost flex-1" onClick={() => setIssue(false)}>Back</button>
                    <button type="button" className="btn btn-primary flex-1" style={{ background: 'var(--color-bad)' }} disabled={busy} onClick={() => ack('issue')}>Send</button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 mt-3">
                  <button type="button" className="btn btn-primary accent-grad" disabled={busy} onClick={() => ack('ok')}><Icon.check /> Looks right</button>
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setIssue(true)}>Something's wrong</button>
                </div>
              )}
              {err && <p className="text-sm text-[var(--color-bad)] mt-2">{err}</p>}
            </>
          )}
        </section>
      </main>
    </div>
  )
}
