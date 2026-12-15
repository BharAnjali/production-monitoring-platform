// Public demo settings, baked in at build time (Vite exposes only VITE_* vars).
// These are intentionally public: the demo account is read-only on the server.
export const DEMO = {
  enabled: import.meta.env.VITE_DEMO_MODE === 'true',
  email: import.meta.env.VITE_DEMO_EMAIL ?? '',
  password: import.meta.env.VITE_DEMO_PASSWORD ?? '',
}
