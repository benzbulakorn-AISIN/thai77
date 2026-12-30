import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Award, Bookmark, Camera, CalendarDays, ChevronRight, Compass, LogIn, Luggage, MapPin, MapPinPlus, Navigation, Plus, Search, Share2, Sparkles, Star, Users,
} from 'lucide-react';
import { useAuth } from '../features/auth/AuthProvider';
import { useCart } from '../features/cart/CartProvider';
import { useReference } from '../features/provinces/useGeoData';
import { useProvinceStatsWithGuest as useProvinceStats } from '../features/guest/useStatsWithGuest';
import { useWantList } from '../features/explore/useWantList';
import { regionCards } from '../features/explore/exploreModel';
import { listTrips, type TripSummary } from '../features/trips/tripsApi';
import { fmtDateTh, todayIso } from '../features/routing/time';
import {
  TOTAL_PROVINCES, countdownText, displayName, greetingForHour, percent, pickNextTrip, provinceProgress, sumStats,
} from '../features/home/homeModel';
import { RegionImage } from '../components/ui/RegionImage';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';
import { PlaceImageView } from '../features/placeImages/PlaceImage';
import { usePlaceCovers } from '../features/placeImages/usePlaceCovers';
import { SocialShareSheet, type SocialCardData } from '../features/share/SocialShareSheet';
import {
  MICHELIN_META, SUPER_CATEGORIES, googleMapsDirectionsUrl, googleMapsNearbyUrl, type SuperCategoryId,
} from '../features/gmaps/placeTypes';
import { highlightsByCategory, type V2Spot } from '../features/gmaps/v2Highlights';
import type { Place } from '../features/places/types';

const OUTLINE_LINK =
  'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-primary px-4 font-medium text-primary hover:bg-primary/5';

type SpotFilter = 'all' | 'michelin' | 'cafe' | 'adventure' | 'museum' | 'market';

const SPOT_TABS: { id: SpotFilter; label: string }[] = [
  { id: 'all', label: '🔥 ยอดฮิตทั้งหมด' },
  { id: 'michelin', label: '⭐ มิชลินไกด์' },
  { id: 'cafe', label: '☕ คาเฟ่ดัง' },
  { id: 'adventure', label: '🎢 ผจญภัย' },
  { id: 'market', label: '🛍️ สตรีทฟู้ด' },
  { id: 'museum', label: '🖼️ พิพิธภัณฑ์' },
];

function rankBadge(done: number): { label: string; emoji: string } {
  if (done >= 77) return { label: 'ตำนาน 77 จังหวัด', emoji: '👑' };
  if (done >= 40) return { label: 'เซียนเที่ยวทั่วไทย', emoji: '🏆' };
  if (done >= 15) return { label: 'นักสำรวจภูมิภาค', emoji: '🧭' };
  if (done >= 5) return { label: 'นักเดินทางตัวจริง', emoji: '🎒' };
  return { label: 'นักเดินทางมือใหม่', emoji: '🌱' };
}

function ProgressRing({ pct }: { pct: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-20 w-20 shrink-0" role="img" aria-label={`ไปแล้ว ${pct}%`}>
      <svg viewBox="0 0 84 84" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="42" cy="42" r={r} fill="none" strokeWidth="9" stroke="var(--surface-2)" />
        <circle cx="42" cy="42" r={r} fill="none" strokeWidth="9" strokeLinecap="round" stroke="var(--primary)"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} className="transition-[stroke-dashoffset] duration-700" />
      </svg>
      <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-sm font-bold">{pct}%</span>
    </div>
  );
}

export function HomePage() {
  const nav = useNavigate();
  const toast = useToast();
  const { user, profile, loading: authLoading } = useAuth();
  const { regions, provinces, error: refError, loading: refLoading } = useReference();
  const stats = useProvinceStats();
  const cart = useCart();
  const want = useWantList();
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [tripError, setTripError] = useState<string | null>(null);
  const [quickSearch, setQuickSearch] = useState('');
  const [spotTab, setSpotTab] = useState<SpotFilter>('all');
  const [socialData, setSocialData] = useState<SocialCardData | null>(null);
  const uid = user?.id ?? null;

  useEffect(() => {
    if (!uid) { setTrips(null); setTripError(null); return; }
    let alive = true;
    listTrips()
      .then((t) => { if (alive) { setTrips(t); setTripError(null); } })
      .catch((e: Error) => { if (alive) setTripError(e.message); });
    return () => { alive = false; };
  }, [uid]);

  const next = useMemo(() => (trips ? pickNextTrip(trips, todayIso()) : null), [trips]);
  const cards = useMemo(() => regionCards(regions, provinces, stats), [regions, provinces, stats]);
  const progress = useMemo(() => provinceProgress(provinces.map((p) => p.id), stats), [provinces, stats]);
  const totals = useMemo(() => sumStats(stats), [stats]);
  const badge = rankBadge(progress.done);
  const spots = useMemo(() => highlightsByCategory(spotTab), [spotTab]);
  const spotCovers = usePlaceCovers(spots.slice(0, 6).map((sp) => ({
    id: sp.id,
    nameTh: sp.nameTh,
    nameEn: sp.nameEn,
    provinceTh: sp.provinceTh,
  })));

  const name = displayName(profile?.display_name, user?.email);
  const greeting = greetingForHour(new Date().getHours());
  const base = import.meta.env.BASE_URL || '/';
  const b = base.endsWith('/') ? base : `${base}/`;
  const heroBg = `${b}img/login.jpg`;

  const onSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = quickSearch.trim();
    nav(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
  };

  const onPickSuperCat = (id: SuperCategoryId, searchTh: string) => {
    if (id === 'dining') { setSpotTab('michelin'); return; }
    if (id === 'cafe' || id === 'adventure' || id === 'museum' || id === 'market') {
      setSpotTab(id);
      return;
    }
    if (id === 'stay') {
      window.open(googleMapsNearbyUrl('ที่พัก โรงแรม รีสอร์ต', 'ประเทศไทย'), '_blank', 'noopener,noreferrer');
      return;
    }
    nav(`/search?q=${encodeURIComponent(searchTh)}`);
  };

  const addSpotToCart = (spot: V2Spot) => {
    const prov = provinces.find((p) => p.slug === spot.provinceSlug || p.pcode === spot.provincePcode);
    const fakePlace: Place = {
      id: spot.id,
      name_th: spot.nameTh,
      name_en: spot.nameEn,
      province_id: prov?.id ?? spot.provincePcode,
      district_id: null,
      category_id: spot.superCategory,
      short_description: spot.highlightTh,
      highlights: spot.tags,
      lat: spot.lat,
      lng: spot.lng,
      address: spot.provinceTh,
      opening_hours_text: null,
      closed_days_text: null,
      fee_thai: null,
      fee_foreigner: null,
      parking_fee: null,
      est_cost_per_person: spot.priceRange === '฿' ? 150 : spot.priceRange === '฿฿' ? 400 : spot.priceRange === '฿฿฿' ? 1000 : 2500,
      suggested_minutes: 90,
      best_time_of_day: null,
      best_months: [],
      phone: null,
      website_url: null,
      social_url: null,
      google_maps_url: googleMapsDirectionsUrl({ name: spot.nameTh, province: spot.provinceTh, lat: spot.lat, lng: spot.lng }),
      popularity: 10,
      state: 'active',
      verification: 'verified',
      verified_at: null,
      is_demo: false,
    };
    cart.add(fakePlace);
    toast(`เพิ่ม "${spot.nameTh}" ลงตะกร้าทริปแล้ว`, 'success');
  };

  const openPassportShare = () => setSocialData({
    kind: 'passport',
    title: `เก็บแต้มเที่ยวไทย ${progress.done}/${TOTAL_PROVINCES} จังหวัด`,
    subtitle: `${badge.emoji} ${badge.label} · เคยไป ${totals.visited} สถานที่`,
    progressText: `${progress.done}/${TOTAL_PROVINCES} จังหวัด (${progress.pct}%)`,
    visitedCount: progress.done,
  });

  const openSpotShare = (spot: V2Spot) => setSocialData({
    kind: 'memory',
    title: spot.nameTh,
    subtitle: spot.michelinTier ? MICHELIN_META[spot.michelinTier].short : spot.highlightTh,
    provinceName: spot.provinceTh,
    rating: spot.rating,
    note: spot.highlightTh,
    photoUrl: spotCovers.get(spot.id)?.external_url ?? null,
    progressText: spot.michelinTier ? MICHELIN_META[spot.michelinTier].label : `${spot.provinceTh} · ★ ${spot.rating}`,
  });

  const tiles = [
    { to: '/explore', Icon: Bookmark, label: 'ที่สนใจ', sub: `${want.items.length} แห่ง${user ? '' : ' · ในเครื่องนี้'}` },
    { to: '/cart', Icon: Luggage, label: 'ตะกร้าทริป', sub: `${cart.items.length} แห่ง` },
    { to: '/memories', Icon: Camera, label: 'ความทรงจำ', sub: user ? `ไปแล้ว ${totals.visited} แห่ง` : 'เข้าสู่ระบบเพื่อใช้' },
    { to: '/my-places', Icon: MapPinPlus, label: 'สถานที่ส่วนตัว', sub: 'เพิ่มที่ของคุณเอง' },
  ];

  return (
    <div className="space-y-6">
      {/* ---------- v2 Editorial Hero + Instant Search ---------- */}
      <section className="relative overflow-hidden rounded-3xl border border-line bg-surface shadow-md">
        <div className="relative min-h-[250px] sm:min-h-[280px]">
          <img
            src={heroBg}
            alt="ภาพประกอบการเดินทางท่องเที่ยวทั่วประเทศไทย"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/55 to-slate-950/25" />
          <div className="relative flex min-h-[250px] flex-col justify-between p-4 text-white sm:min-h-[280px] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-medium backdrop-blur-md">
                <Award size={14} /> {badge.emoji} {badge.label} · {progress.done}/{TOTAL_PROVINCES} จังหวัด
              </span>
              <button
                type="button"
                onClick={openPassportShare}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-medium text-white backdrop-blur-md transition hover:bg-white/30"
              >
                <Share2 size={13} /> สร้างการ์ด Social
              </button>
            </div>

            <div className="space-y-3 pt-4">
              <div>
                <h1 className="text-2xl font-bold leading-tight drop-shadow-xs sm:text-3xl">
                  {greeting}{name ? ` ${name}` : ''}
                </h1>
                <p className="mt-0.5 text-xs text-white/85 sm:text-sm">
                  เที่ยวครบ 77 จังหวัด · แลนด์มาร์ก · วัดดัง · อุทยานฯ · คาเฟ่ · ร้านมิชลิน · จัดทริปและหารงบในแอปเดียว
                </p>
              </div>

              <form onSubmit={onSearchSubmit} className="flex gap-2">
                <div className="relative flex-1">
                  <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    value={quickSearch}
                    onChange={(e) => setQuickSearch(e.target.value)}
                    placeholder="ค้นหาจังหวัด, วัด, อุทยาน, คาเฟ่, ร้านดัง..."
                    aria-label="ค้นหาที่เที่ยวทั่วไทย"
                    className="min-h-11 w-full rounded-xl bg-white/95 pl-10 pr-3 text-sm text-slate-900 shadow-md placeholder:text-slate-500 focus:outline-2 focus:outline-primary"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary shadow-md hover:opacity-95"
                >
                  ค้นหา
                </button>
              </form>

              <div className="flex flex-wrap gap-2">
                <Link
                  to="/explore"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-white/20 px-4 text-xs font-semibold text-white backdrop-blur-md hover:bg-white/30"
                >
                  <Compass size={15} /> เปิดแผนที่ 77 จังหวัด
                </Link>
                <button
                  type="button"
                  onClick={openPassportShare}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-amber-400/90 px-4 text-xs font-semibold text-slate-950 shadow-xs hover:bg-amber-300"
                >
                  <Sparkles size={15} /> แชร์พาสปอร์ตเที่ยวไทย
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- 9 Google Maps Super-Categories ---------- */}
      <section aria-label="หมวดหมู่สถานที่ Google Maps" className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-bold">สำรวจตามสไตล์เที่ยว</h2>
          <span className="text-[11px] text-muted">อ้างอิงหมวดหมู่ Google Maps</span>
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {SUPER_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => onPickSuperCat(cat.id, cat.searchQueryTh)}
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-xs font-medium shadow-2xs transition hover:-translate-y-0.5 hover:border-primary hover:text-primary"
            >
              <span aria-hidden="true">{cat.emoji}</span>
              <span>{cat.shortTh}</span>
            </button>
          ))}
        </div>
      </section>

      {/* ---------- Michelin Guide, Cafes, Street Food & Adventure Spotlight ---------- */}
      <section aria-label="รวมร้านมิชลิน คาเฟ่ และกิจกรรมเด็ด" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-bold">⭐ มิชลิน · คาเฟ่ดัง · ผจญภัย · สตรีทฟู้ด</h2>
            <p className="text-xs text-muted">ปักหมุดพิกัด Google Maps จริง กดนำทางหรือใส่ทริปได้ทันที</p>
          </div>
        </div>

        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {SPOT_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSpotTab(tab.id)}
              className={`min-h-9 shrink-0 rounded-full px-3.5 text-xs font-semibold transition ${spotTab === tab.id ? 'bg-primary text-on-primary shadow-xs' : 'border border-line bg-surface text-muted hover:text-fg'}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
          {spots.slice(0, 6).map((spot) => {
            const michelin = spot.michelinTier ? MICHELIN_META[spot.michelinTier] : null;
            const gmapsDir = googleMapsDirectionsUrl({ name: spot.nameTh, province: spot.provinceTh, lat: spot.lat, lng: spot.lng });
            return (
              <article key={spot.id} className="flex w-72 shrink-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-xs transition hover:-translate-y-0.5 hover:shadow-md sm:w-auto">
                <div className="relative overflow-hidden bg-surface-2">
                  <PlaceImageView
                    image={spotCovers.get(spot.id) ?? null}
                    placeName={spot.nameTh}
                    seed={spot.id}
                    ratio="16/9"
                    rounded={false}
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                  <div className="absolute left-2 top-2 flex flex-wrap gap-1">
                    {michelin && (
                      <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold shadow-xs" style={{ background: michelin.bg, color: michelin.fg }}>
                        {michelin.short}
                      </span>
                    )}
                  </div>
                  <span className="absolute right-2 top-2 inline-flex items-center gap-0.5 rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-semibold text-amber-300 backdrop-blur-xs">
                    <Star size={11} className="fill-amber-300" /> {spot.rating.toFixed(1)} · {spot.priceRange}
                  </span>
                  <div className="absolute inset-x-2.5 bottom-2 text-white">
                    <h3 className="truncate text-sm font-bold leading-snug">{spot.nameTh}</h3>
                    <p className="flex items-center gap-1 truncate text-[11px] text-white/85">
                      <MapPin size={11} /> {spot.provinceTh}
                    </p>
                  </div>
                </div>
                <div className="flex flex-1 flex-col justify-between gap-3 p-3">
                  <div className="space-y-2">
                    <p className="line-clamp-2 text-xs text-muted">{spot.highlightTh}</p>
                    <div className="flex flex-wrap gap-1">
                      {spot.tags.slice(0, 3).map((tag) => (
                        <span key={tag} className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] text-muted">{tag}</span>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => addSpotToCart(spot)}
                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl bg-primary px-2 text-[11px] font-semibold text-on-primary hover:opacity-95"
                    >
                      <Plus size={13} /> ใส่ทริป
                    </button>
                    <a
                      href={gmapsDir}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border border-line bg-surface-2 px-2 text-[11px] font-medium hover:border-primary"
                    >
                      <Navigation size={12} /> นำทาง
                    </a>
                    <button
                      type="button"
                      onClick={() => openSpotShare(spot)}
                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border border-primary/40 bg-primary/10 px-2 text-[11px] font-medium text-primary hover:bg-primary/20"
                    >
                      <Sparkles size={12} /> Social
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* ---------- Visual 6-Region Discovery Strip ---------- */}
      {cards.length > 0 && (
        <section aria-label="สำรวจตามภูมิภาค" className="space-y-2.5">
          <div className="flex items-baseline justify-between">
            <h2 className="text-base font-bold">สำรวจตาม 6 ภูมิภาค</h2>
            <Link to="/explore" className="text-xs font-medium text-primary hover:underline">ดูแผนที่ทั้งหมด</Link>
          </div>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 lg:grid-cols-6">
            {cards.map((c) => (
              <Link
                key={c.code}
                to={`/explore?region=${c.code}`}
                className="group relative w-40 shrink-0 overflow-hidden rounded-2xl border border-line bg-surface shadow-xs transition hover:-translate-y-0.5 hover:shadow-md sm:w-auto"
              >
                <div className="overflow-hidden">
                  <div className="transition duration-300 group-hover:scale-105">
                    <RegionImage code={c.code} name={c.name} color={c.color} square />
                  </div>
                </div>
                <div className="p-2.5">
                  <p className="truncate text-sm font-semibold">{c.name}</p>
                  <p className="text-[11px] text-muted">{c.visitedCount}/{c.provinceCount} จังหวัด</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ---------- Progress Card ---------- */}
      <section aria-label="ความคืบหน้า" className="space-y-4 rounded-2xl border border-line bg-surface p-4 shadow-xs">
        <div className="flex items-center gap-4">
          <ProgressRing pct={progress.pct} />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted">พาสปอร์ตเที่ยวไทย 77 จังหวัด</p>
            <p className="text-2xl font-bold">{progress.done}/{TOTAL_PROVINCES} <span className="text-base font-normal">จังหวัด</span></p>
            <p className="text-sm text-muted">{totals.visited} สถานที่ที่เคยไป · ในระบบ {totals.total.toLocaleString('th-TH')} แห่ง</p>
            {!authLoading && !user && totals.visited > 0 && (
              <p className="mt-1 text-xs text-muted">นับจากที่บันทึกไว้ในเครื่องนี้ · เข้าสู่ระบบเพื่อเก็บถาวร</p>
            )}
          </div>
        </div>

        {refLoading ? (
          <Skeleton className="h-28" />
        ) : cards.length > 0 ? (
          <ul className="space-y-2.5" aria-label="ความคืบหน้าแต่ละภาค">
            {cards.map((c) => (
              <li key={c.code}>
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2">
                    <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ background: c.color }} />{c.name}
                  </span>
                  <span className="text-muted">{c.visitedCount}/{c.provinceCount}</span>
                </div>
                <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-surface-2">
                  <div className="h-full rounded-full transition-all duration-500" style={{ width: `${percent(c.visitedCount, c.provinceCount)}%`, background: c.color }} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl bg-amber-100 p-3 text-sm text-amber-900">
            {refError ?? 'ยังไม่มีรายชื่อจังหวัดในฐานข้อมูล — รัน supabase/seed_geo.sql ใน Supabase SQL Editor'}
          </p>
        )}
      </section>

      {/* ---------- Next Trip ---------- */}
      <section aria-label="ทริปที่กำลังจะไป" className="space-y-2">
        <h2 className="text-base font-bold">ทริปที่กำลังจะไป</h2>
        {authLoading ? (
          <Skeleton className="h-24" />
        ) : !user ? (
          <div className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-xs">
            <p className="text-sm text-muted">เข้าสู่ระบบเพื่อบันทึกทริป หารงบกับเพื่อน เก็บความทรงจำ และซิงก์ความคืบหน้า 77 จังหวัดข้ามเครื่อง</p>
            <Link to="/auth/login" className={OUTLINE_LINK}><LogIn size={18} /> เข้าสู่ระบบ</Link>
          </div>
        ) : tripError ? (
          <p className="rounded-2xl border border-line bg-surface p-4 text-sm text-red-600">{tripError}</p>
        ) : trips === null ? (
          <Skeleton className="h-24" />
        ) : next ? (
          <Link to={`/trips/${next.trip.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 shadow-xs transition hover:shadow-md">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-on-primary"><Luggage size={22} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{next.trip.name}</span>
              <span className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
                <span className="inline-flex items-center gap-1"><CalendarDays size={12} /> {fmtDateTh(next.trip.start_date)} – {fmtDateTh(next.trip.end_date, true)}</span>
                <span className="inline-flex items-center gap-1"><Users size={12} /> {next.trip.travelers} คน</span>
              </span>
              <span className="mt-1 inline-block rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-primary">{countdownText(next)}</span>
            </span>
            <ChevronRight className="shrink-0 text-muted" />
          </Link>
        ) : (
          <div className="space-y-2 rounded-2xl border border-line bg-surface p-4 shadow-xs">
            <p className="text-sm text-muted">ยังไม่มีทริปที่กำลังจะไป — กด “+ ใส่ทริป” ด้านบน หรือเลือกจากแผนที่ 77 จังหวัด</p>
            {cart.items.length > 0 && <Link to="/cart" className="inline-block text-sm text-primary underline">ดูตะกร้า ({cart.items.length} แห่ง)</Link>}
          </div>
        )}
      </section>

      {/* ---------- Shortcuts ---------- */}
      <section aria-label="ทางลัด" className="grid grid-cols-2 gap-2.5 sm:gap-3">
        {tiles.map(({ to, Icon, label, sub }) => (
          <Link key={label} to={to} className="flex min-h-20 items-center gap-2.5 rounded-2xl border border-line bg-surface p-2.5 shadow-xs transition hover:-translate-y-0.5 hover:shadow-md sm:gap-3 sm:p-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-primary sm:h-11 sm:w-11"><Icon size={20} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium sm:text-base">{label}</span>
              <span className="block truncate text-[11px] text-muted sm:text-xs">{sub}</span>
            </span>
          </Link>
        ))}
      </section>

      {socialData && (
        <SocialShareSheet
          open
          onClose={() => setSocialData(null)}
          data={socialData}
        />
      )}
    </div>
  );
}
