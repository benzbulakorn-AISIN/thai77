import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Calculator, Copy, Info, LoaderCircle, Pencil, Plus, Receipt, Settings, TriangleAlert, Undo2, Wallet } from 'lucide-react';
import { useAuth } from '../features/auth/AuthProvider';
import { loadTrip, updateTrip } from '../features/trips/tripsApi';
import { computeTrip } from '../features/trips/schedule';
import { fmtDateTh } from '../features/routing/time';
import {
  addBudgetItem, autoRowsMatchExpected, BudgetAutoReplaceError, clearBudgetActual, deleteBudgetItem, fetchBudgetCategories,
  fetchBudgetItems, fetchFuelDefaults, fetchMembers, replaceAutoRows, updateBudgetItem,
  type AutoBudgetRowInput, type BudgetCategory, type BudgetItem, type BudgetItemInput, type Member,
} from '../features/budget/budgetApi';
import {
  applyPendingBudgetAction, BUDGET_UNDO_MS, createPendingBudgetAction, databaseHasActionResult,
  restorePendingBudgetAction, type PendingBudgetAction,
} from '../features/budget/pendingBudgetAction';
import { baht, budgetLimit, groupBy, settlement, summarize, type BudgetStatus } from '../features/budget/calc';
import { buildAutoRows, fuelParams } from '../features/budget/estimate';
import { BudgetIcon } from '../features/budget/BudgetIcon';
import { BudgetItemSheet } from '../features/budget/BudgetItemSheet';
import { BudgetSettingsSheet, type BudgetSettings } from '../features/budget/BudgetSettingsSheet';
import type { Trip, TripDay, TripItem } from '../features/trips/types';
import { copyText } from '../features/share/clipboard';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';

type Tab = 'category' | 'day' | 'list' | 'paid';
type PendingState = { action: PendingBudgetAction; phase: 'undoable' | 'saving' | 'uncertain' };
const STATUS_COLOR: Record<BudgetStatus, string> = { ok: '#16A34A', near: '#EAB308', over: '#DC2626', none: '#64748B' };
const STATUS_TEXT: Record<BudgetStatus, string> = { ok: 'อยู่ในงบ', near: 'ใกล้เต็มงบ', over: 'เกินงบ', none: 'ยังไม่ตั้งงบ' };

function Bar({ label, value, limit, status }: { label: string; value: number; limit: number | null; status: BudgetStatus }) {
  const pct = limit ? Math.min(100, Math.round((value / limit) * 100)) : 0;
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-sm">
        <span>{label}</span>
        <span className="font-semibold">{baht(value)}{limit ? <span className="text-xs font-normal text-muted"> ({Math.round((value / limit) * 100)}%)</span> : null}</span>
      </div>
      <div className="h-3 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className="h-full rounded-full transition-all" style={{ width: `${limit ? pct : 0}%`, background: STATUS_COLOR[status] }} />
      </div>
    </div>
  );
}

export function BudgetPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [days, setDays] = useState<TripDay[]>([]);
  const [tItems, setTItems] = useState<TripItem[]>([]);
  const [lines, setLines] = useState<BudgetItem[]>([]);
  const [cats, setCats] = useState<BudgetCategory[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [defaults, setDefaults] = useState({ kmPerL: 14, pricePerL: 35 });
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading');
  const [tab, setTab] = useState<Tab>('category');
  const [sheet, setSheet] = useState<{ item: BudgetItem | null; spend: boolean } | null>(null);
  const [settings, setSettings] = useState(false);
  const [confirmCalc, setConfirmCalc] = useState(false);
  const [busy, setBusy] = useState(false);
  const [quickLabel, setQuickLabel] = useState('ค่าอาหาร');
  const [quickAmt, setQuickAmt] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [pending, setPending] = useState<PendingState | null>(null);
  const [recalcUncertain, setRecalcUncertain] = useState<AutoBudgetRowInput[] | null>(null);
  const [undoSeconds, setUndoSeconds] = useState(Math.ceil(BUDGET_UNDO_MS / 1000));
  const pendingRef = useRef<PendingState | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTripIdRef = useRef(id);
  const previousTripIdRef = useRef(id);
  activeTripIdRef.current = id;

  const reload = useCallback(async () => {
    if (!id) return;
    try {
      const [t, b, c, m, d] = await Promise.all([loadTrip(id), fetchBudgetItems(id), fetchBudgetCategories(), fetchMembers(id), fetchFuelDefaults(user?.id)]);
      if (!t) { setState('missing'); return; }
      setTrip(t.trip); setDays(t.days); setTItems(t.items); setLines(b); setCats(c); setMembers(m); setDefaults(d);
      setState('ok');
    } catch { setState('error'); }
  }, [id, user?.id]);
  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => { pendingRef.current = pending; }, [pending]);
  useEffect(() => () => {
    activeTripIdRef.current = undefined;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
  }, []);
  useEffect(() => {
    if (previousTripIdRef.current === id) return;
    previousTripIdRef.current = id;
    // A route change during the Undo window cancels the not-yet-sent command.
    // A request already being verified may finish, but is never written into the new trip's UI.
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = null;
    pendingRef.current = null;
    setPending(null);
    setRecalcUncertain(null);
  }, [id]);
  useEffect(() => {
    if (pending?.phase !== 'undoable') return;
    const tick = () => setUndoSeconds(Math.max(0, Math.ceil((pending.action.deadline - Date.now()) / 1000)));
    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [pending]);
  useEffect(() => {
    if (!pending && !recalcUncertain) return;
    const warnBeforeClose = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeClose);
    return () => window.removeEventListener('beforeunload', warnBeforeClose);
  }, [pending, recalcUncertain]);

  const clearPendingState = useCallback((token: string) => {
    if (pendingRef.current?.action.token !== token) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = null;
    pendingRef.current = null;
    setPending(null);
  }, []);

  const commitPendingAction = useCallback(async (action: PendingBudgetAction) => {
    if (pendingRef.current?.action.token !== action.token) return;
    if (activeTripIdRef.current !== action.item.trip_id) {
      clearPendingState(action.token);
      return;
    }
    const saving: PendingState = { action, phase: 'saving' };
    pendingRef.current = saving;
    setPending(saving);
    try {
      if (action.kind === 'clear-actual') {
        const confirmed = await clearBudgetActual(action.item);
        if (activeTripIdRef.current === action.item.trip_id) {
          setLines((xs) => xs.map((line) => line.id === confirmed.id ? confirmed : line));
          toast('ล้างยอดจ่ายจริงแล้ว — ค่าประมาณยังอยู่', 'success');
        }
      } else {
        await deleteBudgetItem(action.item);
        if (activeTripIdRef.current === action.item.trip_id) {
          setLines((xs) => xs.filter((line) => line.id !== action.item.id));
          toast('ลบทั้งรายการแล้ว', 'success');
        }
      }
      clearPendingState(action.token);
    } catch (error) {
      if (activeTripIdRef.current !== action.item.trip_id) {
        clearPendingState(action.token);
        return;
      }
      try {
        const fresh = await fetchBudgetItems(action.item.trip_id);
        setLines(fresh);
        if (databaseHasActionResult(fresh, action)) {
          toast(action.kind === 'clear-actual' ? 'ตรวจสอบแล้ว: ยอดจ่ายจริงถูกล้าง และค่าประมาณยังอยู่' : 'ตรวจสอบแล้ว: รายการถูกลบ', 'success');
        } else {
          toast((error as Error).message || 'ข้อมูลถูกเปลี่ยนจากอุปกรณ์อื่น ระบบโหลดข้อมูลล่าสุดแล้ว', 'error');
        }
        clearPendingState(action.token);
      } catch {
        const uncertain: PendingState = { action, phase: 'uncertain' };
        pendingRef.current = uncertain;
        setPending(uncertain);
        toast('การเชื่อมต่อขาดช่วง ยังยืนยันผลไม่ได้ กรุณากด “ตรวจสอบอีกครั้ง”', 'error');
      }
    }
  }, [clearPendingState, toast]);

  const scheduleBudgetAction = useCallback(async (kind: PendingBudgetAction['kind'], item: BudgetItem) => {
    if (pendingRef.current) throw new Error('มีรายการที่กำลังรอเลิกทำหรือตรวจสอบ กรุณาจัดการรายการนั้นก่อน');
    const action = createPendingBudgetAction(kind, item, lines);
    const next: PendingState = { action, phase: 'undoable' };
    setLines((xs) => applyPendingBudgetAction(xs, action));
    pendingRef.current = next;
    setPending(next);
    setUndoSeconds(Math.ceil(BUDGET_UNDO_MS / 1000));
    undoTimerRef.current = setTimeout(() => void commitPendingAction(action), BUDGET_UNDO_MS);
  }, [commitPendingAction, lines]);

  const undoPendingAction = useCallback(() => {
    const current = pendingRef.current;
    if (!current || current.phase !== 'undoable') return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setLines((xs) => restorePendingBudgetAction(xs, current.action));
    toast(current.action.kind === 'clear-actual' ? 'เลิกทำแล้ว — ยอดจ่ายจริงยังอยู่' : 'เลิกทำแล้ว — รายการยังอยู่', 'success');
    clearPendingState(current.action.token);
  }, [clearPendingState, toast]);

  const verifyUncertainAction = useCallback(async () => {
    const current = pendingRef.current;
    if (!current || current.phase !== 'uncertain') return;
    const saving: PendingState = { action: current.action, phase: 'saving' };
    pendingRef.current = saving;
    setPending(saving);
    try {
      const fresh = await fetchBudgetItems(current.action.item.trip_id);
      setLines(fresh);
      if (databaseHasActionResult(fresh, current.action)) {
        toast(current.action.kind === 'clear-actual' ? 'ตรวจสอบแล้ว: ยอดจ่ายจริงถูกล้าง และค่าประมาณยังอยู่' : 'ตรวจสอบแล้ว: รายการถูกลบ', 'success');
      } else {
        toast('คำสั่งไม่สำเร็จ ระบบคืนข้อมูลล่าสุดจากฐานข้อมูลแล้ว', 'error');
      }
      clearPendingState(current.action.token);
    } catch {
      const uncertain: PendingState = { action: current.action, phase: 'uncertain' };
      pendingRef.current = uncertain;
      setPending(uncertain);
      toast('ยังเชื่อมต่อฐานข้อมูลไม่ได้ กรุณาลองตรวจสอบอีกครั้ง', 'error');
    }
  }, [clearPendingState, toast]);

  const views = useMemo(() => (trip ? computeTrip(trip, days, tItems) : []), [trip, days, tItems]);
  const catById = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
  const dayById = useMemo(() => new Map(days.map((d) => [d.id, d])), [days]);
  const memberName = useMemo(() => new Map(members.map((m) => [m.id, m.name])), [members]);

  if (state === 'loading') return <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-48" /><Skeleton className="h-64" /></div>;
  if (state === 'missing') return <EmptyState icon={<Wallet size={40} />} title="ไม่พบทริปนี้" action={<Link to="/trips" className="text-primary underline">กลับรายการทริป</Link>} />;
  if (state === 'error' || !trip || !user) return <EmptyState icon={<TriangleAlert size={40} />} title="โหลดงบประมาณไม่สำเร็จ" action={<Button onClick={() => void reload()}>ลองใหม่</Button>} />;

  const limit = budgetLimit(trip.budget_total != null ? Number(trip.budget_total) : null, trip.budget_per_person != null ? Number(trip.budget_per_person) : null, trip.travelers);
  const s = summarize(lines, { reservePct: trip.reserve_pct ?? 0, limit, travelers: trip.travelers });
  const usesFuel = trip.mode === 'car' || trip.mode === 'motorcycle';
  const fp = fuelParams(trip, defaults);
  const headStatus: BudgetStatus = s.actual > 0 ? s.spendStatus : s.planStatus;
  const autoCount = lines.filter((l) => l.is_auto).length;
  const actionsLocked = pending !== null || recalcUncertain !== null;

  // ---------- actions ----------
  const recalc = async () => {
    setBusy(true);
    let expected: AutoBudgetRowInput[] | null = null;
    try {
      const manual = lines.filter((l) => !l.is_auto);
      const fuelCat = cats.find((c) => c.slug === 'fuel')?.id;
      const rows = buildAutoRows({
        trip, items: tItems, defaults,
        kmByDay: views.filter((v) => v.result.totalKm > 0).map((v) => ({ dayId: v.day.id, km: v.result.totalKm, label: `วัน ${v.day.day_index}` })),
        manualItemIds: new Set(manual.map((l) => l.trip_item_id).filter(Boolean) as string[]),
        manualFuelDays: new Set(manual.filter((l) => l.category_id === fuelCat && l.day_id).map((l) => l.day_id as string)),
      });
      expected = await replaceAutoRows(trip.id, rows, cats);
      const fresh = await fetchBudgetItems(trip.id);
      if (!autoRowsMatchExpected(fresh, expected)) throw new BudgetAutoReplaceError('ตรวจสอบผลคำนวณใหม่ไม่สำเร็จ', expected);
      setLines(fresh);
      setRecalcUncertain(null);
      toast(`คำนวณแล้ว ${expected.length} รายการ`, 'success');
    } catch (e) {
      const intended = e instanceof BudgetAutoReplaceError ? e.expected : expected;
      if (!intended) {
        toast((e as Error).message, 'error');
      } else {
        try {
          // A response can be lost after PostgreSQL committed. Read first;
          // never retry the replacement blindly.
          const fresh = await fetchBudgetItems(trip.id);
          setLines(fresh);
          if (autoRowsMatchExpected(fresh, intended)) {
            toast(`ตรวจสอบแล้ว: คำนวณใหม่สำเร็จ ${intended.length} รายการ`, 'success');
          } else {
            toast('คำนวณใหม่ไม่สำเร็จหรือมีการคำนวณชุดใหม่กว่า ระบบโหลดข้อมูลล่าสุดแล้ว', 'error');
          }
        } catch {
          setRecalcUncertain(intended);
          toast('การเชื่อมต่อขาดช่วง ยังยืนยันผลคำนวณใหม่ไม่ได้ กรุณากด “ตรวจสอบอีกครั้ง”', 'error');
        }
      }
    }
    finally { setBusy(false); setConfirmCalc(false); }
  };

  const verifyRecalculation = async () => {
    if (!recalcUncertain) return;
    setBusy(true);
    try {
      const fresh = await fetchBudgetItems(trip.id);
      setLines(fresh);
      if (autoRowsMatchExpected(fresh, recalcUncertain)) {
        toast(`ตรวจสอบแล้ว: คำนวณใหม่สำเร็จ ${recalcUncertain.length} รายการ`, 'success');
      } else {
        toast('คำสั่งไม่สำเร็จหรือถูกแทนที่ ระบบโหลดรายการล่าสุดแล้ว', 'error');
      }
      setRecalcUncertain(null);
    } catch {
      toast('ยังเชื่อมต่อฐานข้อมูลไม่ได้ กรุณาลองตรวจสอบอีกครั้ง', 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveLine = async (v: BudgetItemInput, lineId: string | null) => {
    if (lineId) {
      const saved = await updateBudgetItem(lineId, v);
      setLines((xs) => xs.map((l) => (l.id === lineId ? saved : l)));
    } else {
      const created = await addBudgetItem(trip.id, user.id, v);
      setLines((xs) => [...xs, created]);
    }
    toast('บันทึกแล้ว', 'success');
  };

  const clearActualLine = async (item: BudgetItem) => scheduleBudgetAction('clear-actual', item);
  const removeLine = async (item: BudgetItem) => scheduleBudgetAction('delete-item', item);

  const saveSettings = async (v: BudgetSettings) => {
    await updateTrip(trip.id, v);
    setTrip({ ...trip, ...v });
    toast('บันทึกแล้ว — กด “คำนวณจากแผน” เพื่ออัปเดตค่าน้ำมัน/อาหาร', 'success');
  };

  // ---------- groups ----------
  const byCat = groupBy(lines, (l) => l.category_id)
    .sort((a, b) => (catById.get(a.key)?.sort_order ?? 99) - (catById.get(b.key)?.sort_order ?? 99));
  const byDay = groupBy(lines, (l) => l.day_id ?? '')
    .sort((a, b) => (dayById.get(a.key)?.day_index ?? 999) - (dayById.get(b.key)?.day_index ?? 999));
  const maxCat = Math.max(1, ...byCat.map((g) => Math.max(g.estimated, g.actual)));
  const settle = settlement(lines, members.map((m) => m.id));

  const lineRow = (l: BudgetItem) => {
    const c = catById.get(l.category_id);
    const over = l.actual != null && l.estimated > 0 && l.actual > l.estimated;
    const spentAtDate = l.spent_at ? new Date(l.spent_at) : null;
    const spentAtText = spentAtDate && !Number.isNaN(spentAtDate.getTime())
      ? new Intl.DateTimeFormat('th-TH', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(spentAtDate)
      : null;
    return (
      <li key={l.id}>
        <div className="flex w-full items-center gap-3 py-2 text-left">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white" style={{ background: c?.color ?? '#64748B' }}>
            <BudgetIcon name={c?.icon} size={16} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{l.label}</span>
            <span className="block text-xs text-muted">
              {l.day_id && dayById.get(l.day_id) ? `วัน ${dayById.get(l.day_id)!.day_index}` : 'ทั้งทริป'}
              {!l.is_shared && ' · ส่วนตัว'}
              {l.is_auto && ' · อัตโนมัติ'}
              {l.paid_by && members.length > 1 && ` · ${memberName.get(l.paid_by) ?? ''} จ่าย`}
              {l.actual != null && spentAtText && ` · ${spentAtText}`}
            </span>
          </span>
          <span className="shrink-0 text-right text-sm">
            <span className="block text-muted">{l.estimated ? baht(l.estimated) : '—'}</span>
            <span className={`block font-semibold ${over ? 'text-red-600' : ''}`}>{l.actual != null ? baht(l.actual) : ''}</span>
          </span>
           <button type="button" onClick={() => setSheet({ item: l, spend: false })} disabled={actionsLocked}
            aria-label={`แก้ไข ${l.label}`}
             className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-primary px-3 text-sm font-semibold text-primary hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50">
             {pending?.action.item.id === l.id ? <LoaderCircle size={16} className="animate-spin" /> : <Pencil size={16} />} <span>{pending?.action.item.id === l.id ? 'กำลังดำเนินการ' : 'แก้ไข'}</span>
          </button>
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-4">
      <header className="flex items-start gap-2">
        <Link to={`/trips/${trip.id}`} aria-label="กลับ" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl hover:bg-surface-2"><ArrowLeft /></Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold leading-tight">งบประมาณ</h1>
          <p className="truncate text-xs text-muted">{trip.name} · {trip.travelers} คน</p>
        </div>
        <button type="button" aria-label="ตั้งค่างบประมาณ" onClick={() => setSettings(true)} className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-surface-2"><Settings /></button>
      </header>

      {/* summary */}
      <section className="space-y-3 rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs text-muted">งบทั้งหมด</p>
            {limit ? <p className="text-2xl font-bold">{baht(limit)}</p>
              : <button type="button" onClick={() => setSettings(true)} className="text-lg font-semibold text-primary underline">ตั้งงบ</button>}
          </div>
          <span className="rounded-full px-3 py-1 text-sm font-medium text-white" style={{ background: STATUS_COLOR[headStatus] }}>
            {STATUS_TEXT[headStatus]}
          </span>
        </div>
        <Bar label={`ประมาณการ + สำรอง ${trip.reserve_pct ?? 0}%`} value={s.plannedWithReserve} limit={limit} status={s.planStatus} />
        <Bar label="ใช้จริงแล้ว" value={s.actual} limit={limit} status={s.spendStatus} />
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-surface-2 p-2"><p className="text-xs text-muted">คงเหลือ</p><p className={`font-bold ${s.remaining != null && s.remaining < 0 ? 'text-red-600' : ''}`}>{s.remaining != null ? baht(s.remaining) : '—'}</p></div>
          <div className="rounded-xl bg-surface-2 p-2"><p className="text-xs text-muted">หารต่อคน</p><p className="font-bold">{baht(s.perPersonShared)}</p></div>
          <div className="rounded-xl bg-surface-2 p-2"><p className="text-xs text-muted">ส่วนตัวรวม</p><p className="font-bold">{baht(s.personal)}</p></div>
        </div>
        <p className="flex items-start gap-1 text-xs text-muted">
          <Info size={14} className="mt-0.5 shrink-0" />
          ทุกค่าเป็นค่าประมาณ แก้ไขได้{usesFuel ? ` · น้ำมัน ${fp.kmPerL} กม./ลิตร × ฿${fp.pricePerL}/ลิตร × ${fp.vehicles} คัน (ระยะทางจากเส้นทางแนะนำเบื้องต้น)` : ''} · อาหาร ฿{Number(trip.meal_cost_pp ?? 0)}/คน/มื้อ
        </p>
      </section>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" icon={<Calculator size={18} />} disabled={busy || actionsLocked} onClick={() => (autoCount ? setConfirmCalc(true) : void recalc())}>
          {busy ? 'กำลังคำนวณ…' : 'คำนวณจากแผน'}
        </Button>
        <Button icon={<Receipt size={18} />} disabled={actionsLocked} onClick={() => setSheet({ item: null, spend: true })}>บันทึกจ่ายจริง</Button>
      </div>

      {/* 1-tap quick expense logger */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const amt = Number(quickAmt.replace(/[,\s฿]/g, ''));
          if (!Number.isFinite(amt) || amt <= 0 || amt >= 10_000_000) {
            toast('กรอกจำนวนเงินให้ถูกต้อง', 'error');
            return;
          }
          const matchedCat = cats.find((c) => c.name_th.includes(quickLabel.replace(/^ค่า/, ''))) ?? cats[0];
          if (!matchedCat) { toast('ยังไม่พบหมวดงบประมาณ', 'error'); return; }
          setQuickBusy(true);
          try {
            const today = new Date().toISOString().slice(0, 10);
            const created = await addBudgetItem(trip.id, user.id, {
              category_id: matchedCat.id,
              day_id: days.find((d) => d.date === today)?.id ?? null,
              label: quickLabel,
              estimated: 0,
              actual: amt,
              is_shared: true,
              paid_by: user.id,
              notes: null,
            });
            setLines((xs) => [...xs, created]);
            setQuickAmt('');
            toast(`บันทึก "${quickLabel}" ${baht(amt)} แล้ว`, 'success');
          } catch (err) {
            toast((err as Error).message || 'บันทึกไม่สำเร็จ', 'error');
          } finally {
            setQuickBusy(false);
          }
        }}
        className="space-y-2 rounded-2xl border border-line bg-surface p-3"
      >
        <p className="text-xs font-semibold text-muted">⚡ จดจ่ายด่วน (1 แตะ ระหว่างเที่ยว)</p>
        <div className="flex flex-wrap gap-1.5">
          {['ค่าอาหาร', 'ค่าน้ำมัน', 'ค่าคาเฟ่', 'ค่าเข้าชม', 'ค่าที่พัก', 'ของฝาก'].map((lbl) => (
            <button
              key={lbl}
              type="button"
              onClick={() => setQuickLabel(lbl)}
              className={`rounded-full border px-2.5 py-1 text-xs ${quickLabel === lbl ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface-2'}`}
            >
              {lbl}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            inputMode="decimal"
            value={quickAmt}
            onChange={(e) => setQuickAmt(e.target.value)}
            placeholder={`จำนวนเงิน ${quickLabel} (บาท)`}
            disabled={actionsLocked || quickBusy}
            className="input flex-1"
          />
          <Button type="submit" disabled={actionsLocked || quickBusy || !quickAmt.trim()}>
            {quickBusy ? '…' : 'บันทึก'}
          </Button>
        </div>
      </form>

      {lines.length === 0 ? (
        <EmptyState icon={<Wallet size={40} />} title="ยังไม่มีรายการงบ" text="กด “คำนวณจากแผน” เพื่อประมาณค่าน้ำมัน ค่าเข้า อาหาร และที่พักจาก Timeline" />
      ) : (
        <>
          <div className="grid grid-cols-4 overflow-hidden rounded-xl border border-line bg-surface text-sm" role="tablist">
            {([['category', 'หมวด'], ['day', 'รายวัน'], ['list', 'รายการ'], ['paid', 'ใครจ่าย']] as [Tab, string][]).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                className={`min-h-11 ${tab === k ? 'bg-primary text-on-primary' : ''}`}>{l}</button>
            ))}
          </div>

          {tab === 'category' && (
            <section className="space-y-3 rounded-2xl border border-line bg-surface p-4">
              <p className="flex justify-end gap-4 text-xs text-muted"><span>▮ ประมาณ</span><span className="font-semibold">▮ จริง</span></p>
              {byCat.map((g) => {
                const c = catById.get(g.key);
                return (
                  <div key={g.key}>
                    <div className="mb-1 flex items-center gap-2 text-sm">
                      <span style={{ color: c?.color }}><BudgetIcon name={c?.icon} size={16} /></span>
                      <span className="flex-1">{c?.name_th ?? 'อื่นๆ'}</span>
                      <span className="text-muted">{baht(g.estimated)}</span>
                      <span className={`w-20 text-right font-semibold ${g.actual > g.estimated && g.estimated > 0 ? 'text-red-600' : ''}`}>{g.actual ? baht(g.actual) : '—'}</span>
                    </div>
                    <div className="relative h-2.5 overflow-hidden rounded-full bg-surface-2">
                      <div className="absolute inset-y-0 left-0 rounded-full opacity-35" style={{ width: `${(g.estimated / maxCat) * 100}%`, background: c?.color }} />
                      <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(g.actual / maxCat) * 100}%`, background: c?.color }} />
                    </div>
                  </div>
                );
              })}
              <div className="flex justify-between border-t border-line pt-2 text-sm font-semibold">
                <span>รวม</span><span>{baht(s.estimated)} · จริง {baht(s.actual)}</span>
              </div>
              {s.reserve > 0 && <p className="text-right text-xs text-muted">+ สำรอง {trip.reserve_pct}% = {baht(s.reserve)}</p>}
            </section>
          )}

          {tab === 'day' && (
            <section className="space-y-2">
              {byDay.map((g) => {
                const d = dayById.get(g.key);
                return (
                  <div key={g.key || 'all'} className="rounded-2xl border border-line bg-surface p-3">
                    <div className="flex items-baseline justify-between">
                      <p className="font-semibold">{d ? `วัน ${d.day_index}${d.date ? ` · ${fmtDateTh(d.date)}` : ''}` : 'ทั้งทริป'}</p>
                      <p className="text-sm"><span className="text-muted">{baht(g.estimated)}</span> · <b>{baht(g.actual)}</b></p>
                    </div>
                    <ul className="divide-y divide-line">{lines.filter((l) => (l.day_id ?? '') === g.key).map(lineRow)}</ul>
                  </div>
                );
              })}
            </section>
          )}

          {tab === 'list' && (
            <section className="rounded-2xl border border-line bg-surface px-3">
              <p className="flex justify-end gap-6 pt-2 text-xs text-muted"><span>ประมาณ</span><span>จริง</span></p>
              <ul className="divide-y divide-line">{lines.map(lineRow)}</ul>
            </section>
          )}

          {tab === 'paid' && (
            <section className="space-y-3 rounded-2xl border border-line bg-surface p-4 text-sm">
              {members.length < 2 ? (
                <p className="text-muted">ชวนสมาชิกเข้าทริป (ตั้งค่าทริป → ชวนคนร่วมวางแผน) เพื่อแบ่งว่าใครจ่ายเท่าไร</p>
              ) : (
                <>
                  <p className="text-xs text-muted">คิดจากค่าใช้จ่ายจริงแบบ “หารร่วมกัน” ที่ระบุคนจ่าย แบ่งเท่ากันระหว่างสมาชิก {members.length} คนในแอป</p>
                  {settle.map((r) => (
                    <div key={r.id} className="flex items-center justify-between rounded-xl bg-surface-2 p-3">
                      <span className="font-medium">{memberName.get(r.id)}</span>
                      <span className="text-right">
                        จ่ายไป {baht(r.paid)}<br />
                        <span className={r.balance >= 0 ? 'text-green-600' : 'text-red-600'}>
                          {r.balance === 0 ? 'พอดี' : r.balance > 0 ? `ได้คืน ${baht(r.balance)}` : `ต้องจ่ายเพิ่ม ${baht(-r.balance)}`}
                        </span>
                      </span>
                    </div>
                  ))}
                  {(() => {
                    const debtors = settle.filter((r) => r.balance < -0.5).map((r) => ({ id: r.id, amt: -r.balance }));
                    const creditors = settle.filter((r) => r.balance > 0.5).map((r) => ({ id: r.id, amt: r.balance }));
                    const transfers: { from: string; to: string; amt: number }[] = [];
                    let i = 0, j = 0;
                    while (i < debtors.length && j < creditors.length) {
                      const amt = Math.min(debtors[i].amt, creditors[j].amt);
                      if (amt > 0.5) transfers.push({ from: memberName.get(debtors[i].id) ?? 'เพื่อน', to: memberName.get(creditors[j].id) ?? 'เพื่อน', amt: Math.round(amt) });
                      debtors[i].amt -= amt;
                      creditors[j].amt -= amt;
                      if (debtors[i].amt <= 0.5) i++;
                      if (creditors[j].amt <= 0.5) j++;
                    }
                    const summaryText = [
                      `💰 สรุปหารค่าใช้จ่ายทริป "${trip.name}"`,
                      `ยอดจ่ายจริงรวม: ${baht(s.actual)} (${members.length} คน)`,
                      '',
                      ...settle.map((r) => `• ${memberName.get(r.id)}: จ่ายไป ${baht(r.paid)} (${r.balance === 0 ? 'พอดี' : r.balance > 0 ? `ได้คืน ${baht(r.balance)}` : `ต้องโอนเพิ่ม ${baht(-r.balance)}`})`),
                      ...(transfers.length ? ['', '📲 สรุปยอดโอนคืน:', ...transfers.map((tr) => `• ${tr.from} → โอนให้ ${tr.to} ${baht(tr.amt)}`)] : []),
                    ].join('\n');
                    return (
                      <div className="space-y-2 border-t border-line pt-3">
                        {transfers.length > 0 && (
                          <div className="space-y-1 rounded-xl bg-primary/10 p-3">
                            <p className="text-xs font-semibold text-primary">สรุปยอดโอนคืนแบบง่าย</p>
                            {transfers.map((tr, idx) => (
                              <p key={idx} className="text-sm">{tr.from} → โอนให้ <b>{tr.to}</b> <span className="font-semibold text-primary">{baht(tr.amt)}</span></p>
                            ))}
                          </div>
                        )}
                        <Button
                          variant="secondary"
                          className="w-full"
                          icon={<Copy size={16} />}
                          onClick={async () => {
                            const ok = await copyText(summaryText);
                            toast(ok ? 'คัดลอกสรุปยอดโอนแล้ว วางลง LINE ได้เลย!' : 'คัดลอกไม่สำเร็จ', ok ? 'success' : 'error');
                          }}
                        >
                          คัดลอกสรุปยอดโอน (ส่งกลุ่ม LINE)
                        </Button>
                      </div>
                    );
                  })()}
                </>
              )}
            </section>
          )}
        </>
      )}

      <Button variant="ghost" className="w-full border border-line" icon={<Plus size={18} />} disabled={actionsLocked} onClick={() => setSheet({ item: null, spend: false })}>
        เพิ่มรายการประมาณการ
      </Button>

      {pending && (
        <section role="status" aria-live="polite" className="sticky bottom-3 z-40 rounded-2xl border border-primary bg-surface p-3 shadow-lg">
          <div className="flex items-center gap-3">
            {pending.phase === 'saving' ? <LoaderCircle className="shrink-0 animate-spin text-primary" /> : <Undo2 className="shrink-0 text-primary" />}
            <div className="min-w-0 flex-1 text-sm">
              <p className="truncate font-semibold">{pending.action.item.label}</p>
              {pending.phase === 'undoable' && (
                <p className="text-muted">{pending.action.kind === 'clear-actual' ? 'ซ่อนยอดจ่ายจริงชั่วคราว' : 'ซ่อนทั้งรายการชั่วคราว'} · จะส่งไปฐานข้อมูลใน {undoSeconds} วินาที</p>
              )}
              {pending.phase === 'saving' && <p className="text-muted">กำลังบันทึกและตรวจสอบผลจากฐานข้อมูล… อย่าปิดหน้านี้</p>}
              {pending.phase === 'uncertain' && <p className="text-red-600">การเชื่อมต่อขาดช่วง จึงยังไม่ยืนยันว่าฐานข้อมูลเปลี่ยนหรือไม่</p>}
            </div>
            {pending.phase === 'undoable' && <Button variant="secondary" onClick={undoPendingAction}>เลิกทำ</Button>}
            {pending.phase === 'uncertain' && <Button variant="secondary" onClick={() => void verifyUncertainAction()}>ตรวจสอบอีกครั้ง</Button>}
          </div>
          {pending.phase === 'undoable' && <p className="mt-1 text-xs text-muted">ถ้าออกจากหน้านี้ก่อนหมดเวลา คำสั่งจะถูกยกเลิกและไม่ส่งไปฐานข้อมูล</p>}
        </section>
      )}

      {recalcUncertain && (
        <section role="status" aria-live="polite" className="sticky bottom-3 z-40 rounded-2xl border border-primary bg-surface p-3 shadow-lg">
          <div className="flex items-center gap-3">
            <TriangleAlert className="shrink-0 text-amber-600" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-semibold">ยังยืนยันผลคำนวณจากแผนไม่ได้</p>
              <p className="text-muted">รายการเดิมจะไม่หายเป็นบางส่วน เพราะฐานข้อมูลแทนที่ทั้งชุดแบบ atomic</p>
            </div>
            <Button variant="secondary" disabled={busy} onClick={() => void verifyRecalculation()}>
              {busy ? 'กำลังตรวจ…' : 'ตรวจสอบอีกครั้ง'}
            </Button>
          </div>
        </section>
      )}

      <BudgetItemSheet open={sheet !== null} item={sheet?.item ?? null} spendMode={sheet?.spend ?? false}
        categories={cats} days={days} members={members} currentUserId={user.id}
        defaultDayId={days.find((d) => d.date === new Date().toISOString().slice(0, 10))?.id ?? null}
        onClose={() => setSheet(null)} onSave={saveLine} onClearActual={clearActualLine} onDelete={removeLine} />
      <BudgetSettingsSheet open={settings} trip={trip} defaults={defaults} onClose={() => setSettings(false)} onSave={saveSettings} />
      <ConfirmDialog open={confirmCalc} busy={busy} title="คำนวณจากแผนใหม่?" confirmText="คำนวณ"
        message={`รายการอัตโนมัติ ${autoCount} รายการจะถูกคำนวณใหม่จาก Timeline ปัจจุบัน\nรายการที่เพิ่มหรือแก้ไขเองจะไม่ถูกเปลี่ยน`}
        onCancel={() => setConfirmCalc(false)} onConfirm={() => void recalc()} />
    </div>
  );
}
