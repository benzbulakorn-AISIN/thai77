const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const gmapsKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

export const env = {
  supabaseUrl: url ?? '',
  supabaseAnonKey: anonKey ?? '',
  isConfigured: Boolean(url && anonKey && !url.includes('your-project-ref')),
  googleMapsApiKey: gmapsKey ?? '',
  hasGoogleMapsKey: Boolean(gmapsKey && !gmapsKey.includes('your-google-maps')),
};
