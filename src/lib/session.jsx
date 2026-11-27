import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { getShop } from './data.js'

const Ctx = createContext(null)

export function SessionProvider({ children }) {
  const [state, setState] = useState({ loading: true, session: null, shop: null })

  const refresh = useCallback(async (session) => {
    if (!session) return setState({ loading: false, session: null, shop: null })
    try {
      const shop = await getShop()
      setState({ loading: false, session, shop })
    } catch {
      setState({ loading: false, session, shop: null })
    }
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => refresh(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') setState({ loading: false, session: null, shop: null })
    })
    return () => sub.subscription.unsubscribe()
  }, [refresh])

  const reload = useCallback(async () => {
    const { data } = await supabase.auth.getSession()
    await refresh(data.session)
  }, [refresh])

  return <Ctx.Provider value={{ ...state, reload }}>{children}</Ctx.Provider>
}

export const useSession = () => useContext(Ctx)
