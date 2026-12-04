// It’s Time Graphics customer portal.
// Paste your Supabase project URL and the anon (public) key below.
// Leave both as empty strings to keep the portal in demo mode.
// Never put the service-role or secret key in this file. It is public.

export const SUPABASE_URL = '';
export const SUPABASE_ANON_KEY = '';

export function isConfigured() {
  const url = String(SUPABASE_URL || '').trim();
  const key = String(SUPABASE_ANON_KEY || '').trim();
  if (!url || !key) return false;
  if (url.includes('YOUR_PROJECT') || key.includes('YOUR_ANON')) return false;
  return url.startsWith('https://');
}
