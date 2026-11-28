import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useLang } from '../lib/i18n.jsx'
import { totalItems, daysSince, hasOpenIssue, isOverdue, smsLink } from '../lib/logic.js'

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }
export const Icon = {
  home: (p) => <svg viewBox="0 0 24 24" width="24" height="24" {...S} {...p}><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>,
  list: (p) => <svg viewBox="0 0 24 24" width="24" height="24" {...S} {...p}><rect x="4" y="3" width="16" height="18" rx="3" /><path d="M8 8h8M8 12h8M8 16h5" /></svg>,
  plus: (p) => <svg viewBox="0 0 24 24" width="26" height="26" {...S} strokeWidth="2.4" {...p}><path d="M12 5v14M5 12h14" /></svg>,
  search: (p) => <svg viewBox="0 0 24 24" width="24" height="24" {...S} {...p}><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>,
  shop: (p) => <svg viewBox="0 0 24 24" width="24" height="24" {...S} {...p}><path d="M4 9l1.5-5h13L20 9M4 9h16v11H4zM9 20v-6h6v6" /></svg>,
  back: (p) => <svg viewBox="0 0 24 24" width="22" height="22" {...S} {...p}><path d="M15 5l-7 7 7 7" /></svg>,
  camera: (p) => <svg viewBox="0 0 24 24" width="26" height="26" {...S} {...p}><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="4" /></svg>,
  check: (p) => <svg viewBox="0 0 24 24" width="22" height="22" {...S} strokeWidth="2.4" {...p}><path d="M5 12l5 5L20 7" /></svg>,
  alert: (p) => <svg viewBox="0 0 24 24" width="20" height="20" {...S} {...p}><path d="M12 3l10 18H2z" /><path d="M12 10v5M12 18v.5" /></svg>,
  lock: (p) => <svg viewBox="0 0 24 24" width="16" height="16" {...S} {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>,
  whatsapp: (p) => <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" {...p}><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z" /></svg>,
  logout: (p) => <svg viewBox="0 0 24 24" width="22" height="22" {...S} {...p}><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" /></svg>,
  note: (p) => <svg viewBox="0 0 24 24" width="18" height="18" {...S} {...p}><path d="M5 4h14v12l-4 4H5z" /><path d="M15 20v-4h4" /></svg>,
}

export const ITEM_EMOJI = { shirt: '👕', pant: '👖', saree: '🥻', bedsheet: '🛏️', other: '🧺' }
export const ITEM_TINT = { shirt: '#e1f5fb', pant: '#e9ecfb', saree: '#fde9f2', bedsheet: '#e6f6ec', other: '#fdf3e2' }

export function LangToggle() {
  const { lang, setLang } = useLang()
  return (
    <div role="group" aria-label="Language" className="glass flex rounded-full p-1 text-sm font-semibold">
      {[['hi', 'हिं'], ['en', 'EN']].map(([code, label]) => (
        <button
          key={code}
          type="button"
          onClick={() => setLang(code)}
          aria-pressed={lang === code}
          className={`min-w-[44px] h-[38px] rounded-full px-3 ${lang === code ? 'accent-grad text-white shadow' : 'text-[var(--color-ink-2)]'}`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export function TopBar({ title, back = true, right }) {
  const nav = useNavigate()
  const { t } = useLang()
  return (
    <header className="flex items-center justify-between gap-3 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-3">
      {back ? (
        <button type="button" className="icon-btn" onClick={() => nav(-1)} aria-label={t.back}>
          <Icon.back />
        </button>
      ) : <span className="w-11" />}
      <h1 className="text-[17px] font-bold flex-1 min-w-0 flex items-center justify-center gap-2">
        <img src="/logo.png" alt="" width="26" height="26" className="w-[26px] h-[26px] rounded-[8px] shrink-0" />
        <span className="truncate">{title}</span>
      </h1>
      {right ?? <span className="w-11" />}
    </header>
  )
}

// The bottom bar lives once at app level (see App.jsx), so it never re-mounts
// between screens and its bubble can glide. Each screen just says if it wants it.
let navWanted = false
const navSubs = new Set()
const setNavWanted = (v) => { if (navWanted !== v) { navWanted = v; navSubs.forEach((f) => f()) } }
const useNavWanted = () => useSyncExternalStore((f) => { navSubs.add(f); return () => navSubs.delete(f) }, () => navWanted)

export function Screen({ children, nav = true }) {
  useLayoutEffect(() => { setNavWanted(nav) }, [nav])
  return (
    <div className="app-bg">
      <div className={`page-enter mx-auto max-w-[480px] ${nav ? 'pb-32' : 'pb-10'}`}>{children}</div>
    </div>
  )
}

export function BottomNav() {
  const { t } = useLang()
  const { pathname } = useLocation()
  const wanted = useNavWanted()
  const bar = useRef(null)
  const refs = useRef({})
  const [box, setBox] = useState(null) // where the white bubble sits
  const [animate, setAnimate] = useState(false)
  const tabs = ['/', '/orders', '/search', '/shop']
  const active = tabs.find((to) => (to === '/' ? pathname === '/' : pathname.startsWith(to)))
  const offApp = pathname.startsWith('/login') || pathname.startsWith('/r/')
  const show = wanted && !offApp

  useEffect(() => { if (offApp) setNavWanted(false) }, [offApp])

  useLayoutEffect(() => {
    const measure = () => {
      const el = active && refs.current[active]
      if (!el || !bar.current) return
      const b = bar.current.getBoundingClientRect(), r = el.getBoundingClientRect()
      setBox({ x: r.left - b.left - bar.current.clientLeft, y: r.top - b.top - bar.current.clientTop, w: r.width, h: r.height })
    }
    measure()
    const id = setTimeout(() => setAnimate(true), 60) // glide only after the first position is painted
    window.addEventListener('resize', measure)
    return () => { clearTimeout(id); window.removeEventListener('resize', measure) }
  }, [active, show])

  const item = (to, label, I) => (
    <NavLink
      ref={(el) => { refs.current[to] = el }}
      to={to}
      end={to === '/'}
      aria-label={label}
      tabIndex={show ? 0 : -1}
      className={({ isActive }) => `relative z-10 w-12 h-12 rounded-full flex items-center justify-center ${isActive ? 'text-[var(--color-ink)]' : 'text-[var(--color-ink-3)]'}`}
    >
      <I />
    </NavLink>
  )
  return (
    <nav aria-hidden={!show} className={`nav-wrap fixed inset-x-0 bottom-0 z-20 flex justify-center pb-[max(14px,env(safe-area-inset-bottom))] pointer-events-none ${show ? 'nav-on' : ''}`}>
      <div ref={bar} className={`glass relative flex items-center gap-2 rounded-full px-3 py-2 ${show ? 'pointer-events-auto' : ''}`} style={{ background: 'rgba(225,242,247,.82)' }}>
        {box && active && (
          <span className="nav-bubble" aria-hidden="true" style={{ width: box.w, height: box.h, top: box.y, left: 0, transform: `translateX(${box.x}px)`, transition: animate ? undefined : 'none' }} />
        )}
        {item('/', t.home, Icon.home)}
        {item('/orders', t.orders, Icon.list)}
        <NavLink to="/new" aria-label={t.newOrder} tabIndex={show ? 0 : -1} className="relative z-10 accent-grad accent-glow w-16 h-16 -my-3 mx-1 rounded-full flex items-center justify-center text-white border-4 border-white/70 active:scale-95">
          <Icon.plus />
        </NavLink>
        {item('/search', t.search, Icon.search)}
        {item('/shop', t.shop, Icon.shop)}
      </div>
    </nav>
  )
}

export function StatusPill({ status }) {
  const { t } = useLang()
  return <span className={`status-${status} rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap`}>{t[status]}</span>
}

export function OrderCard({ order, onClick, selected }) {
  const { t } = useLang()
  const count = totalItems(order.items ?? [])
  const overdue = isOverdue(order)
  return (
    <button type="button" onClick={onClick} aria-pressed={selected ?? undefined} className={`glass w-full text-left rounded-[22px] p-4 flex items-center gap-4 active:scale-[0.99] transition ${selected ? 'ring-2 ring-[var(--color-accent)]' : ''}`}>
      {selected !== undefined && (
        <span className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center border-2 ${selected ? 'accent-grad border-transparent text-white' : 'border-[#b3d3de] bg-white'}`} aria-hidden="true">
          {selected && <Icon.check width="16" height="16" />}
        </span>
      )}
      <div className="w-14 h-14 shrink-0 rounded-2xl bg-[var(--color-sky-50)] border border-white flex flex-col items-center justify-center">
        <span className="text-[10px] font-semibold text-[var(--color-ink-3)] uppercase">{t.orderNo}</span>
        <span className="text-lg font-extrabold leading-none">{order.order_no}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-semibold truncate">{order.customer?.name}</div>
        <div className="text-sm text-[var(--color-ink-3)] truncate">
          {count} {count === 1 ? t.item : t.items}
          {order.customer?.room ? ` · ${order.customer.room}` : ''} · {t.daysAgo(daysSince(order.created_at))}
        </div>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {order.mismatch && <span className="rounded-full px-2 py-0.5 text-[11px] font-bold bg-red-50 text-[var(--color-bad)]">{t.mismatch}</span>}
          {overdue && <span className="rounded-full px-2 py-0.5 text-[11px] font-bold bg-amber-50 text-[var(--color-warn)]">{t.overdue}</span>}
          {hasOpenIssue(order) && <span className="rounded-full px-2 py-0.5 text-[11px] font-bold bg-red-50 text-[var(--color-bad)]">{t.issueOpen}</span>}
        </div>
      </div>
      <StatusPill status={order.status} />
    </button>
  )
}

export function Loading() {
  return (
    <div className="flex justify-center py-16" role="status" aria-label="Loading">
      <div className="w-8 h-8 rounded-full border-4 border-sky-200 border-t-[var(--color-accent)] animate-spin" />
    </div>
  )
}

export function ErrorNote({ error }) {
  const { t } = useLang()
  if (!error) return null
  return (
    <div role="alert" className="rounded-2xl bg-red-50 border border-red-100 text-[var(--color-bad)] px-4 py-3 text-sm font-medium">
      {friendlyError(error, t)}
    </div>
  )
}

export function friendlyError(error, t) {
  const msg = String(error?.message ?? error)
  if (/orders_open_tag_unique/.test(msg)) return t.errTagUsed
  if (/Invalid login credentials/i.test(msg)) return t.errWrongPin
  if (/already registered|already exists/i.test(msg) && !/customers/.test(msg)) return t.errShopExists
  if (/customers_phone_per_shop/.test(msg)) return t.errCustomerExists
  if (/Anonymous sign-ins are disabled/i.test(msg)) return t.errDemoOff
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return t.errNetwork
  if (/^[a-z].{3,120}$/.test(msg)) return msg
  return t.errorGeneric
}

// Shows the exact WhatsApp text before it is sent.
export function MessagePreview({ text, demo }) {
  const { t } = useLang()
  return (
    <div className="w-full text-left">
      <div className="text-xs font-semibold text-[var(--color-ink-3)] mb-1">{t.messagePreview}</div>
      <div className="rounded-[18px] rounded-tl-md bg-[#dcf8c6] px-4 py-3 text-[14px] leading-snug text-[#111b21] shadow-sm break-words">{text}</div>
      {demo && <div className="text-xs text-[var(--color-ink-3)] mt-1">{t.demoWaNote}</div>}
    </div>
  )
}

// Tap a photo to see it full screen.
export function PhotoZoom({ url, alt, onClose }) {
  if (!url) return null
  return (
    <div className="fixed inset-0 z-40 bg-[#033954]/85 flex items-center justify-center p-4 overlay-in" role="dialog" aria-modal="true" aria-label={alt} onClick={onClose}>
      <img src={url} alt={alt} className="max-w-full max-h-[85dvh] rounded-[20px] object-contain bg-white" />
      <button type="button" className="absolute top-[max(16px,env(safe-area-inset-top))] right-4 w-11 h-11 rounded-full bg-white text-xl font-bold" aria-label="Close" onClick={onClose}>×</button>
    </div>
  )
}

// Damage close-ups shown with the item they belong to, not with the bundle photos.
export function DamageThumbs({ photos, kind, label, onOpen }) {
  const list = photos.filter((p) => p.kind === 'damage' && p.item_kind === kind)
  if (!list.length) return null
  return (
    <div className="flex gap-2 mt-2">
      {list.map((p, i) => (
        <button key={i} type="button" onClick={() => onOpen(p.url)} aria-label={label} className="w-12 h-12 rounded-xl overflow-hidden border-2 border-amber-200 shrink-0">
          <img src={p.url} alt="" className="w-full h-full object-cover" />
        </button>
      ))}
    </div>
  )
}

// Smaller second option under each WhatsApp button, for customers not on WhatsApp.
export function SmsLink({ phone, text, className = '' }) {
  const { t } = useLang()
  return (
    <a href={smsLink(phone, text)} className={`flex items-center justify-center gap-1.5 min-h-[40px] text-sm font-semibold text-[var(--color-ink-2)] underline underline-offset-4 ${className}`}>
      {t.sendSms}
    </a>
  )
}
