// Plug-and-play Google Maps Places API (New) client.
// Automatically activates when VITE_GOOGLE_MAPS_API_KEY is configured in GitHub Variables / .env.local.
import { env } from '../../lib/env';

export type GooglePlaceHit = {
  placeId: string;
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  rating: number | null;
  reviewCount: number | null;
  primaryType: string | null;
  googleMapsUri: string | null;
  photoUrl: string | null;
};

type RawPlace = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  userRatingCount?: number;
  primaryType?: string;
  googleMapsUri?: string;
  photos?: { name?: string }[];
};

export function googlePlacePhotoUrl(photoResourceName: string, maxWidthPx = 800): string | null {
  if (!env.hasGoogleMapsKey || !photoResourceName) return null;
  return `https://places.googleapis.com/v1/${photoResourceName}/media?maxWidthPx=${maxWidthPx}&key=${encodeURIComponent(env.googleMapsApiKey)}`;
}

/**
 * Live Google Places Text Search (New). Returns empty array when API key is not configured
 * so callers seamlessly stay on the curated Thai77 catalog.
 */
export async function searchGooglePlaces(textQuery: string, opts?: { includedType?: string; maxResultCount?: number }): Promise<GooglePlaceHit[]> {
  if (!env.hasGoogleMapsKey || !textQuery.trim()) return [];
  const body: Record<string, unknown> = {
    textQuery: textQuery.trim(),
    languageCode: 'th',
    regionCode: 'TH',
    maxResultCount: Math.min(20, opts?.maxResultCount ?? 10),
  };
  if (opts?.includedType) body.includedType = opts.includedType;

  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': env.googleMapsApiKey,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.primaryType,places.googleMapsUri,places.photos',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    console.warn('[thai77] Google Places searchText failed:', res.status, textQuery);
    return [];
  }
  const json = (await res.json()) as { places?: RawPlace[] };
  return (json.places ?? []).map((p) => ({
    placeId: p.id ?? '',
    name: p.displayName?.text ?? '',
    address: p.formattedAddress ?? '',
    lat: p.location?.latitude ?? null,
    lng: p.location?.longitude ?? null,
    rating: p.rating ?? null,
    reviewCount: p.userRatingCount ?? null,
    primaryType: p.primaryType ?? null,
    googleMapsUri: p.googleMapsUri ?? null,
    photoUrl: p.photos?.[0]?.name ? googlePlacePhotoUrl(p.photos[0].name, 800) : null,
  })).filter((h) => Boolean(h.placeId && h.name));
}
