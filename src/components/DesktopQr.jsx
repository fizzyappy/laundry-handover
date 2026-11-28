import { useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import qrcode from 'qrcode-generator'
import { useLang } from '../lib/i18n.jsx'
import { publicOrigin } from '../lib/logic.js'

// On a laptop, the app sits in a phone-width column; this card lets an
// evaluator continue on their phone. A receipt opens as that receipt; every
// other screen opens the start page, because the demo shop lives on each device.
export default function DesktopQr() {
  const { t } = useLang()
  const { pathname } = useLocation()
  const url = publicOrigin() + (pathname.startsWith('/r/') ? pathname : '/login')
  const svg = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(url)
    q.make()
    return q.createSvgTag({ cellSize: 3, margin: 0, scalable: true })
  }, [url])
  return (
    <aside className="desktop-qr glass rounded-[22px] p-3 pr-5 items-center gap-3" aria-label={t.scanToOpen}>
      <div className="w-[92px] h-[92px] rounded-xl bg-white p-1.5 shrink-0" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="text-[13px] leading-snug text-[var(--color-ink-2)] max-w-[150px]">
        <div className="font-bold text-[var(--color-ink)]">{t.bestOnPhone}</div>
        {t.scanToOpen}
      </div>
    </aside>
  )
}
