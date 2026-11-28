import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLang } from '../lib/i18n.jsx'
import { useSession } from '../lib/session.jsx'
import { listOrders, markReady } from '../lib/data.js'
import { DEMO_PHONES, firstName, hasOpenIssue, isOverdue, readyMessage, totalItems, waLink } from '../lib/logic.js'
import { ErrorNote, Icon, Loading, OrderCard, Screen, TopBar } from '../components/ui.jsx'

export const FILTERS = {
  all: () => true,
  received: (o) => o.status === 'received',
  ready: (o) => o.status === 'ready',
  collected: (o) => o.status === 'collected',
  overdue: (o) => isOverdue(o),
  issues: hasOpenIssue,
}

export default function Orders() {
  const { t } = useLang()
  const { shop } = useSession()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const f = FILTERS[params.get('f')] ? params.get('f') : 'all'
  const [orders, setOrders] = useState(null)
  const [error, setError] = useState(null)
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState(new Set())
  const [queue, setQueue] = useState(null) // orders just marked ready, to message one by one
  const [done, setDone] = useState(new Set())
  const [busy, setBusy] = useState(false)

  const load = () => listOrders().then(setOrders).catch(setError)
  useEffect(() => { load() }, [])

  const shown = (orders ?? []).filter(FILTERS[f])
  const label = { all: t.all, received: t.received, ready: t.ready, collected: t.collected, overdue: t.overdue, issues: t.issues }
  const canSelect = shown.some((o) => o.status === 'received')

  function toggle(o) {
    if (o.status !== 'received') return
    const next = new Set(picked)
    next.has(o.id) ? next.delete(o.id) : next.add(o.id)
    setPicked(next)
  }

  // Drying finishes in batches, so several orders become ready at once.
  async function markPickedReady() {
    setBusy(true)
    setError(null)
    try {
      const list = shown.filter((o) => picked.has(o.id))
      for (const o of list) await markReady(o.id)
      setQueue(list)
      setDone(new Set())
      setSelecting(false)
      setPicked(new Set())
      await load()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen nav={!selecting}>
      <TopBar
        title={t.orders.charAt(0).toUpperCase() + t.orders.slice(1)}
        back={false}
        right={canSelect || selecting ? (
          <button type="button" className="chip" aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setPicked(new Set()) }}>
            {selecting ? t.cancel : t.select}
          </button>
        ) : undefined}
      />
      <div className="flex gap-2 overflow-x-auto no-scrollbar px-4 pb-3" role="tablist">
        {Object.keys(FILTERS).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={f === k} aria-pressed={f === k} className="chip shrink-0" onClick={() => setParams(k === 'all' ? {} : { f: k }, { replace: true })}>
            {label[k]}
            {orders && <span className="opacity-70">{orders.filter(FILTERS[k]).length}</span>}
          </button>
        ))}
      </div>
      <div className={`px-4 space-y-3 ${selecting ? 'pb-28' : ''}`}>
        <ErrorNote error={error} />
        {!orders && !error && <Loading />}
        {orders && shown.length === 0 && <p className="text-center text-[var(--color-ink-3)] py-10">{t.noOrders}</p>}
        {shown.map((o) =>
          selecting
            ? (o.status === 'received' && <OrderCard key={o.id} order={o} selected={picked.has(o.id)} onClick={() => toggle(o)} />)
            : <OrderCard key={o.id} order={o} onClick={() => nav(`/orders/${o.id}`)} />,
        )}
      </div>

      {selecting && (
        <div className="dock fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 bg-gradient-to-t from-[#eef8fb] via-[#eef8fb]/95 to-transparent">
          <div className="mx-auto max-w-[480px]">
            <button type="button" className="btn btn-primary accent-grad accent-glow w-full min-h-[56px] text-[17px]" disabled={!picked.size || busy} onClick={markPickedReady}>
              <Icon.check /> {t.markReadyN(picked.size)}
            </button>
          </div>
        </div>
      )}

      {queue && (
        <div className="fixed inset-0 z-30 bg-[#033954]/40 flex items-end overlay-in" role="dialog" aria-modal="true" aria-label={t.sendQueue}>
          <div className="sheet-bg sheet-in w-full max-w-[480px] mx-auto rounded-t-[30px] p-5 pb-[max(20px,env(safe-area-inset-bottom))] max-h-[85dvh] min-h-0 overflow-y-auto">
            <div className="w-10 h-1.5 rounded-full bg-[#c3dbe3] mx-auto mb-4" />
            <h2 className="text-xl font-extrabold">{t.sendQueue}</h2>
            <p className="text-sm text-[var(--color-ink-3)] mt-1">{t.sendQueueHint}</p>
            <div className="space-y-2 mt-4">
              {queue.map((o) => {
                const text = readyMessage({ shop: shop.name, firstName: firstName(o.customer.name), orderNo: o.order_no, count: totalItems(o.items) })
                const sent = done.has(o.id)
                return (
                  <a key={o.id} href={waLink(o.customer.phone, text)} target="_blank" rel="noopener"
                    onClick={() => setDone((d) => new Set(d).add(o.id))}
                    className={`glass rounded-[20px] p-3 flex items-center gap-3 ${sent ? 'opacity-60' : ''}`}>
                    <span className="w-12 h-12 rounded-2xl bg-[var(--color-sky-50)] flex items-center justify-center font-extrabold text-sm">#{o.order_no}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold truncate">{o.customer.name}</span>
                      <span className="block text-sm text-[var(--color-ink-3)]">{totalItems(o.items)} {t.items}{DEMO_PHONES.has(o.customer.phone) ? ' · demo' : ''}</span>
                    </span>
                    <span className={`w-11 h-11 rounded-full flex items-center justify-center text-white ${sent ? 'bg-[var(--color-good)]' : ''}`} style={sent ? undefined : { background: '#25d366' }}>
                      {sent ? <Icon.check /> : <Icon.whatsapp />}
                    </span>
                  </a>
                )
              })}
            </div>
            <button type="button" className="btn btn-ghost w-full mt-4" onClick={() => setQueue(null)}>{t.done}</button>
          </div>
        </div>
      )}
    </Screen>
  )
}
