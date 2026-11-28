import { useEffect, useState } from 'react'
import { useLang } from '../lib/i18n.jsx'

// Short logo intro on first open (not on customer receipt links, which should open at once).
export default function Splash() {
  const { t } = useLang()
  const skip = typeof window !== 'undefined' && window.location.pathname.startsWith('/r/')
  const [stage, setStage] = useState(skip ? 'done' : 'in')
  useEffect(() => {
    if (skip) return
    const a = setTimeout(() => setStage('out'), 1100)
    const b = setTimeout(() => setStage('done'), 1550)
    return () => { clearTimeout(a); clearTimeout(b) }
  }, [skip])
  if (stage === 'done') return null
  return (
    <div className={`splash ${stage === 'out' ? 'splash-out' : ''}`} aria-hidden="true">
      <img src="/logo.png" alt="" width="112" height="112" className="splash-logo" />
      <p className="splash-name">{t.appName}</p>
    </div>
  )
}
