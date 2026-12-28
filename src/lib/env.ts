// Public configuration only. NEXT_PUBLIC_* values are inlined into the browser bundle, so no secret may live here.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const supabase = url && key ? { url, key } : null;
/** `captcha` is Cloudflare Turnstile's public site key. Supabase does the checking, so demo mode has none. */
export const publicEnv = { supabase, captcha: (supabase && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) || null };
