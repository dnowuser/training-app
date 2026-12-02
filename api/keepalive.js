// Daily check-in (a Vercel cron, see vercel.json) so the free Supabase project
// isn't paused for inactivity, which stops the app loading at all. One tiny read
// through the public API with the publishable key the app already ships with.
export default async function handler(_req, res) {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Supabase env vars are not set on Vercel' })
  const r = await fetch(`${url}/rest/v1/muscle_ref?select=name&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
  res.status(r.ok ? 200 : 502).json({ ok: r.ok, status: r.status, at: new Date().toISOString() })
}
