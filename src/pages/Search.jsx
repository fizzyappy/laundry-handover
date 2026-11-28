import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLang } from '../lib/i18n.jsx'
import { listOrders } from '../lib/data.js'
import { matchOrder } from '../lib/logic.js'
import { FILTERS } from './Orders.jsx'
import { ErrorNote, Icon, OrderCard, Screen, TopBar } from '../components/ui.jsx'

export default function SearchPage() {
  const { t } = useLang()
  const nav = useNavigate()
  const [orders, setOrders] = useState([])
  const [q, setQ] = useState('')
  const [error, setError] = useState(null)

  useEffect(() => {
    listOrders().then(setOrders).catch(setError)
  }, [])

  const results = q.trim() ? orders.filter((o) => matchOrder(o, q)) : []
  // Open orders first: a found bundle most likely belongs to one of them.
  results.sort((a, b) => (a.status === 'collected') - (b.status === 'collected'))

  // Shown before typing: quick filters, recent customers, latest open orders.
  const quick = [['ready', t.ready], ['overdue', t.overdue], ['issues', t.issues], ['received', t.received]]
  const newestFirst = [...orders].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  const customers = [...new Set(newestFirst.map((o) => o.customer?.name).filter(Boolean))].slice(0, 6)
  const recent = newestFirst.filter((o) => o.status !== 'collected').slice(0, 3)

  return (
    <Screen>
      <TopBar title={t.search} back={false} />
      <div className="px-4 space-y-3">
        <label className="glass rounded-full flex items-center gap-3 px-4 h-14">
          <Icon.search className="text-[var(--color-ink-3)] shrink-0" />
          <input autoFocus type="search" inputMode="search" className="flex-1 bg-transparent outline-none text-[16px] min-w-0" placeholder={t.searchPlaceholder} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t.searchPlaceholder} />
        </label>
        <ErrorNote error={error} />
        {q.trim() && results.length === 0 && <p className="text-center text-[var(--color-ink-3)] py-8">{t.noResults}</p>}
        {results.map((o) => <OrderCard key={o.id} order={o} onClick={() => nav(`/orders/${o.id}`)} />)}
        {!q.trim() && (
          <>
            <section>
              <h2 className="text-sm font-semibold text-[var(--color-ink-3)] mb-2 px-1">{t.quickView}</h2>
              <div className="flex gap-2 overflow-x-auto no-scrollbar">
                {quick.map(([k, label]) => (
                  <button key={k} type="button" className="chip shrink-0" onClick={() => nav(`/orders?f=${k}`)}>
                    {label}<span className="opacity-70">{orders.filter(FILTERS[k]).length}</span>
                  </button>
                ))}
              </div>
            </section>
            {customers.length > 0 && (
              <section>
                <h2 className="text-sm font-semibold text-[var(--color-ink-3)] mb-2 px-1">{t.recentCustomers}</h2>
                <div className="flex gap-2 flex-wrap">
                  {customers.map((name) => (
                    <button key={name} type="button" className="chip" onClick={() => setQ(name)}>{name}</button>
                  ))}
                </div>
              </section>
            )}
            {recent.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-[var(--color-ink-3)] px-1">{t.recent}</h2>
                {recent.map((o) => <OrderCard key={o.id} order={o} onClick={() => nav(`/orders/${o.id}`)} />)}
              </section>
            )}
          </>
        )}
      </div>
    </Screen>
  )
}
