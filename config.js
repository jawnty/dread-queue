// Supabase project for Dread Queue. The publishable key is meant to be public:
// every read and write goes through database functions that check a queue passcode.
window.DREAD_CONFIG = {
  SUPABASE_URL: "https://krsfhogkfgpmmwrunqaf.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_JPYoIRd9FgkcGfN3tduFgg_6giSiwtX",
  // TMDB API key (v3) for movie search and auto-fill. Leave empty to add movies by hand.
  TMDB_KEY: "8d7d30659588560c57d508a22ba60848"
};
