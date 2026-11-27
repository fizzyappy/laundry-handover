import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLang } from '../lib/i18n.jsx'
import { listOrders } from '../lib/data.js'
import { matchOrder } from '../lib/logic.js'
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

  return (
    <Screen>
      <TopBar title={t.search} back={false} />
      <div className="px-4 space-y-3">
        <label className="glass rounded-full flex items-center gap-3 px-4 h-14">
          <Icon.search className="text-[var(--color-ink-3)] shrink-0" />
          <input autoFocus type="search" inputMode="search" className="flex-1 bg-transparent outline-none text-[17px] min-w-0" placeholder={t.searchPlaceholder} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t.searchPlaceholder} />
        </label>
        <ErrorNote error={error} />
        {q.trim() && results.length === 0 && <p className="text-center text-[var(--color-ink-3)] py-8">{t.noResults}</p>}
        {results.map((o) => <OrderCard key={o.id} order={o} onClick={() => nav(`/orders/${o.id}`)} />)}
      </div>
    </Screen>
  )
}
