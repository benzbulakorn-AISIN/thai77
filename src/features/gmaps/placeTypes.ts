// Official Google Maps Places API (New) place types mapped to Thai77 v2 super-categories.

export type SuperCategoryId =
  | 'landmark'
  | 'temple'
  | 'nature'
  | 'cafe'
  | 'dining'
  | 'market'
  | 'adventure'
  | 'museum'
  | 'stay';

export type MichelinTier = 'star_2' | 'star_1' | 'bib_gourmand' | 'selected' | null;

export type SuperCategoryDef = {
  id: SuperCategoryId;
  labelTh: string;
  shortTh: string;
  emoji: string;
  color: string;
  searchQueryTh: string;
  /** Official Google Maps Places API (New) primary/included types */
  gmapsTypes: readonly string[];
};

export const SUPER_CATEGORIES: readonly SuperCategoryDef[] = [
  {
    id: 'landmark',
    labelTh: 'แลนด์มาร์กสำคัญ',
    shortTh: 'แลนด์มาร์ก',
    emoji: '🏛️',
    color: '#0369A1',
    searchQueryTh: 'แลนด์มาร์ก',
    gmapsTypes: ['tourist_attraction', 'historical_landmark', 'cultural_landmark', 'monument', 'observation_deck'],
  },
  {
    id: 'temple',
    labelTh: 'วัดและศาสนสถาน',
    shortTh: 'วัดดัง',
    emoji: '🙏',
    color: '#D97706',
    searchQueryTh: 'วัด',
    gmapsTypes: ['buddhist_temple', 'place_of_worship', 'hindu_temple', 'mosque', 'church'],
  },
  {
    id: 'nature',
    labelTh: 'อุทยานฯ และธรรมชาติ',
    shortTh: 'อุทยาน/ทะเล',
    emoji: '🌿',
    color: '#15803D',
    searchQueryTh: 'อุทยาน',
    gmapsTypes: ['national_park', 'park', 'hiking_area', 'beach', 'campground', 'natural_feature'],
  },
  {
    id: 'cafe',
    labelTh: 'คาเฟ่และของหวาน',
    shortTh: 'คาเฟ่',
    emoji: '☕',
    color: '#92400E',
    searchQueryTh: 'คาเฟ่',
    gmapsTypes: ['cafe', 'coffee_shop', 'bakery', 'dessert_shop', 'tea_house'],
  },
  {
    id: 'dining',
    labelTh: 'ร้านดัง / มิชลิน / Street Food',
    shortTh: 'มิชลิน/ร้านดัง',
    emoji: '🍜',
    color: '#DC2626',
    searchQueryTh: 'ร้านอาหาร',
    gmapsTypes: ['restaurant', 'thai_restaurant', 'seafood_restaurant', 'noodle_shop', 'food_court', 'fine_dining_restaurant'],
  },
  {
    id: 'market',
    labelTh: 'ตลาดและถนนคนเดิน',
    shortTh: 'ตลาด/สตรีทฟู้ด',
    emoji: '🛍️',
    color: '#EA580C',
    searchQueryTh: 'ตลาด',
    gmapsTypes: ['market', 'shopping_mall', 'gift_shop', 'department_store'],
  },
  {
    id: 'adventure',
    labelTh: 'กิจกรรมผจญภัย & สวนสนุก',
    shortTh: 'ผจญภัย',
    emoji: '🎢',
    color: '#7C3AED',
    searchQueryTh: 'ผจญภัย',
    gmapsTypes: ['adventure_sports_center', 'amusement_park', 'water_park', 'zoo', 'aquarium', 'spa', 'marina'],
  },
  {
    id: 'museum',
    labelTh: 'พิพิธภัณฑ์และศิลปะ',
    shortTh: 'พิพิธภัณฑ์',
    emoji: '🖼️',
    color: '#4F46E5',
    searchQueryTh: 'พิพิธภัณฑ์',
    gmapsTypes: ['museum', 'art_gallery', 'performing_arts_theater', 'cultural_center'],
  },
  {
    id: 'stay',
    labelTh: 'ที่พักและจุดชาร์จ/เดินทาง',
    shortTh: 'ที่พัก/EV',
    emoji: '🏨',
    color: '#0D9488',
    searchQueryTh: 'ที่พัก',
    gmapsTypes: ['hotel', 'resort_hotel', 'hostel', 'lodging', 'ev_charging_station', 'gas_station'],
  },
] as const;

export const MICHELIN_META: Record<Exclude<MichelinTier, null>, { label: string; short: string; bg: string; fg: string }> = {
  star_2: { label: 'Michelin 2 Stars', short: '⭐⭐ Michelin 2 ดาว', bg: '#991B1B', fg: '#FFFFFF' },
  star_1: { label: 'Michelin 1 Star', short: '⭐ Michelin 1 ดาว', bg: '#B91C1C', fg: '#FFFFFF' },
  bib_gourmand: { label: 'Michelin Bib Gourmand', short: '🍽️ Bib Gourmand', bg: '#C2410C', fg: '#FFFFFF' },
  selected: { label: 'Michelin Selected', short: '🏅 Michelin Selected', bg: '#7C2D12', fg: '#FFFFFF' },
};

/** Build a clean Google Maps search/place URL (works even without API key). */
export function googleMapsPlaceUrl(opts: { name: string; province?: string; lat?: number | null; lng?: number | null; placeId?: string | null }): string {
  const query = [opts.name, opts.province].filter(Boolean).join(' ');
  const p = new URLSearchParams({ api: '1', query: query || `${opts.lat},${opts.lng}` });
  if (opts.placeId) p.set('query_place_id', opts.placeId);
  return `https://www.google.com/maps/search/?${p.toString()}`;
}

/** Build a Google Maps directions URL directly to lat/lng or place name. */
export function googleMapsDirectionsUrl(opts: { name: string; province?: string; lat?: number | null; lng?: number | null }): string {
  const dest = opts.lat != null && opts.lng != null ? `${opts.lat},${opts.lng}` : [opts.name, opts.province].filter(Boolean).join(' ');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
}

/** Build a Google Maps "nearby" discovery URL around a place or province. */
export function googleMapsNearbyUrl(keyword: string, area: string, lat?: number | null, lng?: number | null): string {
  if (lat != null && lng != null) {
    return `https://www.google.com/maps/search/${encodeURIComponent(keyword)}/@${lat},${lng},14z`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${keyword} ${area}`)}`;
}

/** Affiliate-ready booking search links (Agoda / Klook) for monetization readiness. */
export function bookingHotelUrl(placeOrProvince: string): string {
  return `https://www.agoda.com/search?text=${encodeURIComponent(`${placeOrProvince} Thailand`)}`;
}

export function bookingActivityUrl(placeOrProvince: string): string {
  return `https://www.klook.com/th/search/result/?query=${encodeURIComponent(placeOrProvince)}`;
}
