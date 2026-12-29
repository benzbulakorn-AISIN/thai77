import { isWikimediaUploadUrl, type PlaceImage } from './imageModel';

type CacheEntry = {
  url: string | null;
  pageUrl: string | null;
  title: string | null;
  ts: number;
};

const STORAGE_KEY = 'thai77.wikiPhotos.v1';
const TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const MAX_CACHE = 400;
const MAX_CONCURRENCY = 4;

let memCache: Record<string, CacheEntry> | null = null;
const inflight = new Map<string, Promise<PlaceImage | null>>();
let activeCount = 0;
const queue: (() => void)[] = [];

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
  if (!entry.url || !isWikimediaUploadUrl(entry.url)) return null;
  return {
    id: `wiki-${placeId}`,
    place_id: placeId,
    storage_path: null,
    external_url: entry.url,
    license: 'Wikipedia / Wikimedia',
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

async function queryWiki(lang: 'th' | 'en', query: string): Promise<{ url: string; pageUrl: string; title: string } | null> {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    generator: 'search',
    gsrsearch: query,
    gsrlimit: '3',
    prop: 'pageimages|info',
    piprop: 'thumbnail',
    pithumbsize: '720',
    inprop: 'url',
  });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 7000);
  try {
    const res = await fetch(`https://${lang}.wikipedia.org/w/api.php?${params.toString()}`, { signal: ctl.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      query?: { pages?: { title?: string; fullurl?: string; index?: number; thumbnail?: { source?: string } }[] };
    };
    const pages = (json.query?.pages ?? []).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
    for (const p of pages) {
      const src = p.thumbnail?.source;
      if (src && isWikimediaUploadUrl(src) && !/\.svg(\.png)?$/i.test(src) && !/Flag_of_|Coat_of_arms|Emblem_of_|Map_of_|Locator/i.test(src)) {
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

export function fetchWikiPhoto(req: {
  id: string;
  nameTh?: string;
  nameEn?: string | null;
  provinceTh?: string;
  provinceEn?: string | null;
}): Promise<PlaceImage | null> {
  const nameTh = (req.nameTh ?? '').trim();
  const nameEn = (req.nameEn ?? '').trim();
  if (!nameTh && !nameEn) return Promise.resolve(null);

  const cache = loadCache();
  const key = req.id;
  const hit = cache[key];
  if (hit && Date.now() - hit.ts < TTL_MS) {
    return Promise.resolve(toPlaceImage(req.id, nameTh || nameEn, hit));
  }

  const existing = inflight.get(key);
  if (existing) return existing;

  const p = withSlot(async () => {
    const cleanTh = nameTh.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
    let found = cleanTh ? await queryWiki('th', cleanTh) : null;
    if (!found && cleanTh && req.provinceTh) {
      found = await queryWiki('th', `${cleanTh} ${req.provinceTh}`);
    }
    if (!found && nameEn) {
      found = await queryWiki('en', req.provinceEn ? `${nameEn} ${req.provinceEn}` : nameEn);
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
