export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/** false = demoläge: appen körs utan inloggning och med exempeldata. */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
