import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLang } from '../lib/i18n.jsx'
import { useSession } from '../lib/session.jsx'
import { listOrders } from '../lib/data.js'
import { hasOpenIssue, isOverdue, isoDate, totalItems } from '../lib/logic.js'
import { ErrorNote, Icon, LangToggle, Loading, OrderCard, Screen } from '../components/ui.jsx'

const DAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_HI = ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि']

export default function Home() {
  const { t, lang } = useLang()
  const { shop } = useSession()
  const nav = useNavigate()
  const [orders, setOrders] = useState(null)
  const [error, setError] = useState(null)
  const [day, setDay] = useState(isoDate(new Date()))
  const [guide, setGuide] = useState(() => {
    try { return localStorage.getItem('guideDone') !== '1' } catch { return true }
  })
  const closeGuide = () => {
    setGuide(false)
    try { localStorage.setItem('guideDone', '1') } catch { /* private mode */ }
  }

  useEffect(() => {
    listOrders().then(setOrders).catch(setError)
  }, [])

  const week = useMemo(() => {
    const today = new Date()
    const start = new Date(today)
    start.setDate(today.getDate() - today.getDay())
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      return d
    })
  }, [])

  const stats = useMemo(() => {
    const o = orders ?? []
    const ready = o.filter((x) => x.status === 'ready')
    return {
      received: o.filter((x) => x.status === 'received').length,
      ready: ready.length,
      readyItems: ready.reduce((s, x) => s + totalItems(x.items), 0),
      overdue: o.filter((x) => isOverdue(x)).length,
      open: o.filter((x) => x.status !== 'collected').length,
      issues: o.filter(hasOpenIssue).length,
    }
  }, [orders])

  const dayOrders = (orders ?? []).filter((o) => isoDate(o.created_at) === day)
  const dayCount = (d) => (orders ?? []).filter((o) => isoDate(o.created_at) === isoDate(d)).length
  const monthLabel = new Date().toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long', year: 'numeric' })
  const pct = stats.open ? Math.round((stats.ready / stats.open) * 100) : 0

  return (
    <Screen>
      <header className="flex items-center justify-between gap-3 px-4 pt-[max(18px,env(safe-area-inset-top))]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 rounded-full accent-grad text-white font-extrabold text-lg flex items-center justify-center border-2 border-white shrink-0">
            {shop?.name?.[0]?.toUpperCase() ?? 'D'}
          </div>
          <div className="min-w-0">
            <div className="text-[12px] text-[var(--color-ink-3)]">{t.goodDay}</div>
            <div className="font-bold truncate">{shop?.name}</div>
          </div>
        </div>
        <LangToggle />
      </header>

      {shop?.is_demo && (
        <div className="mx-4 mt-3 rounded-2xl bg-white/60 border border-white px-4 py-2 text-[12px] font-medium text-[var(--color-ink-2)]">{t.demoBanner}</div>
      )}

      {shop?.is_demo && (
        <details className="glass guide mx-4 mt-3 rounded-[22px]" open={guide} onToggle={(e) => { if (!e.currentTarget.open) closeGuide() }}>
          <summary className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer list-none font-bold">
            {t.howToTitle}
            <svg className="guide-chev shrink-0 text-[var(--color-ink-3)]" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </summary>
          <div className="px-4 pb-4 -mt-1">
            <ol className="space-y-1.5 text-[13px] text-[var(--color-ink-2)] list-decimal pl-5">
              <li>{t.howTo1}</li>
              <li>{t.howTo2}</li>
              <li>{t.howTo3}</li>
              <li>{t.howTo4}</li>
            </ol>
            <button type="button" className="chip mt-3" onClick={(e) => { e.currentTarget.closest('details').open = false; closeGuide() }}>{t.gotIt}</button>
          </div>
        </details>
      )}

      <div className="text-center font-bold mt-5 text-[16px]">{monthLabel}</div>
      <div className="grid grid-cols-7 gap-1 px-3 mt-3" role="tablist" aria-label="Day">
        {week.map((d) => {
          const iso = isoDate(d)
          const sel = iso === day
          const n = dayCount(d)
          return (
            <button key={iso} type="button" role="tab" aria-selected={sel} onClick={() => setDay(iso)} className="flex flex-col items-center gap-1.5 py-1">
              <span className="text-[11px] text-[var(--color-ink-3)] font-medium">{(lang === 'hi' ? DAY_HI : DAY_EN)[d.getDay()]}</span>
              <span className={`w-11 h-11 rounded-full flex items-center justify-center text-[16px] font-semibold ${sel ? 'accent-grad accent-glow text-white' : 'text-[var(--color-ink-2)]'}`}>{d.getDate()}</span>
              <span className={`w-1.5 h-1.5 rounded-full ${n ? 'bg-[var(--color-accent)]' : 'bg-transparent'}`} />
            </button>
          )
        })}
      </div>

      <div className="px-4 mt-3 space-y-3">
        <ErrorNote error={error} />
        {!orders && !error && <Loading />}
        {orders && (
          <>
            {stats.issues > 0 && (
              <button type="button" onClick={() => nav('/orders?f=issues')} className="w-full text-left rounded-[24px] p-4 bg-[#fff6f6] border border-[#fbd5d5] flex items-center gap-3">
                <span className="w-11 h-11 rounded-full bg-[#f47c7c] text-white font-extrabold text-lg flex items-center justify-center shrink-0">{stats.issues}</span>
                <span className="min-w-0">
                  <span className="block font-bold text-[#cc3b3b]">{t.issuesToResolve(stats.issues)}</span>
                  <span className="block text-sm text-[var(--color-ink-2)]">{t.issuesHint}</span>
                </span>
              </button>
            )}
            <button type="button" onClick={() => nav('/orders?f=ready')} className="glass w-full text-left rounded-[28px] p-5">
              <div className="font-semibold text-[var(--color-ink-2)]">{t.readyToCollect}</div>
              <div className="flex items-baseline gap-2 mt-2">
                <span className="big-num">{stats.ready}</span>
                <span className="text-[var(--color-ink-3)] font-medium">{stats.ready === 1 ? t.order : t.orders} · {stats.readyItems} {stats.readyItems === 1 ? t.item : t.items}</span>
              </div>
              <div className="mt-4 h-3.5 rounded-full bg-[repeating-linear-gradient(135deg,#e2eef2_0_6px,#f2f8f9_6px_12px)] overflow-hidden" aria-hidden="true">
                <div className="h-full rounded-full accent-grad" style={{ width: `${Math.max(pct, stats.ready ? 8 : 0)}%` }} />
              </div>
            </button>

            <div className="flex gap-2">
              {[
                ['received', t.received, stats.received, 'var(--color-accent)'],
                ['ready', t.ready, stats.ready, 'var(--color-good)'],
                ['overdue', t.overdueShort, stats.overdue, 'var(--color-warn)'],
              ].map(([f, label, n, color]) => (
                <button key={f} type="button" onClick={() => nav(`/orders?f=${f}`)} className="glass flex-1 min-w-0 rounded-[16px] px-3 py-2.5 text-left flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color, opacity: n ? 1 : 0.3 }} />
                  <span className="text-[12px] font-semibold text-[var(--color-ink-2)] leading-tight truncate flex-1">{label}</span>
                  <span className="text-[16px] font-extrabold leading-none">{n}</span>
                </button>
              ))}
            </div>

            <button type="button" onClick={() => nav('/search')} className="glass w-full rounded-full flex items-center gap-3 px-4 h-14 text-[var(--color-ink-3)]">
              <Icon.search /> <span>{t.searchPlaceholder}</span>
            </button>

            <div className="flex items-center justify-between pt-2">
              <h2 className="font-bold text-[16px]">
                {t.dropoffs} · {new Date(day + 'T12:00:00').toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short' })}
              </h2>
              <button type="button" onClick={() => nav('/orders')} className="chip">{t.viewAll}</button>
            </div>
            {dayOrders.length === 0 && <p className="text-[var(--color-ink-3)] text-center py-6">{t.noOrders}</p>}
            {dayOrders.map((o) => <OrderCard key={o.id} order={o} onClick={() => nav(`/orders/${o.id}`)} />)}
          </>
        )}
      </div>
    </Screen>
  )
}
