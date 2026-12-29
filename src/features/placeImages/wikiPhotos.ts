import { isWikimediaUploadUrl, type PlaceImage } from './imageModel';

type CacheEntry = {
  url: string | null;
  pageUrl: string | null;
  title: string | null;
  ts: number;
};

type CuratedPhoto = {
  url: string;
  author: string;
  license: string;
  source_url: string | null;
  alt_th: string;
};

const STORAGE_KEY = 'thai77.wikiPhotos.v2';
const TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const MAX_CACHE = 400;
const MAX_CONCURRENCY = 4;
const BAD_IMAGE_RE = /(\.svg(\.png)?$|Flag_of_|Coat_of_arms|Emblem_of_|Seal_of_|Map_of_|Locator|Speed_festival|Grand_Prix|Toyota_|Honda_|Car_|Bus_|Logo|Diagram|Chart|Stamp|Coin|Signature|Portrait|Blank_|Symbol_|Icon_|Commons-logo|Question_book|Edit-clear|Ambox|Portal|Folder)/i;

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
  const url = normalizeWikiUrl(entry.url);
  if (!url) return null;
  return {
    id: `wiki-${placeId}`,
    place_id: placeId,
    storage_path: null,
    external_url: url,
    license: 'Wikimedia / CC',
    author: entry.title ? `Wikipedia (${entry.title})` : 'Wikimedia Commons',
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

async function queryWiki(lang: 'th' | 'en', query: string, exact = false): Promise<{ url: string; pageUrl: string; title: string } | null> {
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
          gsrlimit: '3',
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
      if (p.missing) continue;
      const src = normalizeWikiUrl(p.thumbnail?.source);
      const w = p.thumbnail?.width ?? 0;
      const h = p.thumbnail?.height ?? 0;
      if (src && !BAD_IMAGE_RE.test(src) && w >= 360 && h <= w * 1.35) {
        return {
          url: src,
          pageUrl: p.fullurl ?? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.title ?? query)}`,
          title: p.title ?? query,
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

  // 1) Check pre-curated saved photo catalog first (instant, verified, landscape-filtered)
  const curated = await loadCurated();
  const cleanTh = nameTh.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  const saved = curated[nameTh] ?? curated[cleanTh];
  if (saved) {
    const url = normalizeWikiUrl(saved.url);
    if (url) {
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

  // 2) Check localStorage cache
  const cache = loadCache();
  const key = req.id;
  const hit = cache[key];
  if (hit && Date.now() - hit.ts < TTL_MS) {
    return toPlaceImage(req.id, nameTh || nameEn, hit);
  }

  const existing = inflight.get(key);
  if (existing) return existing;

  // 3) Live Wikipedia exact-title -> search fallback with strict quality filter
  const p = withSlot(async () => {
    let found = cleanTh ? await queryWiki('th', cleanTh, true) : null;
    if (!found && cleanTh) {
      found = await queryWiki('th', req.provinceTh ? `${cleanTh} ${req.provinceTh}` : cleanTh, false);
    }
    if (!found && nameEn) {
      found = await queryWiki('en', nameEn, true);
    }
    const entry: CacheEntry = found
      ? { url: found.url, pageUrl: found.pageUrl, title: found.title, ts: Date.now() }
      : { url: null, pageUrl: null, title: null, ts: Date.now() };
    cache[key] = entry;
    saveCache(cache);
    return toPlaceImage(req.id, nameTh || nameEn, entry);
  }).finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, p);
  return p;
}
