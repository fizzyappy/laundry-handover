import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isConfigured = Boolean(url && key)
export const supabase = isConfigured
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })
  : null

// Real shops sign in with phone + 6-digit PIN. Supabase Auth needs an email,
// so the phone is mapped to an internal address that is never emailed.
export const shopEmail = (phone) => `shop-${phone}@login.dhulai.invalid`
