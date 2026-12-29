import { useEffect, useState } from 'react';
import { fetchCovers } from './placeImagesApi';
import type { PlaceImage } from './imageModel';
import { approvedCoverIds, type ReviewedCoverMeta, type ReviewedCoverRequest } from './reviewedCovers';
import { joinPendingBatch } from './sharedPending';
import { fetchWikiPhoto } from './wikiPhotos';

// One cache entry per place id. A null entry means neither Supabase nor Wikipedia returned a photo.
const cache = new Map<string, PlaceImage | null>();
const wikiAttempted = new Set<string>();
const pending = new Map<string, Promise<void>>();
const subscribers = new Set<() => void>();
let cacheGeneration = 0;

const emitCacheChange = () => {
  for (const notify of subscribers) notify();
};

/** Call after Admin changes pictures. */
export function clearCoverCache() {
  cacheGeneration += 1;
  cache.clear();
  wikiAttempted.clear();
  pending.clear();
  emitCacheChange();
}

async function loadIds(ids: readonly string[], generation: number) {
  const saved = await fetchCovers([...ids]);
  if (generation !== cacheGeneration) return;
  ids.forEach((id) => cache.set(id, saved.get(id) ?? null));
  emitCacheChange();
}

/** Share one Supabase batch between all mounted card lists, including StrictMode remounts. */
function ensureLoaded(ids: readonly string[]): Promise<void> {
  const missing = [...new Set(ids.filter((id) => !cache.has(id)))];
  return joinPendingBatch(pending, missing, async (freshIds) => {
    const generation = cacheGeneration;
    try {
      await loadIds(freshIds, generation);
    } catch {
      if (generation !== cacheGeneration) return;
      freshIds.forEach((id) => {
        if (!cache.has(id)) cache.set(id, null);
      });
    }
  });
}

function hydrateWiki(metas: ReviewedCoverMeta[], generation: number) {
  for (const meta of metas) {
    if (!meta.id || (!meta.nameTh && !meta.nameEn)) continue;
    if (cache.get(meta.id) || wikiAttempted.has(meta.id)) continue;
    wikiAttempted.add(meta.id);
    void fetchWikiPhoto(meta).then((img) => {
      if (generation !== cacheGeneration) return;
      if (img && !cache.get(meta.id)) {
        cache.set(meta.id, img);
        emitCacheChange();
      }
    });
  }
}

/**
 * Approved cover pictures from Supabase for a list of places, with automatic
 * Wikipedia/Wikimedia Commons photo fallback when no Admin photo exists yet.
 */
export function usePlaceCovers(input: ReviewedCoverRequest[]): Map<string, PlaceImage> {
  const [revision, bump] = useState(0);
  const ids = approvedCoverIds(input);
  const key = ids.join(',');

  useEffect(() => {
    let alive = true;
    const generation = cacheGeneration;
    const rerender = () => { if (alive) bump((n) => n + 1); };
    subscribers.add(rerender);

    const metas = input.filter((r): r is ReviewedCoverMeta => typeof r !== 'string' && Boolean(r.id));
    const missing = ids.filter((id) => !cache.has(id));
    if (missing.length) {
      void ensureLoaded(missing).finally(() => {
        if (alive) hydrateWiki(metas, generation);
        rerender();
      });
    } else if (metas.length) {
      hydrateWiki(metas, generation);
    }

    return () => { alive = false; subscribers.delete(rerender); };
    // revision intentionally re-checks the cache after Admin clears it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, revision]);

  const out = new Map<string, PlaceImage>();
  ids.forEach((id) => {
    const image = cache.get(id);
    if (image) out.set(id, image);
  });
  return out;
}
