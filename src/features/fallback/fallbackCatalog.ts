import type { Category, Place, PlaceSource } from '../places/types';
import type { PublishedProvinceLandmark } from '../places/landmarksApi';
import type { Province, Region } from '../provinces/useGeoData';
import type { SearchHit, SearchResult } from '../search/searchMap';
import type { WantPlace } from '../explore/exploreApi';
import { PAGE_SIZE, offsetFor } from '../search/searchModel';

type FallbackPlaceRow = {
  id: string;
  place_key: string;
  province_id: string;
  category_id: string;
  name_th: string;
  name_en: string | null;
  short_description: string | null;
  landmark_rank: number;
  landmark_reason_th: string;
  lat: number | null;
  lng: number | null;
  source_url: string | null;
  source_name: string | null;
  checked_at: string | null;
  cover_asset_path: string | null;
};

type FallbackCatalog = {
  version: number;
  regions: Region[];
  categories: Category[];
  provinces: Province[];
  places: FallbackPlaceRow[];
};

let catalogPromise: Promise<FallbackCatalog> | null = null;
let fallbackActive = false;
const listeners = new Set<() => void>();

export function isFallbackActive(): boolean {
  return fallbackActive;
}

export function markFallbackActive(): void {
  if (fallbackActive) return;
  fallbackActive = true;
  for (const fn of listeners) fn();
}

export function subscribeFallbackMode(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function catalogUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base.endsWith('/') ? base : `${base}/`}data/fallback-catalog.json`;
}

async function loadCatalog(): Promise<FallbackCatalog> {
  if (!catalogPromise) {
    catalogPromise = fetch(catalogUrl())
      .then((res) => {
        if (!res.ok) throw new Error('โหลดข้อมูลสำรองไม่สำเร็จ');
        return res.json() as Promise<FallbackCatalog>;
      })
      .then((data) => {
        markFallbackActive();
        return data;
      });
    catalogPromise.catch(() => {
      catalogPromise = null;
    });
  }
  return catalogPromise;
}

function toPlace(row: FallbackPlaceRow): Place {
  return {
    id: row.id,
    name_th: row.name_th,
    name_en: row.name_en,
    province_id: row.province_id,
    district_id: null,
    category_id: row.category_id,
    short_description: row.short_description,
    highlights: [],
    lat: row.lat,
    lng: row.lng,
    address: null,
    opening_hours_text: null,
    closed_days_text: null,
    fee_thai: null,
    fee_foreigner: null,
    parking_fee: null,
    est_cost_per_person: null,
    suggested_minutes: 90,
    best_time_of_day: null,
    best_months: [],
    phone: null,
    website_url: null,
    social_url: null,
    google_maps_url: null,
    popularity: Math.max(1, 11 - (row.landmark_rank || 10)),
    state: 'active',
    verification: 'demo',
    verified_at: row.checked_at,
    is_demo: true,
  };
}

export async function loadFallbackReference(): Promise<{ regions: Region[]; provinces: Province[] }> {
  const cat = await loadCatalog();
  return { regions: cat.regions, provinces: cat.provinces };
}

export async function loadFallbackCategories(): Promise<Category[]> {
  const cat = await loadCatalog();
  return cat.categories;
}

export async function loadFallbackProvinceCounts(): Promise<Record<string, number>> {
  const cat = await loadCatalog();
  const counts: Record<string, number> = {};
  for (const p of cat.places) {
    counts[p.province_id] = (counts[p.province_id] ?? 0) + 1;
  }
  return counts;
}

export async function loadFallbackPlacesByProvince(provinceId: string): Promise<Place[]> {
  const cat = await loadCatalog();
  return cat.places
    .filter((p) => p.province_id === provinceId)
    .sort((a, b) => a.landmark_rank - b.landmark_rank || a.name_th.localeCompare(b.name_th, 'th'))
    .map(toPlace);
}

export async function loadFallbackLandmarksByProvince(provinceId: string): Promise<PublishedProvinceLandmark[]> {
  const cat = await loadCatalog();
  return cat.places
    .filter((p) => p.province_id === provinceId)
    .sort((a, b) => a.landmark_rank - b.landmark_rank)
    .slice(0, 10)
    .map((p) => ({
      id: `lm-${p.id}`,
      place_id: p.id,
      place_key: p.place_key,
      rank: p.landmark_rank,
      landmark_reason_th: p.landmark_reason_th,
      name_th: p.name_th,
      name_en: p.name_en,
    }));
}

export async function loadFallbackPlace(id: string): Promise<{ place: Place; sources: PlaceSource[] } | null> {
  const cat = await loadCatalog();
  const row = cat.places.find((p) => p.id === id);
  if (!row) return null;
  const sources: PlaceSource[] = row.source_url
    ? [{
        id: `src-${row.id}`,
        source_url: row.source_url,
        source_name: row.source_name,
        source_type: 'other',
        fields: ['name_th', 'short_description'],
        checked_at: row.checked_at ?? '2026-11-24',
      }]
    : [];
  return { place: toPlace(row), sources };
}

export async function loadFallbackPlacesByIds(ids: string[]): Promise<WantPlace[]> {
  const cat = await loadCatalog();
  const idSet = new Set(ids);
  return cat.places
    .filter((p) => idSet.has(p.id))
    .map((p) => ({
      id: p.id,
      name_th: p.name_th,
      province_id: p.province_id,
      category_id: p.category_id,
      lat: p.lat,
      lng: p.lng,
      suggested_minutes: 90,
      opening_hours_text: null,
      est_cost_per_person: null,
      fee_thai: null,
    }));
}

export async function searchFallbackPlaces(o: {
  q: string;
  province: string;
  category: string;
  page: number;
}): Promise<SearchResult> {
  const cat = await loadCatalog();
  const provById = new Map(cat.provinces.map((p) => [p.id, p]));
  const catById = new Map(cat.categories.map((c) => [c.id, c]));
  const tokens = o.q.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5);

  const matched: SearchHit[] = [];
  for (const row of cat.places) {
    if (o.province && row.province_id !== o.province) continue;
    if (o.category && row.category_id !== o.category) continue;
    const prov = provById.get(row.province_id);
    const category = catById.get(row.category_id);
    const haystack = [
      row.name_th,
      row.name_en ?? '',
      row.short_description ?? '',
      prov?.name_th ?? '',
      prov?.name_en ?? '',
      category?.name_th ?? '',
    ].join(' ').toLowerCase();

    if (tokens.length > 0 && !tokens.every((tok) => haystack.includes(tok))) continue;

    matched.push({
      id: row.id,
      name_th: row.name_th,
      name_en: row.name_en,
      province_id: row.province_id,
      district_id: null,
      district_name: null,
      category_id: row.category_id,
      short_description: row.short_description,
      lat: row.lat,
      lng: row.lng,
      verification: 'demo',
      is_demo: true,
      popularity: Math.max(1, 11 - (row.landmark_rank || 10)),
      rank: row.landmark_rank || 10,
    });
  }

  matched.sort((a, b) => a.rank - b.rank || a.name_th.localeCompare(b.name_th, 'th'));
  const start = offsetFor(o.page);
  return {
    hits: matched.slice(start, start + PAGE_SIZE),
    total: matched.length,
  };
}
