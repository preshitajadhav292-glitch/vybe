// Public configuration only. NEXT_PUBLIC_* values are inlined into the browser bundle, so no secret may live here.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const publicEnv = { supabase: url && key ? { url, key } : null };
