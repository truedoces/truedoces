// Use somente a chave pública sb_publishable_ ou a chave anon legada.
export const config = Object.freeze({
  supabaseUrl: import.meta.env?.VITE_SUPABASE_URL || "https://wuwqoucesyynyxyxlflp.supabase.co",
  supabasePublishableKey: import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_IuMC6TmqHbt9H0FZ8gsntg_WBGW-1Wg",
});
