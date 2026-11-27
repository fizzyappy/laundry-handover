import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useLang } from '../lib/i18n.jsx'
import { useSession } from '../lib/session.jsx'
import { createShop, startDemo, signIn, signUp, signOut } from '../lib/data.js'
import { isValidPhone, isValidPin } from '../lib/logic.js'
import { ErrorNote, LangToggle, Loading } from '../components/ui.jsx'

export default function Login() {
  const { t } = useLang()
  const { loading, session, shop, reload } = useSession()
  const nav = useNavigate()
  const [mode, setMode] = useState('signin')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)

  if (loading) return <div className="app-bg"><Loading /></div>
  if (session && shop) return <Navigate to="/" replace />

  async function run(kind, fn) {
    setBusy(kind)
    setError(null)
    try {
      await fn()
      await reload()
      nav('/', { replace: true })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(null)
    }
  }

  // Signed in but the shop was never created (e.g. sign-up interrupted): finish setup.
  if (session && !shop) {
    return (
      <div className="app-bg">
        <div className="mx-auto max-w-[480px] px-4 pt-16">
          <form className="glass rounded-[28px] p-5 space-y-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) run('form', () => createShop(name)) }}>
            <label className="block">
              <span className="text-sm font-semibold text-[var(--color-ink-2)]">{t.shopName}</span>
              <input className="field mt-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
            </label>
            <ErrorNote error={error} />
            <button type="submit" className="btn btn-primary accent-grad w-full" disabled={!name.trim() || !!busy}>{t.createShop}</button>
            <button type="button" className="btn btn-ghost w-full" onClick={async () => { await signOut(); await reload() }}>{t.signOut}</button>
          </form>
        </div>
      </div>
    )
  }

  const formOk = isValidPhone(phone) && isValidPin(pin) && (mode === 'signin' || name.trim())

  return (
    <div className="app-bg">
      <div className="mx-auto max-w-[480px] px-4 pt-[max(20px,env(safe-area-inset-top))] pb-10">
        <div className="flex justify-end"><LangToggle /></div>

        <div className="flex flex-col items-center text-center mt-8 mb-8">
          <div className="accent-grad accent-glow w-24 h-24 rounded-full flex items-center justify-center border-4 border-white/70">
            <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round"><path d="M7 7l3-3h4l3 3 3 3-2.5 2.5L17 11v9H7v-9l-1.5 1.5L3 10z" /></svg>
          </div>
          <h1 className="text-[30px] font-extrabold mt-5 leading-tight">{t.appName}</h1>
          <p className="text-[var(--color-ink-2)] mt-1">{t.tagline}</p>
        </div>

        <div className="glass rounded-[28px] p-5">
          <button
            type="button"
            className="btn btn-primary accent-grad accent-glow w-full text-[17px] min-h-[56px]"
            disabled={!!busy}
            onClick={() => run('demo', startDemo)}
          >
            {busy === 'demo' ? '…' : t.tryDemo}
          </button>
          <p className="text-sm text-[var(--color-ink-3)] text-center mt-3">{t.tryDemoHint}</p>
        </div>

        <div className="flex items-center gap-3 my-6 text-sm text-[var(--color-ink-3)]">
          <span className="h-px flex-1 bg-[#cfdeea]" />{t.or}<span className="h-px flex-1 bg-[#cfdeea]" />
        </div>

        <form
          className="glass rounded-[28px] p-5 space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (!formOk) return
            run('form', () => (mode === 'signin' ? signIn(phone, pin) : signUp(name, phone, pin)))
          }}
        >
          <div className="flex gap-2 mb-1" role="tablist">
            {[['signin', t.shopLogin], ['signup', t.newShop]].map(([m, label]) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} aria-pressed={mode === m} className="chip flex-1 justify-center" onClick={() => setMode(m)}>
                {label}
              </button>
            ))}
          </div>
          {mode === 'signup' && (
            <label className="block">
              <span className="text-sm font-semibold text-[var(--color-ink-2)]">{t.shopName}</span>
              <input className="field mt-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="organization" />
            </label>
          )}
          <label className="block">
            <span className="text-sm font-semibold text-[var(--color-ink-2)]">{t.phone}</span>
            <input className="field mt-1" inputMode="numeric" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-[var(--color-ink-2)]">{t.pin}</span>
            <input className="field mt-1 tracking-[0.4em]" type="password" inputMode="numeric" maxLength={6} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
          </label>
          <ErrorNote error={error} />
          <button type="submit" className="btn btn-ghost w-full" disabled={!formOk || !!busy}>
            {busy === 'form' ? '…' : mode === 'signin' ? t.signIn : t.createShop}
          </button>
        </form>
      </div>
    </div>
  )
}
