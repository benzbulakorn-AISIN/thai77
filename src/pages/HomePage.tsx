import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award, Bookmark, Camera, CalendarDays, ChevronRight, Compass, LogIn, Luggage, MapPinPlus, Share2, Sparkles, Users,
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
import { SocialShareSheet } from '../features/share/SocialShareSheet';

const OUTLINE_LINK =
  'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-primary px-4 font-medium text-primary hover:bg-primary/5';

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
  const { user, profile, loading: authLoading } = useAuth();
  const { regions, provinces, error: refError, loading: refLoading } = useReference();
  const stats = useProvinceStats();
  const cart = useCart();
  const want = useWantList();
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [tripError, setTripError] = useState<string | null>(null);
  const [socialOpen, setSocialOpen] = useState(false);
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

  const name = displayName(profile?.display_name, user?.email);
  const greeting = greetingForHour(new Date().getHours());
  const base = import.meta.env.BASE_URL || '/';
  const heroBg = `${base.endsWith('/') ? base : `${base}/`}img/login.jpg`;

  const tiles = [
    { to: '/explore', Icon: Bookmark, label: 'ที่สนใจ', sub: `${want.items.length} แห่ง${user ? '' : ' · ในเครื่องนี้'}` },
    { to: '/cart', Icon: Luggage, label: 'ตะกร้าทริป', sub: `${cart.items.length} แห่ง` },
    { to: '/memories', Icon: Camera, label: 'ความทรงจำ', sub: user ? `ไปแล้ว ${totals.visited} แห่ง` : 'เข้าสู่ระบบเพื่อใช้' },
    { to: '/my-places', Icon: MapPinPlus, label: 'สถานที่ส่วนตัว', sub: 'เพิ่มที่ของคุณเอง' },
  ];

  return (
    <div className="space-y-5">
      {/* ---------- Hero Banner ---------- */}
      <section className="relative overflow-hidden rounded-3xl border border-line bg-surface shadow-sm">
        <div className="relative min-h-[210px] sm:min-h-[240px]">
          <img
            src={heroBg}
            alt="ภาพประกอบการเดินทางท่องเที่ยวทั่วประเทศไทย"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/20" />
          <div className="relative flex min-h-[210px] flex-col justify-between p-4 text-white sm:min-h-[240px] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-medium backdrop-blur-md">
                <Award size={14} /> {badge.emoji} {badge.label}
              </span>
              <button
                type="button"
                onClick={() => setSocialOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-medium text-white backdrop-blur-md hover:bg-white/30"
              >
                <Share2 size={13} /> แชร์การ์ด 77 จังหวัด
              </button>
            </div>
            <div className="space-y-3 pt-6">
              <div>
                <h1 className="text-2xl font-bold leading-tight drop-shadow-xs sm:text-3xl">
                  {greeting}{name ? ` ${name}` : ''}
                </h1>
                <p className="mt-0.5 text-sm text-white/85">วางแผนทริป คำนวณงบ เก็บความทรงจำ และแชร์ลง Social ครบในที่เดียว</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  to="/explore"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-on-primary shadow-md hover:opacity-95"
                >
                  <Compass size={18} /> เริ่มสำรวจ 77 จังหวัด
                </Link>
                <Link
                  to="/search"
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-white/20 px-4 text-sm font-medium text-white backdrop-blur-md hover:bg-white/30"
                >
                  <Sparkles size={16} /> ค้นหาที่เที่ยว
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Visual 6-Region Discovery Strip ---------- */}
      {cards.length > 0 && (
        <section aria-label="สำรวจตามภูมิภาค" className="space-y-2.5">
          <div className="flex items-baseline justify-between">
            <h2 className="text-base font-bold">สำรวจตามภูมิภาค</h2>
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
                    <RegionImage code={c.code} name={c.name} ratio="4/3" rounded={false} />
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
            <p className="text-sm text-muted">ความคืบหน้าทั่วไทย</p>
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
            <p className="text-sm text-muted">ยังไม่มีทริปที่กำลังจะไป — เลือกสถานที่แล้วกด “จัดทริป” ในหน้าสำรวจ</p>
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

      <SocialShareSheet
        open={socialOpen}
        onClose={() => setSocialOpen(false)}
        data={{
          kind: 'passport',
          title: `เก็บแต้มเที่ยวไทย ${progress.done}/${TOTAL_PROVINCES} จังหวัด`,
          subtitle: `${badge.emoji} ${badge.label} · เคยไป ${totals.visited} สถานที่`,
          progressText: `${progress.done}/${TOTAL_PROVINCES} จังหวัด (${progress.pct}%)`,
        }}
      />
    </div>
  );
}
