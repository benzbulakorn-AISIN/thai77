import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, CheckSquare, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { Button } from '../../components/ui/Button';

type CheckItem = { id: string; text: string; group: string; done: boolean };

const DEFAULT_ITEMS: Omit<CheckItem, 'done'>[] = [
  { id: 'doc-1', group: 'เอกสารและการเงิน', text: 'บัตรประชาชน / ใบขับขี่' },
  { id: 'doc-2', group: 'เอกสารและการเงิน', text: 'ใบยืนยันที่พัก / ตั๋วเดินทาง' },
  { id: 'doc-3', group: 'เอกสารและการเงิน', text: 'เงินสดสำรอง + แอปธนาคารพร้อมโอน' },
  { id: 'gear-1', group: 'อุปกรณ์และยา', text: 'สายชาร์จ + พาวเวอร์แบงก์' },
  { id: 'gear-2', group: 'อุปกรณ์และยา', text: 'ยาประจำตัว / ยาแก้เมารถ / พลาสเตอร์' },
  { id: 'gear-3', group: 'อุปกรณ์และยา', text: 'ครีมกันแดด / แว่นกันแดด / ร่มพับ' },
  { id: 'cloth-1', group: 'เสื้อผ้าและของใช้', text: 'ชุดลำลอง / ชุดนอน / ชุดสุภาพเข้าวัด' },
  { id: 'cloth-2', group: 'เสื้อผ้าและของใช้', text: 'แปรงสีฟัน / ของใช้ส่วนตัว' },
  { id: 'prep-1', group: 'เตรียมก่อนออกเดินทาง', text: 'ตรวจลมยาง / น้ำมัน / เช็กสภาพรถ' },
  { id: 'prep-2', group: 'เตรียมก่อนออกเดินทาง', text: 'โหลดแผนที่ออฟไลน์และเช็กพยากรณ์อากาศ' },
];

const PRESETS: Record<string, { label: string; group: string; items: string[] }> = {
  beach: {
    label: '+ ของไปทะเล',
    group: 'เฉพาะทริปทะเล',
    items: ['ชุดว่ายน้ำ / ผ้าเช็ดตัวแห้งไว', 'รองเท้าแตะลุยน้ำ', 'ซองกันน้ำใส่มือถือ'],
  },
  mountain: {
    label: '+ ของขึ้นดอย',
    group: 'เฉพาะขึ้นดอย/ภูเขา',
    items: ['เสื้อกันหนาว / เสื้อกันลม', 'รองเท้าผ้าใบดอกยางดี', 'สเปรย์กันยุง / ไฟฉายเล็ก'],
  },
};

const keyFor = (tripId: string) => `thai77.checklist.${tripId}`;

function loadItems(tripId: string): CheckItem[] {
  try {
    const raw = localStorage.getItem(keyFor(tripId));
    if (raw) {
      const parsed = JSON.parse(raw) as CheckItem[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch { /* ignore */ }
  return DEFAULT_ITEMS.map((x) => ({ ...x, done: false }));
}

export function TripChecklistSheet({ open, onClose, tripId, tripName }: { open: boolean; onClose: () => void; tripId: string; tripName: string }) {
  const [items, setItems] = useState<CheckItem[]>(() => loadItems(tripId));
  const [draft, setDraft] = useState('');

  useEffect(() => { setItems(loadItems(tripId)); }, [tripId]);
  useEffect(() => {
    try { localStorage.setItem(keyFor(tripId), JSON.stringify(items)); } catch { /* ignore */ }
  }, [tripId, items]);

  const doneCount = items.filter((i) => i.done).length;
  const pct = items.length ? Math.round((doneCount / items.length) * 100) : 0;

  const grouped = useMemo(() => {
    const m = new Map<string, CheckItem[]>();
    for (const item of items) {
      const list = m.get(item.group) ?? [];
      list.push(item);
      m.set(item.group, list);
    }
    return [...m.entries()];
  }, [items]);

  const toggle = (id: string) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, done: !x.done } : x)));
  const remove = (id: string) => setItems((xs) => xs.filter((x) => x.id !== id));

  const addItem = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setItems((xs) => [{ id: `c-${Date.now()}`, group: 'เพิ่มเติม', text, done: false }, ...xs]);
    setDraft('');
  };

  const addPreset = (presetKey: keyof typeof PRESETS) => {
    const p = PRESETS[presetKey];
    setItems((xs) => {
      const existing = new Set(xs.map((i) => i.text));
      const fresh = p.items
        .filter((t) => !existing.has(t))
        .map((text, idx) => ({ id: `${presetKey}-${Date.now()}-${idx}`, group: p.group, text, done: false }));
      return fresh.length ? [...xs, ...fresh] : xs;
    });
  };

  const reset = () => setItems(DEFAULT_ITEMS.map((x) => ({ ...x, done: false })));

  return (
    <BottomSheet open={open} onClose={onClose} title={`เช็กลิสต์จัดกระเป๋า · ${tripName}`}>
      <div className="space-y-4">
        <div className="rounded-2xl border border-line bg-surface-2 p-3">
          <div className="mb-1.5 flex items-center justify-between text-sm">
            <span className="flex items-center gap-1.5 font-semibold"><CheckSquare size={16} className="text-primary" /> เตรียมพร้อมแล้ว {doneCount}/{items.length}</span>
            <span className="font-bold text-primary">{pct}%</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-surface">
            <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${pct}%` }} />
          </div>
        </div>

        <form onSubmit={addItem} className="flex gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="เพิ่มของที่ต้องเตรียม..."
            maxLength={100}
            className="input flex-1"
          />
          <Button type="submit" icon={<Plus size={18} />}>เพิ่ม</Button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((k) => (
            <button key={k} type="button" onClick={() => addPreset(k)}
              className="rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20">
              {PRESETS[k].label}
            </button>
          ))}
          <button type="button" onClick={reset} className="ml-auto inline-flex items-center gap-1 text-xs text-muted hover:text-fg">
            <RotateCcw size={13} /> รีเซ็ตเริ่มต้น
          </button>
        </div>

        <div className="space-y-3">
          {grouped.map(([group, list]) => (
            <section key={group} className="space-y-1.5">
              <h3 className="text-xs font-semibold text-muted">{group}</h3>
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                {list.map((item) => (
                  <li key={item.id} className="flex items-center gap-2 px-3 py-2">
                    <button type="button" onClick={() => toggle(item.id)} aria-pressed={item.done}
                      className="flex min-h-10 flex-1 items-center gap-3 text-left text-sm">
                      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${item.done ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface-2'}`}>
                        {item.done && <Check size={13} />}
                      </span>
                      <span className={item.done ? 'text-muted line-through' : ''}>{item.text}</span>
                    </button>
                    <button type="button" aria-label={`ลบ ${item.text}`} onClick={() => remove(item.id)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-red-600">
                      <Trash2 size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </BottomSheet>
  );
}
