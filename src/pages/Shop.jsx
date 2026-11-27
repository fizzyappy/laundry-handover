import { useNavigate } from 'react-router-dom'
import { useLang } from '../lib/i18n.jsx'
import { useSession } from '../lib/session.jsx'
import { signOut } from '../lib/data.js'
import { Icon, LangToggle, Screen, TopBar } from '../components/ui.jsx'

export default function ShopPage() {
  const { t } = useLang()
  const { shop } = useSession()
  const nav = useNavigate()
  return (
    <Screen>
      <TopBar title={t.shop} back={false} />
      <div className="px-4 space-y-3">
        <div className="glass rounded-[26px] p-5 flex items-center gap-4">
          <div className="w-14 h-14 rounded-full accent-grad text-white text-xl font-extrabold flex items-center justify-center">{shop?.name?.[0]?.toUpperCase()}</div>
          <div>
            <div className="font-bold text-lg">{shop?.name}</div>
            {shop?.is_demo && <div className="text-sm text-[var(--color-ink-3)]">{t.demoBanner}</div>}
          </div>
        </div>
        <div className="glass rounded-[26px] p-5 flex items-center justify-between">
          <span className="font-semibold">{t.language}</span>
          <LangToggle />
        </div>
        <button type="button" className="btn btn-ghost w-full" onClick={async () => { await signOut(); nav('/login', { replace: true }) }}>
          <Icon.logout /> {t.signOut}
        </button>
      </div>
    </Screen>
  )
}
