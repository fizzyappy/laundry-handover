import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useLang } from '../lib/i18n.jsx'
import { useSession } from '../lib/session.jsx'
import { addNote, getOrder, handOver, markReady, resolveIssue } from '../lib/data.js'
import {
  DEMO_PHONES, daysSince, firstName, hasOpenIssue, pickupMessage, publicOrigin, readyMessage, receiptUrl, reminderMessage,
  resolvedMessage, totalItems, waLink,
} from '../lib/logic.js'
import { DamageThumbs, ErrorNote, ITEM_EMOJI, ITEM_TINT, Icon, Loading, MessagePreview, PhotoZoom, Screen, SmsLink, StatusPill, TopBar } from '../components/ui.jsx'

const fmt = (iso, lang) =>
  iso ? new Date(iso).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : null

export default function OrderDetail() {
  const { id } = useParams()
  const { t, lang } = useLang()
  const { shop } = useSession()
  const [o, setO] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [handing, setHanding] = useState(false)
  const [returned, setReturned] = useState(0)
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState(0)
  const [zoom, setZoom] = useState(null)
  const [copied, setCopied] = useState(false)
  const [handed, setHanded] = useState(false) // hand-over just confirmed: offer the pickup message
  const [answer, setAnswer] = useState('')
  const [update, setUpdate] = useState(null) // text of the update just saved, to send on WhatsApp

  const load = useCallback(() => getOrder(id).then((x) => { setO(x); setReturned(totalItems(x.items)) }).catch(setError), [id])
  useEffect(() => { load() }, [load])

  if (!o) return <Screen><TopBar title={t.tag} />{error ? <div className="px-4"><ErrorNote error={error} /></div> : <Loading />}</Screen>

  const count = totalItems(o.items)
  const photos = o.photos.filter((p) => p.kind === 'bundle')
  const readyDays = o.ready_at ? daysSince(o.ready_at) : 0
  const who = { shop: shop.name, firstName: firstName(o.customer.name), orderNo: o.order_no, count }
  const readyText = readyDays >= 2 ? reminderMessage({ ...who, days: readyDays }) : readyMessage(who)
  const readyWa = waLink(o.customer.phone, readyText)
  const demoPhone = DEMO_PHONES.has(o.customer.phone)
  const receiptWa = receiptUrl(publicOrigin(), o.receipt_code)
  const pickupText = o.status === 'collected' ? pickupMessage({ ...who, returned: o.returned_count, url: receiptWa }) : ''
  const openIssue = hasOpenIssue(o)
  const reports = [
    o.customer_ack === 'issue' && [t.atDropoff, o.customer_ack_note, o.customer_ack_at],
    o.pickup_ack === 'issue' && [t.atPickup, o.pickup_ack_note, o.pickup_ack_at],
  ].filter(Boolean)
  const ackLine = (ack, okText, issueText) => (
    <span className={`font-bold ${ack === 'ok' ? 'text-[var(--color-good)]' : ack === 'issue' ? 'text-[var(--color-bad)]' : 'text-[var(--color-ink-3)]'}`}>
      {ack === 'ok' ? `✓ ${okText}` : ack === 'issue' ? `! ${issueText}` : t.ackNone}
    </span>
  )

  async function act(fn) {
    setBusy(true)
    setError(null)
    try { await fn(); await load() } catch (e) { setError(e) } finally { setBusy(false) }
  }

  return (
    <Screen nav={false}>
      <TopBar title={`${t.tag} #${o.tag}`} right={<StatusPill status={o.status} />} />
      <div className={`px-4 space-y-3 ${o.status === 'ready' ? 'pb-96' : 'pb-44'}`}>
        {/* Photos */}
        <div className="glass rounded-[26px] p-2">
          <button type="button" className="block w-full" onClick={() => setZoom(photos[photo]?.url)} aria-label={t.bundlePhoto}>
            <img src={photos[photo]?.url} alt={t.bundlePhoto} className="w-full h-56 object-cover rounded-[20px] bg-white" />
          </button>
          {photos.length > 1 && (
            <div className="flex gap-2 mt-2 px-1">
              {photos.map((p, i) => (
                <button key={i} type="button" onClick={() => setPhoto(i)} aria-label={`${t.bundlePhoto} ${i + 1}`} className={`w-14 h-14 rounded-xl overflow-hidden border-2 ${i === photo ? 'border-[var(--color-accent)]' : 'border-white'}`}>
                  <img src={p.url} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Badges */}
        <div className="flex flex-wrap gap-2">
          <span className="glass rounded-full px-3 py-1.5 text-[13px] font-bold">{t.orderNo} #{o.order_no}</span>
          <span className="glass rounded-full px-3 py-1.5 text-[13px] font-semibold text-[var(--color-ink-2)] flex items-center gap-1.5"><Icon.lock /> {t.locked}</span>
          {o.mismatch && <span className="rounded-full px-3 py-1.5 text-[13px] font-bold bg-red-50 text-[var(--color-bad)]">{t.mismatch}: {o.returned_count}/{count}</span>}
        </div>

        {/* A problem the customer reported: answer it and close it */}
        {openIssue && (
          <div className="glass rounded-[26px] p-4 border-2 border-red-200" id="issue">
            <div className="font-bold text-[var(--color-bad)] flex items-center gap-2"><Icon.alert /> {t.issueTitle}</div>
            {reports.map(([when, text, at]) => (
              <div key={when} className="rounded-2xl bg-white/80 p-3 mt-2">
                <div className="text-xs text-[var(--color-ink-3)]">{when} · {fmt(at, lang)}</div>
                <div>{text ? `“${text}”` : '—'}</div>
              </div>
            ))}
            <label className="block text-sm font-semibold text-[var(--color-ink-2)] mt-3 mb-1" htmlFor="answer">{t.resolveHint}</label>
            <textarea id="answer" className="field py-3 min-h-[80px]" maxLength={400} placeholder={t.resolvePlaceholder} value={answer} onChange={(e) => setAnswer(e.target.value)} />
            <button type="button" className="btn btn-primary accent-grad w-full mt-2" disabled={!answer.trim() || busy}
              onClick={() => act(async () => { await resolveIssue(o.id, answer); setUpdate(answer.trim()); setAnswer('') })}>
              <Icon.check /> {t.resolve}
            </button>
          </div>
        )}
        {update && (
          <div className="glass rounded-[26px] p-4 border-2 border-green-200">
            <div className="font-bold text-[var(--color-good)]">✓ {t.resolved}</div>
            {(() => {
              const text = resolvedMessage({ ...who, note: update, url: receiptWa })
              return (
                <>
                  <div className="mt-2"><MessagePreview text={text} demo={demoPhone} /></div>
                  <a href={waLink(o.customer.phone, text)} target="_blank" rel="noopener" className="btn btn-primary w-full mt-3" style={{ background: '#25d366' }}>
                    <Icon.whatsapp /> {t.sendUpdate}
                  </a>
                  <SmsLink phone={o.customer.phone} text={text} />
                </>
              )
            })()}
          </div>
        )}

        {/* Customer */}
        <div className="glass rounded-[26px] p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm text-[var(--color-ink-3)]">{t.customer}</div>
            <div className="font-bold text-lg truncate">{o.customer.name}</div>
            <div className="text-sm text-[var(--color-ink-3)]">{o.customer.room ? `${o.customer.room} · ` : ''}{o.customer.phone}</div>
          </div>
          <a className="icon-btn text-[#25d366]" href={waLink(o.customer.phone, '')} target="_blank" rel="noopener" aria-label="WhatsApp"><Icon.whatsapp /></a>
        </div>

        {/* Items */}
        <div className="glass rounded-[26px] p-4">
          <div className="flex items-baseline justify-between mb-2">
            <span className="font-bold">{t.clothes}</span>
            <span><span className="text-2xl font-extrabold">{count}</span> <span className="text-sm text-[var(--color-ink-3)]">{t.items}</span></span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {o.items.map((i) => (
              <div key={i.kind} className="rounded-2xl bg-white/80 p-3 flex items-start gap-2">
                <span className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: ITEM_TINT[i.kind] }} aria-hidden="true">{ITEM_EMOJI[i.kind]}</span>
                <div>
                  <div className="font-semibold leading-tight">{t[i.kind]} × {i.qty}</div>
                  {i.damaged > 0 && <div className="text-xs font-bold text-[var(--color-warn)]">{i.damaged} {t.damaged}</div>}
                  <DamageThumbs photos={o.photos} kind={i.kind} label={`${t[i.kind]} ${t.closeUp}`} onOpen={setZoom} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* What the customer said, at both ends */}
        <div className="glass rounded-[26px] p-4">
          <div className="font-bold mb-2">{t.customerSaid}</div>
          <div className="flex items-start justify-between gap-3">
            <span className="text-sm text-[var(--color-ink-3)] pt-0.5">{t.atDropoff}</span>
            <div className="text-right">
              {ackLine(o.customer_ack, t.ackOk, t.ackIssue)}
              {o.customer_ack_note && <p className="text-sm text-[var(--color-ink-2)]">“{o.customer_ack_note}”</p>}
            </div>
          </div>
          {o.status === 'collected' && (
            <div className="flex items-start justify-between gap-3 mt-2">
              <span className="text-sm text-[var(--color-ink-3)] pt-0.5">{t.atPickup}</span>
              <div className="text-right">
                {ackLine(o.pickup_ack, t.pickupOk, t.pickupIssue)}
                {o.pickup_ack_note && <p className="text-sm text-[var(--color-ink-2)]">“{o.pickup_ack_note}”</p>}
              </div>
            </div>
          )}
          {o.issue_resolved_at && <p className="mt-2 text-sm font-semibold text-[var(--color-good)]">✓ {t.resolved} · {fmt(o.issue_resolved_at, lang)}</p>}
          {o.status === 'collected' && !o.pickup_ack && !handed && (
            <a href={waLink(o.customer.phone, pickupText)} target="_blank" rel="noopener" className="btn btn-ghost w-full mt-3"><Icon.whatsapp /> {t.sendPickup}</a>
          )}
          <button type="button" className="chip mt-3" onClick={() => { navigator.clipboard?.writeText(receiptWa); setCopied(true) }}>{copied ? `✓ ${t.copied}` : t.copyLink}</button>
        </div>

        {/* Timeline */}
        <div className="glass rounded-[26px] p-4">
          <div className="font-bold mb-3">{t.timeline}</div>
          <ol className="space-y-3">
            {[
              [t.timeReceived, o.created_at],
              [t.timeReady, o.ready_at],
              [t.timeCollected, o.collected_at, o.returned_count != null ? `${o.returned_count} ${t.returned}` : null],
              ...(o.issue_resolved_at ? [[t.resolved, o.issue_resolved_at]] : []),
            ].map(([label, at, extra]) => (
              <li key={label} className="flex items-center gap-3">
                <span className={`w-3 h-3 rounded-full ${at ? 'accent-grad' : 'bg-[#d5e2ec]'}`} />
                <span className={`flex-1 font-medium ${at ? '' : 'text-[var(--color-ink-3)]'}`}>{label}</span>
                <span className="text-sm text-[var(--color-ink-3)]">{fmt(at, lang) ?? '—'}{extra ? ` · ${extra}` : ''}</span>
              </li>
            ))}
          </ol>
        </div>

        {/* Notes */}
        <div className="glass rounded-[26px] p-4">
          <div className="font-bold mb-2 flex items-center gap-2"><Icon.note /> {t.notes}</div>
          {[...o.notes].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((n) => (
            <div key={n.id} className="rounded-2xl bg-white/80 p-3 mb-2">
              <div className="text-xs text-[var(--color-ink-3)]">{fmt(n.created_at, lang)}</div>
              <div>{n.body}</div>
            </div>
          ))}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) act(async () => { await addNote(o.id, note); setNote('') }) }}>
            <input className="field" placeholder={t.addNote} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            <button type="submit" className="btn btn-ghost shrink-0" disabled={!note.trim() || busy}>{t.save}</button>
          </form>
        </div>

        <ErrorNote error={error} />
      </div>

      {/* Actions */}
      {o.status !== 'collected' && (
        <div className="fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 bg-gradient-to-t from-[#eef4fa] via-[#eef4fa]/95 to-transparent">
          <div className="mx-auto max-w-[480px] space-y-2">
            {o.status === 'received' && (
              <button type="button" className="btn btn-primary accent-grad accent-glow w-full min-h-[56px] text-[17px]" disabled={busy} onClick={() => act(() => markReady(o.id))}>
                <Icon.check /> {t.markReady}
              </button>
            )}
            {o.status === 'ready' && (
              <div className="glass rounded-[22px] p-3"><MessagePreview text={readyText} demo={demoPhone} /></div>
            )}
            {o.status === 'ready' && (
              <a href={readyWa} target="_blank" rel="noopener" className="btn btn-primary w-full min-h-[56px] text-[17px]" style={{ background: '#25d366' }}>
                <Icon.whatsapp /> {readyDays >= 2 ? t.remind : t.shareReady}
              </a>
            )}
            {o.status === 'ready' && <SmsLink phone={o.customer.phone} text={readyText} className="-my-1" />}
            <button type="button" className="btn btn-ghost w-full" disabled={busy} onClick={() => setHanding(true)}>{t.pickup}</button>
          </div>
        </div>
      )}

      <PhotoZoom url={zoom} alt={t.bundlePhoto} onClose={() => setZoom(null)} />

      {/* Hand-over sheet */}
      {handing && handed && o.status === 'collected' && (
        <div className="fixed inset-0 z-30 bg-[#0f1d2b]/40 flex items-end" role="dialog" aria-modal="true" aria-label={t.handedOver}>
          <div className="sheet-bg w-full max-w-[480px] mx-auto rounded-t-[30px] p-5 pb-[max(20px,env(safe-area-inset-bottom))] min-h-0">
            <div className="w-10 h-1.5 rounded-full bg-[#c8d7e3] mx-auto mb-4" />
            <h2 className="text-xl font-extrabold flex items-center gap-2"><span className="text-[var(--color-good)]"><Icon.check /></span> {t.handedOver}</h2>
            <p className="text-sm text-[var(--color-ink-3)] mt-1">{t.handedHint}</p>
            <div className="mt-3"><MessagePreview text={pickupText} demo={demoPhone} /></div>
            <a href={waLink(o.customer.phone, pickupText)} target="_blank" rel="noopener" className="btn btn-primary w-full min-h-[56px] mt-4 text-[17px]" style={{ background: '#25d366' }}>
              <Icon.whatsapp /> {t.sendPickup}
            </a>
            <SmsLink phone={o.customer.phone} text={pickupText} />
            <button type="button" className="btn btn-ghost w-full mt-2" onClick={() => { setHanding(false); setHanded(false) }}>{t.done}</button>
          </div>
        </div>
      )}
      {handing && !handed && (
        <div className="fixed inset-0 z-30 bg-[#0f1d2b]/40 flex items-end" role="dialog" aria-modal="true" aria-label={t.pickup} onClick={() => setHanding(false)}>
          <div className="sheet-bg w-full max-w-[480px] mx-auto rounded-t-[30px] p-5 pb-[max(20px,env(safe-area-inset-bottom))] min-h-0" onClick={(e) => e.stopPropagation()}>
            <div className="w-10 h-1.5 rounded-full bg-[#c8d7e3] mx-auto mb-4" />
            <h2 className="text-xl font-extrabold">{t.pickup} · #{o.tag}</h2>
            <img src={photos[0]?.url} alt={t.bundlePhoto} className="w-full h-40 object-cover rounded-[20px] mt-3" />
            <div className="glass rounded-[22px] p-4 mt-3 flex items-center justify-between">
              <span className="text-[var(--color-ink-2)] font-semibold">{t.intakeCount}</span>
              <span className="text-2xl font-extrabold">{count}</span>
            </div>
            <div className="glass rounded-[22px] p-4 mt-3">
              <div className="font-semibold mb-2">{t.confirmCount}</div>
              <div className="flex items-center justify-between">
                <span className={`big-num ${returned !== count ? 'text-[var(--color-bad)]' : ''}`}>{returned}</span>
                <div className="flex gap-2">
                  <button type="button" className="w-12 h-12 rounded-full bg-white border border-[#d8e5f0] text-2xl font-bold" onClick={() => setReturned((r) => Math.max(0, r - 1))} aria-label="−">−</button>
                  <button type="button" className="w-12 h-12 rounded-full accent-grad text-white text-2xl font-bold" onClick={() => setReturned((r) => r + 1)} aria-label="+">+</button>
                </div>
              </div>
              {returned !== count && <p className="mt-2 text-sm font-semibold text-[var(--color-bad)]">{t.mismatch}: {returned}/{count}</p>}
            </div>
            <button type="button" className="btn btn-primary accent-grad accent-glow w-full min-h-[56px] mt-4 text-[17px]" disabled={busy} onClick={() => act(async () => { await handOver(o.id, returned); setHanded(true) })}>
              {t.confirm}
            </button>
          </div>
        </div>
      )}
    </Screen>
  )
}
