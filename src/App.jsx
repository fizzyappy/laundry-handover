import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { LangProvider } from './lib/i18n.jsx'
import { SessionProvider, useSession } from './lib/session.jsx'
import { isConfigured } from './lib/supabase.js'
import { BottomNav, Loading } from './components/ui.jsx'
import Splash from './components/Splash.jsx'
import Login from './pages/Login.jsx'
import Home from './pages/Home.jsx'
import NewOrder from './pages/NewOrder.jsx'
import Orders from './pages/Orders.jsx'
import OrderDetail from './pages/OrderDetail.jsx'
import SearchPage from './pages/Search.jsx'
import ShopPage from './pages/Shop.jsx'
import Receipt from './pages/Receipt.jsx'
import DesktopQr from './components/DesktopQr.jsx'

function Protected({ children }) {
  const { loading, session, shop } = useSession()
  if (loading) return <div className="app-bg"><Loading /></div>
  if (!session || !shop) return <Navigate to="/login" replace />
  return children
}

function NotConfigured() {
  return (
    <div className="app-bg flex items-center justify-center p-6">
      <div className="glass rounded-3xl p-6 max-w-sm text-center">
        <h1 className="text-xl font-bold mb-2">Almost there</h1>
        <p className="text-[var(--color-ink-2)]">
          This app is not connected to its database yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
        </p>
      </div>
    </div>
  )
}

export default function App() {
  if (!isConfigured) return <NotConfigured />
  return (
    <LangProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/r/:code" element={<Receipt />} />
          <Route
            path="*"
            element={
              <SessionProvider>
                <Routes>
                  <Route path="/login" element={<Login />} />
                  <Route path="/" element={<Protected><Home /></Protected>} />
                  <Route path="/new" element={<Protected><NewOrder /></Protected>} />
                  <Route path="/orders" element={<Protected><Orders /></Protected>} />
                  <Route path="/orders/:id" element={<Protected><OrderDetail /></Protected>} />
                  <Route path="/search" element={<Protected><SearchPage /></Protected>} />
                  <Route path="/shop" element={<Protected><ShopPage /></Protected>} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
                <BottomNav />
              </SessionProvider>
            }
          />
        </Routes>
        <DesktopQr />
        <Splash />
      </BrowserRouter>
    </LangProvider>
  )
}
