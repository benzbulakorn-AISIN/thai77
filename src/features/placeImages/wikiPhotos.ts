import { isWikimediaUploadUrl, type PlaceImage } from './imageModel';
import { env } from '../../lib/env';
import { searchGooglePlaces } from '../gmaps/googlePlacesApi';

type CacheEntry = {
  url: string | null;
  pageUrl: string | null;
  title: string | null;
  author?: string | null;
  license?: string | null;
  ts: number;
};

type CuratedPhoto = {
  url: string;
  author: string;
  license: string;
  source_url: string | null;
  alt_th: string;
};

const STORAGE_KEY = 'thai77.wikiPhotos.v4';
const TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days for found photos
const NULL_TTL_MS = 60 * 60 * 1000; // 1 hour for misses so new API keys retry quickly
const MAX_CACHE = 500;
const MAX_CONCURRENCY = 4;

const BAD_IMAGE_RE = /(\.svg(\.png)?$|montage|collage|Flag_of_|Coat_of_arms|Emblem_of_|Seal_of_|Map_of_|Locator|Speed_festival|Grand_Prix|Toyota_|Honda_|Car_|Bus_|Logo|Diagram|Chart|Stamp|Coin|Signature|Portrait|Blank_|Symbol_|Icon_|Commons-logo|Question_book|Edit-clear|Ambox|Portal|Folder)/i;
const GENERIC_PAGE_RE = /^(จังหวัด|อำเภอ|ตำบล|รายชื่อ|ประเทศไทย|ภาค|หมวดหมู่)/;
const COMMON_PREFIX_RE = /^(วัด|อุทยานแห่งชาติ|น้ำตก|หาด|เกาะ|ตลาดน้ำ|ตลาด|ถนนคนเดิน|พิพิธภัณฑ์|จุดชมวิว|สะพาน|เขื่อน|ถ้ำ|สวน|พระธาตุ|เขา|ดอย|ภู|อ่าว|แหลม|คลอง|บึง|บ้าน|ศาลเจ้า|อนุสาวรีย์)\s*/;

let curatedPromise: Promise<Record<string, CuratedPhoto>> | null = null;
let memCache: Record<string, CacheEntry> | null = null;
const inflight = new Map<string, Promise<PlaceImage | null>>();
let activeCount = 0;
const queue: (() => void)[] = [];

function normalizeWikiUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  const clean = u.replace(/\?.*$/, '').replace(/^https:\/\/thumb\.wikimedia\.org\//, 'https://upload.wikimedia.org/');
  return isWikimediaUploadUrl(clean) ? clean : null;
}

function corePlaceText(nameTh: string): string {
  return nameTh
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(COMMON_PREFIX_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleMatchesPlace(pageTitle: string, placeNameTh: string, provinceTh?: string): boolean {
  const t = pageTitle.trim();
  if (!t || GENERIC_PAGE_RE.test(t)) return false;
  const cleanPlace = placeNameTh.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  if (t.includes(cleanPlace) || cleanPlace.includes(t)) return true;
  const core = corePlaceText(cleanPlace);
  const prov = (provinceTh ?? '').trim();
  if (core.length >= 3 && core !== prov && t.includes(core)) return true;
  // Check individual significant tokens (>= 3 chars, not equal to province name)
  const tokens = cleanPlace.split(/\s+/).filter((w) => w.length >= 3 && w !== prov);
  return tokens.some((tok) => t.includes(tok));
}

function loadCurated(): Promise<Record<string, CuratedPhoto>> {
  if (!curatedPromise) {
    const base = import.meta.env.BASE_URL || '/';
    const url = `${base.endsWith('/') ? base : `${base}/`}data/place-photos.json`;
    curatedPromise = fetch(url)
      .then((r) => (r.ok ? (r.json() as Promise<Record<string, CuratedPhoto>>) : {}))
      .catch(() => ({}));
  }
  return curatedPromise;
}

function loadCache(): Record<string, CacheEntry> {
  if (memCache) return memCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    memCache = raw ? (JSON.parse(raw) as Record<string, CacheEntry>) : {};
  } catch {
    memCache = {};
  }
  return memCache;
}

function saveCache(cache: Record<string, CacheEntry>) {
  try {
    const keys = Object.keys(cache);
    if (keys.length > MAX_CACHE) {
      keys
        .sort((a, b) => (cache[a]?.ts ?? 0) - (cache[b]?.ts ?? 0))
        .slice(0, keys.length - MAX_CACHE)
        .forEach((k) => delete cache[k]);
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    /* private mode or quota full */
  }
}

function toPlaceImage(placeId: string, nameTh: string, entry: CacheEntry): PlaceImage | null {
  const isGmaps = Boolean(entry.url?.startsWith('https://places.googleapis.com/v1/'));
  const url = isGmaps ? (entry.url as string) : normalizeWikiUrl(entry.url);
  if (!url) return null;
  return {
    id: `wiki-${placeId}`,
    place_id: placeId,
    storage_path: null,
    external_url: url,
    license: entry.license || (isGmaps ? 'Google Maps' : 'Wikimedia / CC'),
    author: entry.author || (isGmaps ? 'Google Maps' : entry.title ? `Wikipedia (${entry.title})` : 'Wikimedia Commons'),
    source_url: entry.pageUrl,
    alt_th: `ภาพ ${nameTh}`,
    sort_order: 99,
  };
}

function withSlot<T>(task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const run = () => {
      activeCount++;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeCount--;
          const next = queue.shift();
          if (next) next();
        });
    };
    if (activeCount < MAX_CONCURRENCY) run();
    else queue.push(run);
  });
}

async function queryWiki(
  lang: 'th' | 'en',
  query: string,
  placeNameTh: string,
  provinceTh: string | undefined,
  exact: boolean,
): Promise<{ url: string; pageUrl: string; title: string } | null> {
  const params = new URLSearchParams(
    exact
      ? {
          action: 'query',
          format: 'json',
          formatversion: '2',
          origin: '*',
          redirects: '1',
          titles: query,
          prop: 'pageimages|info',
          piprop: 'thumbnail',
          pithumbsize: '800',
          inprop: 'url',
        }
      : {
          action: 'query',
          format: 'json',
          formatversion: '2',
          origin: '*',
          generator: 'search',
          gsrsearch: query,
          gsrlimit: '4',
          prop: 'pageimages|info',
          piprop: 'thumbnail',
          pithumbsize: '800',
          inprop: 'url',
        },
  );
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 7000);
  try {
    const res = await fetch(`https://${lang}.wikipedia.org/w/api.php?${params.toString()}`, { signal: ctl.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      query?: { pages?: { title?: string; fullurl?: string; index?: number; missing?: boolean; thumbnail?: { source?: string; width?: number; height?: number } }[] };
    };
    const pages = (json.query?.pages ?? []).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
    for (const p of pages) {
      if (p.missing || !p.title) continue;
      if (GENERIC_PAGE_RE.test(p.title)) continue;
      if (!exact && lang === 'th' && !titleMatchesPlace(p.title, placeNameTh, provinceTh)) continue;
      const src = normalizeWikiUrl(p.thumbnail?.source);
      const w = p.thumbnail?.width ?? 0;
      const h = p.thumbnail?.height ?? 0;
      if (src && !BAD_IMAGE_RE.test(src) && w >= 400 && h <= w * 1.25) {
        return {
          url: src,
          pageUrl: p.fullurl ?? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.title)}`,
          title: p.title,
        };
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function queryCommons(query: string): Promise<{ url: string; pageUrl: string; author: string; license: string } | null> {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: query,
    gsrlimit: '6',
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiurlwidth: '800',
  });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 7000);
  try {
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, { signal: ctl.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      query?: {
        pages?: {
          title?: string;
          index?: number;
          imageinfo?: {
            thumburl?: string;
            url?: string;
            descriptionurl?: string;
            width?: number;
            height?: number;
            mime?: string;
            extmetadata?: {
              Artist?: { value?: string };
              LicenseShortName?: { value?: string };
            };
          }[];
        }[];
      };
    };
    const pages = (json.query?.pages ?? []).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
    for (const p of pages) {
      const info = p.imageinfo?.[0];
      if (!info || !/^image\/(jpeg|webp|png)$/.test(info.mime ?? '')) continue;
      const src = normalizeWikiUrl(info.thumburl ?? info.url);
      const w = info.width ?? 0;
      const h = info.height ?? 0;
      if (!src || BAD_IMAGE_RE.test(src) || BAD_IMAGE_RE.test(p.title ?? '')) continue;
      if (w < 600 || h > w * 1.15) continue; // crisp landscape photo only
      const rawAuthor = (info.extmetadata?.Artist?.value ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
      const rawLic = (info.extmetadata?.LicenseShortName?.value ?? 'Wikimedia / CC').replace(/<[^>]*>/g, '').trim();
      return {
        url: src,
        pageUrl: info.descriptionurl ?? 'https://commons.wikimedia.org/',
        author: rawAuthor.slice(0, 80) || 'Wikimedia Commons',
        license: rawLic.slice(0, 40) || 'Wikimedia / CC',
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchWikiPhoto(req: {
  id: string;
  nameTh?: string;
  nameEn?: string | null;
  provinceTh?: string;
  provinceEn?: string | null;
}): Promise<PlaceImage | null> {
  const nameTh = (req.nameTh ?? '').trim();
  const nameEn = (req.nameEn ?? '').trim();
  if (!nameTh && !nameEn) return null;

  // 1) Pre-curated saved photo catalog (instant, verified, landscape-filtered)
  const curated = await loadCurated();
  const cleanTh = nameTh.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  const saved = curated[nameTh] ?? curated[cleanTh];
  if (saved) {
    const url = normalizeWikiUrl(saved.url);
    if (url && !BAD_IMAGE_RE.test(url)) {
      return {
        id: `curated-${req.id}`,
        place_id: req.id,
        storage_path: null,
        external_url: url,
        license: saved.license,
        author: saved.author,
        source_url: saved.source_url,
        alt_th: saved.alt_th || `ภาพ ${nameTh}`,
        sort_order: 98,
      };
    }
  }

  // 2) LocalStorage cache
  const cache = loadCache();
  const key = req.id;
  const hit = cache[key];
  const hitTtl = hit?.url ? TTL_MS : NULL_TTL_MS;
  if (hit && Date.now() - hit.ts < hitTtl) {
    return toPlaceImage(req.id, nameTh || nameEn, hit);
  }

  const existing = inflight.get(key);
  if (existing) return existing;

  // 3) Live exact Thai Wikipedia -> strict Thai Wikipedia search -> Wikimedia Commons direct photo search
  const p = withSlot(async () => {
    let entry: CacheEntry = { url: null, pageUrl: null, title: null, ts: Date.now() };
    const wikiExact = cleanTh ? await queryWiki('th', cleanTh, cleanTh, req.provinceTh, true) : null;
    if (wikiExact) {
      entry = { url: wikiExact.url, pageUrl: wikiExact.pageUrl, title: wikiExact.title, ts: Date.now() };
    } else {
      const wikiSearch = cleanTh ? await queryWiki('th', cleanTh, cleanTh, req.provinceTh, false) : null;
      if (wikiSearch) {
        entry = { url: wikiSearch.url, pageUrl: wikiSearch.pageUrl, title: wikiSearch.title, ts: Date.now() };
      } else {
        const commons = await queryCommons(cleanTh || nameEn);
        if (commons) {
          entry = {
            url: commons.url,
            pageUrl: commons.pageUrl,
            title: cleanTh || nameEn,
            author: commons.author,
            license: commons.license,
            ts: Date.now(),
          };
        } else if (env.hasGoogleMapsKey) {
          const hits = await searchGooglePlaces([cleanTh || nameEn, req.provinceTh].filter(Boolean).join(' '), { maxResultCount: 1 });
          if (hits[0]?.photoUrl) {
            entry = {
              url: hits[0].photoUrl,
              pageUrl: hits[0].googleMapsUri,
              title: hits[0].name,
              author: 'Google Maps',
              license: 'Google Places',
              ts: Date.now(),
            };
          }
        }
      }
    }
    cache[key] = entry;
    saveCache(cache);
    return toPlaceImage(req.id, nameTh || nameEn, entry);
  }).finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, p);
  return p;
}
