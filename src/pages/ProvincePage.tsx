import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { FeatureCollection, Geometry } from 'geojson';
import { ArrowLeft, CalendarDays, Landmark, MapPin, MapPinned, Sparkles } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { escapeHtml } from '../lib/escapeHtml';
import { GeoMap, type MapPoint } from '../features/map/GeoMap';
import { loadDistrictShapes, type DistrictGeoProps } from '../features/map/geoLoader';
import { primaryColor } from '../features/map/colors';
import { useReference, type District } from '../features/provinces/useGeoData';
import { fetchCategories, fetchPlacesByProvince } from '../features/places/placesApi';
import { fetchPublishedLandmarksByProvince, type PublishedProvinceLandmark } from '../features/places/landmarksApi';
import { fetchNotebookPlacesByProvince, type NotebookPlaceItem } from '../features/places/notebookPlaces';
import { useMyPlaces } from '../features/places/useMyPlaces';
import { useCart } from '../features/cart/CartProvider';
import { useToast } from '../components/ui/Toast';
import {
  MICHELIN_META, bookingHotelUrl, googleMapsDirectionsUrl, googleMapsNearbyUrl,
} from '../features/gmaps/placeTypes';
import { highlightsByProvince } from '../features/gmaps/v2Highlights';
import { PlaceList } from '../features/places/PlaceList';
import { ImageCredit, PlaceImageView } from '../features/placeImages/PlaceImage';
import { usePlaceCovers } from '../features/placeImages/usePlaceCovers';
import type { Category, Place } from '../features/places/types';
import { Skeleton } from '../components/ui/Skeleton';
import { EmptyState } from '../components/ui/EmptyState';

const PALETTE = ['#DBEAFE', '#DCFCE7', '#FEF9C3', '#FFEDD5', '#EDE9FE', '#FCE7F3', '#CCFBF1', '#ECFCCB'];

export function ProvincePage() {
  const { slug } = useParams();
  const nav = useNavigate();
  const cart = useCart();
  const toast = useToast();
  const { provinces, regions, loading } = useReference();
  const province = provinces.find((p) => p.slug === slug || p.pcode.toLowerCase() === (slug ?? '').toLowerCase());
  const region = regions.find((r) => r.id === province?.region_id);
  const my = useMyPlaces();

  const [districts, setDistricts] = useState<District[] | null>(null);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [placesError, setPlacesError] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [landmarks, setLandmarks] = useState<PublishedProvinceLandmark[]>([]);
  const [notebook, setNotebook] = useState<NotebookPlaceItem[]>([]);
  const [nbDistrict, setNbDistrict] = useState<string>('all');
  const [shapes, setShapes] = useState<FeatureCollection<Geometry, DistrictGeoProps> | null>(null);
  const [geoError, setGeoError] = useState(false);
  const [selected, setSelected] = useState<string | null>(null); // district pcode
  const [highlight, setHighlight] = useState<string | null>(null); // place id

  useEffect(() => { fetchCategories().then(setCategories).catch(() => setCategories([])); }, []);

  useEffect(() => {
    if (!province) return;
    let alive = true;
    setDistricts(null); setShapes(null); setGeoError(false); setSelected(null); setPlaces(null); setPlacesError(null); setLandmarks([]);
    supabase.from('districts').select('id,pcode,name_th,name_en').eq('province_id', province.id).order('name_th')
      .then(({ data, error }) => {
        if (!alive) return;
        if (!error && data && data.length > 0) setDistricts(data as District[]);
      }, () => { /* fallback handled from shapes below */ });
    fetchPlacesByProvince(province.id)
      .then((d) => alive && setPlaces(d))
      .catch((e: Error) => alive && setPlacesError(e.message));
    fetchPublishedLandmarksByProvince(province.id)
      .then((d) => alive && setLandmarks(d))
      .catch(() => alive && setLandmarks([]));
    setNotebook([]); setNbDistrict('all');
    fetchNotebookPlacesByProvince(province.slug)
      .then((d) => alive && setNotebook(d))
      .catch(() => alive && setNotebook([]));
    loadDistrictShapes(province.pcode).then((d) => {
      if (!alive) return;
      setShapes(d);
      setDistricts((cur) => (cur && cur.length > 0 ? cur : d.features.map((f) => ({
        id: f.properties.pcode,
        pcode: f.properties.pcode,
        name_th: f.properties.name_th,
        name_en: f.properties.name_en,
      })).sort((a, b) => a.name_th.localeCompare(b.name_th, 'th'))));
    }).catch(() => alive && setGeoError(true));
    return () => { alive = false; };
  }, [province]);

  const colorIdx = useMemo(() => {
    const m = new Map<string, number>();
    shapes?.features.forEach((f, i) => m.set(f.properties.pcode, i % PALETTE.length));
    return m;
  }, [shapes]);
  const districtByPcode = useMemo(() => new Map((districts ?? []).map((d) => [d.pcode, d])), [districts]);
  const districtNames = useMemo(() => new Map((districts ?? []).map((d) => [d.id, d.name_th])), [districts]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    (places ?? []).forEach((p) => { if (p.district_id) c[p.district_id] = (c[p.district_id] ?? 0) + 1; });
    return c;
  }, [places]);
  const landmarkCovers = usePlaceCovers(landmarks.map((item) => ({
    id: item.place_id,
    nameTh: item.name_th,
    nameEn: item.name_en,
    provinceTh: province?.name_th,
    provinceEn: province?.name_en,
  })));
  const notebookDistricts = useMemo(() => [...new Set(notebook.map((n) => n.district_th))], [notebook]);
  const visibleNotebook = useMemo(
    () => (nbDistrict === 'all' ? notebook : notebook.filter((n) => n.district_th === nbDistrict)),
    [notebook, nbDistrict],
  );
  const notebookCovers = usePlaceCovers(visibleNotebook.map((item) => ({
    id: item.id,
    nameTh: item.name_th,
    provinceTh: province?.name_th,
    provinceEn: province?.name_en,
  })));

  const selectedDistrictId = selected ? districtByPcode.get(selected)?.id ?? null : null;
  const points: MapPoint[] = useMemo(() => (places ?? [])
    .filter((p) => p.lat != null && p.lng != null && (!selectedDistrictId || p.district_id === selectedDistrictId))
    .map((p) => ({
      id: p.id, lat: p.lat as number, lng: p.lng as number, title: p.name_th,
      color: catById.get(p.category_id)?.color ?? '#64748B', highlight: p.id === highlight,
    })), [places, selectedDistrictId, catById, highlight]);

  if (loading) return <Skeleton className="h-96" />;
  if (!province) {
    return (
      <EmptyState icon={<MapPinned size={40} />} title="ไม่พบจังหวัดนี้"
        action={<Link to="/" className="text-primary underline">กลับหน้าแรก</Link>} />
    );
  }

  const toggle = (pcode: string) => setSelected((cur) => (cur === pcode ? null : pcode));
  const focusPlace = (id: string) => {
    setHighlight(id);
    document.getElementById(`place-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="space-y-4">
      <header className="flex items-start gap-2">
        <Link to="/" aria-label="กลับ" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl hover:bg-surface-2">
          <ArrowLeft />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">{province.name_th}</h1>
          <p className="text-sm text-muted">{province.name_en} · {region?.name_th}</p>
        </div>
      </header>

      <section className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-line bg-surface p-3">
          <p className="flex items-center gap-1 text-xs text-muted"><CalendarDays size={14} /> ช่วงที่เหมาะ</p>
          <p className="font-semibold">{province.best_season ?? 'รอข้อมูล'}</p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-3">
          <p className="flex items-center gap-1 text-xs text-muted"><Landmark size={14} /> อำเภอ</p>
          <p className="font-semibold">{districts ? districts.length : '…'}</p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-3">
          <p className="flex items-center gap-1 text-xs text-muted"><MapPin size={14} /> สถานที่</p>
          <p className="font-semibold">{places ? places.length : '…'}</p>
        </div>
      </section>
      {province.summary && <p className="text-sm">{province.summary}</p>}

      {/* ---------- Google Maps 1-Tap Category Explorer (all 77 provinces) ---------- */}
      <section className="space-y-2 rounded-2xl border border-line bg-surface p-3 shadow-xs">
        <p className="text-xs font-semibold text-muted">📍 ค้นหาเพิ่มเติมใน{province.name_th} บน Google Maps</p>
        <div className="flex flex-wrap gap-1.5">
          {[
            { label: '⭐ ร้านดัง / มิชลิน', kw: 'ร้านอาหารดัง มิชลิน' },
            { label: '☕ คาเฟ่ถ่ายรูปสวย', kw: 'คาเฟ่' },
            { label: '🍜 Street Food / ตลาดโต้รุ่ง', kw: 'ตลาดโต้รุ่ง สตรีทฟู้ด' },
            { label: '🎢 กิจกรรมผจญภัย', kw: 'กิจกรรมผจญภัย สวนน้ำ ซิปไลน์' },
            { label: '🖼️ พิพิธภัณฑ์', kw: 'พิพิธภัณฑ์' },
          ].map((x) => (
            <a
              key={x.label}
              href={googleMapsNearbyUrl(x.kw, province.name_th)}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium hover:border-primary hover:text-primary"
            >
              {x.label}
            </a>
          ))}
          <a
            href={bookingHotelUrl(province.name_th)}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20"
          >
            🏨 ดูที่พักใน{province.name_th}
          </a>
        </div>
      </section>

      {(() => {
        const extras = highlightsByProvince(province.slug);
        if (!extras.length) return null;
        return (
          <section className="space-y-2.5 rounded-2xl border border-line bg-surface p-3 shadow-xs sm:p-4">
            <h2 className="text-base font-bold">⭐ มิชลิน · คาเฟ่ดัง · ผจญภัยแนะนำใน{province.name_th}</h2>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {extras.map((sp) => {
                const m = sp.michelinTier ? MICHELIN_META[sp.michelinTier] : null;
                return (
                  <article key={sp.id} className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-surface-2 p-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {m && (
                          <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: m.bg, color: m.fg }}>
                            {m.short}
                          </span>
                        )}
                        <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">★ {sp.rating.toFixed(1)} · {sp.priceRange}</span>
                      </div>
                      <h3 className="text-sm font-bold">{sp.nameTh}</h3>
                      <p className="text-xs text-muted">{sp.highlightTh}</p>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <a
                        href={googleMapsDirectionsUrl({ name: sp.nameTh, province: sp.provinceTh, lat: sp.lat, lng: sp.lng })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 flex-1 items-center justify-center rounded-lg border border-primary text-xs font-semibold text-primary hover:bg-primary/10"
                      >
                        นำทาง Google Maps
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })()}

      {notebook.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-line bg-surface p-3 shadow-sm sm:p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-bold">📓 สถานที่จากสมุดบันทึกเที่ยวไทย ({notebook.length} แห่ง)</h2>
              <p className="text-[11px] text-muted">จัดกลุ่มตามอำเภอพร้อมรูปถ่ายจริงจาก Google Maps / Wikimedia</p>
            </div>
          </div>
          <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
            <button
              type="button"
              onClick={() => setNbDistrict('all')}
              className={`min-h-8 shrink-0 rounded-full px-3 text-xs font-medium ${nbDistrict === 'all' ? 'bg-primary text-on-primary' : 'border border-line bg-surface-2'}`}
            >
              ทุกอำเภอ ({notebook.length})
            </button>
            {notebookDistricts.map((dist) => (
              <button
                key={dist}
                type="button"
                onClick={() => setNbDistrict(dist)}
                className={`min-h-8 shrink-0 rounded-full px-3 text-xs font-medium ${nbDistrict === dist ? 'bg-primary text-on-primary' : 'border border-line bg-surface-2'}`}
              >
                อ.{dist} ({notebook.filter((n) => n.district_th === dist).length})
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {visibleNotebook.map((item) => {
              const cover = notebookCovers.get(item.id) ?? null;
              return (
                <article key={item.id} className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface-2 shadow-2xs">
                  <div className="relative">
                    <PlaceImageView image={cover} placeName={item.name_th} seed={item.id} ratio="4/3" rounded={false} />
                    <span className="absolute right-1.5 top-1.5 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-xs">
                      อ.{item.district_th}
                    </span>
                  </div>
                  {cover && <ImageCredit image={cover} className="line-clamp-1 px-2 pt-1 text-[9px]" />}
                  <div className="flex flex-1 flex-col justify-between gap-2 p-2.5">
                    <p className="line-clamp-2 text-sm font-semibold leading-snug">{item.name_th}</p>
                    <a
                      href={googleMapsDirectionsUrl({ name: item.name_th, province: province.name_th })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-8 items-center justify-center rounded-lg border border-primary/60 text-[11px] font-semibold text-primary hover:bg-primary/10"
                    >
                      นำทาง Google Maps
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {landmarks.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-line bg-surface p-3 shadow-sm sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold"><Landmark size={18} className="text-primary" /> 10 แลนด์มาร์กห้ามพลาด</h2>
              <p className="text-[11px] text-muted">แตะการ์ดเพื่อดูรายละเอียด หรือกดจัดทริปด่วนใน 1 คลิก</p>
            </div>
            {(places ?? []).length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const byId = new Map((places ?? []).map((pl) => [pl.id, pl]));
                  const picks = landmarks.map((l) => byId.get(l.place_id)).filter((x): x is Place => Boolean(x)).slice(0, 6);
                  const targets = picks.length ? picks : (places ?? []).slice(0, 6);
                  targets.forEach((pl) => cart.add(pl));
                  toast(`เพิ่ม ${targets.length} แลนด์มาร์กของ${province.name_th} ลงตะกร้าทริปแล้ว`, 'success');
                  nav('/cart');
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-on-primary shadow-xs hover:opacity-95"
              >
                <Sparkles size={14} /> จัดทริปด่วนจังหวัดนี้
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {landmarks.map((item) => {
              const cover = landmarkCovers.get(item.place_id) ?? null;
              return (
                <article key={item.id} className="group overflow-hidden rounded-xl border border-line bg-surface-2 shadow-xs transition hover:-translate-y-0.5 hover:shadow-md">
                  <div className="relative overflow-hidden">
                    <Link to={`/place/${item.place_id}`} tabIndex={-1} aria-hidden="true" className="block transition duration-300 group-hover:scale-105">
                      <PlaceImageView image={cover} placeName={item.name_th} seed={item.place_id} ratio="4/3" rounded={false} />
                    </Link>
                    <span className="absolute right-1.5 top-1.5 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">#{item.rank}</span>
                  </div>
                  {cover && <ImageCredit image={cover} className="line-clamp-1 px-2 pt-1 text-[9px]" />}
                  <div className="p-2.5">
                    <Link to={`/place/${item.place_id}`} className="line-clamp-2 text-sm font-semibold leading-snug hover:text-primary">{item.name_th}</Link>
                    <p className="mt-1 line-clamp-2 text-xs text-muted">{item.landmark_reason_th}</p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {geoError ? (
        <p className="rounded-xl bg-amber-100 p-3 text-sm text-amber-900">ยังไม่มีไฟล์ขอบเขตอำเภอของจังหวัดนี้</p>
      ) : !shapes ? (
        <Skeleton className="h-[55vh] min-h-[320px]" />
      ) : (
        <GeoMap<DistrictGeoProps>
          data={shapes}
          className="faded-tiles h-[55vh] min-h-[320px] max-h-[640px]"
          getId={(p) => p.pcode}
          selectedId={selected}
          onSelect={toggle}
          onOpen={toggle}
          points={points}
          onPointClick={focusPlace}
          getLabel={(p) => p.name_th}
          getTooltip={(p) => `<b>${escapeHtml(p.name_th)}</b>`}
          getStyle={(p, isSel) => ({
            fillColor: PALETTE[colorIdx.get(p.pcode) ?? 0],
            fillOpacity: selected && !isSel ? 0.3 : 0.75,
            color: isSel ? primaryColor() : '#334155',
            weight: isSel ? 3.5 : 1,
          })}
        />
      )}

      <section>
        <h2 className="mb-2 font-semibold">อำเภอ <span className="text-xs font-normal text-muted">แตะเพื่อกรองสถานที่</span></h2>
        {!districts ? (
          <Skeleton className="h-24" />
        ) : districts.length === 0 ? (
          <p className="text-sm text-muted">ยังไม่มีรายชื่ออำเภอ — รัน supabase/seed_geo.sql</p>
        ) : (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            {districts.map((d) => (
              <button key={d.id} type="button" onClick={() => toggle(d.pcode)}
                className={`flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-3 text-sm
                  ${selected === d.pcode ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface'}`}>
                {d.name_th}
                <span className="rounded-full bg-black/10 px-2 text-xs">{counts[d.id] ?? 0}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {placesError ? (
        <p className="text-sm text-red-600">{placesError}</p>
      ) : !places ? (
        <div className="space-y-3"><Skeleton className="h-32" /><Skeleton className="h-32" /></div>
      ) : (
        <PlaceList places={places} categories={categories} districtNames={districtNames}
          provinceNameTh={province.name_th} provinceNameEn={province.name_en}
          districtFilter={selectedDistrictId} onClearDistrict={() => setSelected(null)}
          my={my} highlightId={highlight} />
      )}
    </div>
  );
}
