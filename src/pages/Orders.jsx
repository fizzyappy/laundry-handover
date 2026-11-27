import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLang } from '../lib/i18n.jsx'
import { listOrders } from '../lib/data.js'
import { isOverdue } from '../lib/logic.js'
import { ErrorNote, Loading, OrderCard, Screen, TopBar } from '../components/ui.jsx'

export const FILTERS = {
  all: () => true,
  received: (o) => o.status === 'received',
  ready: (o) => o.status === 'ready',
  collected: (o) => o.status === 'collected',
  overdue: (o) => isOverdue(o),
}

export default function Orders() {
  const { t } = useLang()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const f = FILTERS[params.get('f')] ? params.get('f') : 'all'
  const [orders, setOrders] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    listOrders().then(setOrders).catch(setError)
  }, [])

  const shown = (orders ?? []).filter(FILTERS[f])
  const label = { all: t.all, received: t.received, ready: t.ready, collected: t.collected, overdue: t.overdue }

  return (
    <Screen>
      <TopBar title={t.orders.charAt(0).toUpperCase() + t.orders.slice(1)} back={false} />
      <div className="flex gap-2 overflow-x-auto no-scrollbar px-4 pb-3" role="tablist">
        {Object.keys(FILTERS).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={f === k} aria-pressed={f === k} className="chip shrink-0" onClick={() => setParams(k === 'all' ? {} : { f: k }, { replace: true })}>
            {label[k]}
            {orders && <span className="opacity-70">{orders.filter(FILTERS[k]).length}</span>}
          </button>
        ))}
      </div>
      <div className="px-4 space-y-3">
        <ErrorNote error={error} />
        {!orders && !error && <Loading />}
        {orders && shown.length === 0 && <p className="text-center text-[var(--color-ink-3)] py-10">{t.noOrders}</p>}
        {shown.map((o) => <OrderCard key={o.id} order={o} onClick={() => nav(`/orders/${o.id}`)} />)}
      </div>
    </Screen>
  )
}
