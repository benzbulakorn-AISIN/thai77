import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Share2, Sparkles } from 'lucide-react';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { Button } from '../../components/ui/Button';
import { useToast } from '../../components/ui/Toast';
import { copyText } from './clipboard';

export type SocialCardData = {
  kind: 'memory' | 'trip' | 'passport';
  title: string;
  subtitle?: string;
  provinceName?: string;
  dateText?: string;
  rating?: number | null;
  note?: string | null;
  photoUrl?: string | null;
  highlights?: string[];
  progressText?: string;
  visitedCount?: number;
};

type Format = 'story' | 'square';
type StyleId = 'magazine' | 'polaroid' | 'sunset' | 'passport' | 'foodie';
type Tone = 'chill' | 'review' | 'short';

const STYLES: { id: StyleId; label: string }[] = [
  { id: 'magazine', label: 'นิตยสาร' },
  { id: 'polaroid', label: 'โพลารอยด์' },
  { id: 'sunset', label: 'ซันเซ็ต' },
  { id: 'passport', label: 'พาสปอร์ต 77' },
  { id: 'foodie', label: 'มิชลิน/กิน' },
];

const TONES: { id: Tone; label: string }[] = [
  { id: 'chill', label: 'ชิลล์/อบอุ่น' },
  { id: 'review', label: 'สายรีวิว' },
  { id: 'short', label: 'สั้นกระชับ' },
];

function buildCaption(d: SocialCardData, tone: Tone): string {
  const prov = d.provinceName ? d.provinceName.replace(/^จังหวัด/, '') : '';
  const provTag = prov ? `#${prov.replace(/\s+/g, '')} #เที่ยว${prov.replace(/\s+/g, '')}` : '';
  const baseTags = `#เที่ยวไทย77จังหวัด #เที่ยวไทย ${provTag} #Thai77`.replace(/\s+/g, ' ').trim();
  const stars = d.rating ? '⭐'.repeat(Math.min(5, Math.max(1, Math.round(d.rating)))) : '';

  if (d.kind === 'passport') {
    if (tone === 'short') return `เก็บแต้มเที่ยวไทยแล้ว ${d.progressText ?? d.title} 🇹🇭✈️\n${baseTags}`;
    if (tone === 'review') return `อัปเดตภารกิจเที่ยวให้ครบ 77 จังหวัด! ตอนนี้เก็บไปแล้ว ${d.progressText ?? d.title}\nจังหวัดต่อไปไปไหนดี แนะนำหน่อยครับ 👇\n${baseTags}`;
    return `ค่อย ๆ เก็บความทรงจำทีละจังหวัด 🗺️✨\nตอนนี้เดินทางมาถึง ${d.progressText ?? d.title} แล้ว เมืองไทยยังมีที่สวย ๆ ให้หลงรักอีกเยอะเลย\n${baseTags}`;
  }

  if (d.kind === 'trip') {
    const spots = d.highlights?.slice(0, 4).map((h) => `📍 ${h}`).join('\n') ?? '';
    if (tone === 'short') return `แจกแพลน ${d.title}${d.dateText ? ` (${d.dateText})` : ''} 🚗💨\n${spots}\n${baseTags}`;
    if (tone === 'review') return `สรุปแพลนเที่ยว "${d.title}"${d.subtitle ? ` · ${d.subtitle}` : ''}\n${spots}\nวางแผนเส้นทางและงบครบในที่เดียว เตรียมออกเดินทาง!\n${baseTags}`;
    return `ได้เวลาออกเดินทางแล้ว 🌿✨ ทริป "${d.title}"${d.dateText ? ` · ${d.dateText}` : ''}\n${spots}\n${baseTags}`;
  }

  // memory
  const noteLine = d.note?.trim() ? `\n"${d.note.trim().slice(0, 120)}"` : '';
  if (tone === 'short') return `${d.title}${prov ? ` · ${prov}` : ''} ${stars} ✨\n${baseTags}`;
  if (tone === 'review') return `รีวิว ${d.title}${prov ? ` จ.${prov}` : ''} ${stars}${d.dateText ? `\nไปเมื่อ ${d.dateText}` : ''}${noteLine}\nใครมีแพลนมา${prov || 'แถวนี้'} ปักหมุดไว้เลย!\n${baseTags}`;
  return `บันทึกความทรงจำดี ๆ ที่ ${d.title}${prov ? ` · ${prov}` : ''} 📷💛${noteLine}\n${baseTags}`;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= maxWidth) {
      cur = next;
    } else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const ir = img.width / img.height;
  const br = w / h;
  let sx = 0, sy = 0, sw = img.width, sh = img.height;
  if (ir > br) {
    sw = img.height * br;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / br;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function SocialShareSheet({ open, onClose, data }: { open: boolean; onClose: () => void; data: SocialCardData }) {
  const toast = useToast();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [format, setFormat] = useState<Format>('story');
  const [style, setStyle] = useState<StyleId>('magazine');
  const [tone, setTone] = useState<Tone>('chill');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const caption = useMemo(() => buildCaption(data, tone), [data, tone]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const render = async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const W = 1080;
      const H = format === 'story' ? 1920 : 1080;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const base = import.meta.env.BASE_URL || '/';
      const fallbackBg = `${base.endsWith('/') ? base : `${base}/`}img/login.jpg`;
      const img = (data.photoUrl ? await loadImage(data.photoUrl) : null) ?? (await loadImage(fallbackBg));
      if (!alive) return;

      const font = '"Noto Sans Thai", "Leelawadee UI", sans-serif';

      if (style === 'polaroid') {
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(0, 0, W, H);
        // soft subtle background tint
        const bgGrad = ctx.createLinearGradient(0, 0, W, H);
        bgGrad.addColorStop(0, '#E0F2FE');
        bgGrad.addColorStop(1, '#FEF3C7');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        // white polaroid frame
        const pad = 72;
        const cardX = pad;
        const cardY = format === 'story' ? 180 : 64;
        const cardW = W - pad * 2;
        const cardH = format === 'story' ? 1480 : 952;
        ctx.save();
        ctx.shadowColor = 'rgba(15, 23, 42, 0.18)';
        ctx.shadowBlur = 40;
        ctx.shadowOffsetY = 18;
        ctx.fillStyle = '#FFFFFF';
        roundRect(ctx, cardX, cardY, cardW, cardH, 36);
        ctx.fill();
        ctx.restore();

        // photo area
        const imgX = cardX + 42;
        const imgY = cardY + 42;
        const imgW = cardW - 84;
        const imgH = format === 'story' ? 980 : 560;
        ctx.save();
        roundRect(ctx, imgX, imgY, imgW, imgH, 22);
        ctx.clip();
        if (img) drawCover(ctx, img, imgX, imgY, imgW, imgH);
        else { ctx.fillStyle = '#0369A1'; ctx.fillRect(imgX, imgY, imgW, imgH); }
        ctx.restore();

        // text inside polaroid bottom
        let ty = imgY + imgH + 74;
        ctx.fillStyle = '#0F172A';
        ctx.font = `700 52px ${font}`;
        const titleLines = wrapLines(ctx, data.title, imgW, 2);
        for (const l of titleLines) { ctx.fillText(l, imgX, ty); ty += 64; }

        if (data.subtitle || data.provinceName) {
          ctx.fillStyle = '#0369A1';
          ctx.font = `600 32px ${font}`;
          ctx.fillText([data.provinceName, data.subtitle].filter(Boolean).join(' · '), imgX, ty + 8);
          ty += 52;
        }
        if (data.rating) {
          ctx.fillStyle = '#D97706';
          ctx.font = `700 34px ${font}`;
          ctx.fillText('★'.repeat(Math.round(data.rating)) + '☆'.repeat(5 - Math.round(data.rating)), imgX, ty + 8);
          ty += 48;
        }
        if (data.progressText) {
          ctx.fillStyle = '#334155';
          ctx.font = `600 30px ${font}`;
          ctx.fillText(`🗺️ ${data.progressText}`, imgX, ty + 10);
        }
        ctx.fillStyle = '#64748B';
        ctx.font = `500 26px ${font}`;
        ctx.fillText('เที่ยวไทย 77 จังหวัด · thai77', imgX, cardY + cardH - 40);
      } else if (style === 'passport') {
        // Thailand 77 Passport Stamp Card with 77-dot visual matrix!
        const bg = ctx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, '#0B172A');
        bg.addColorStop(0.55, '#0F2942');
        bg.addColorStop(1, '#1E1B4B');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        // decorative gold border
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
        ctx.lineWidth = 4;
        roundRect(ctx, 44, 44, W - 88, H - 88, 36);
        ctx.stroke();

        // top header
        ctx.fillStyle = '#FBBF24';
        ctx.font = `700 30px ${font}`;
        ctx.fillText('THAILAND 77 TRAVEL PASSPORT', 88, 128);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `700 58px ${font}`;
        const tLines = wrapLines(ctx, data.title, W - 176, 2);
        let py = 210;
        for (const l of tLines) { ctx.fillText(l, 88, py); py += 72; }
        if (data.subtitle) {
          ctx.fillStyle = '#BAE6FD';
          ctx.font = `500 32px ${font}`;
          ctx.fillText(data.subtitle, 88, py + 8);
          py += 58;
        }

        // 77-province stamp dot matrix (11 cols x 7 rows = 77 provinces!)
        const cols = 11;
        const visited = Math.min(77, Math.max(0, data.visitedCount ?? 0));
        const gridY = format === 'story' ? 460 : 380;
        const gapX = (W - 220) / (cols - 1);
        const gapY = format === 'story' ? 88 : 56;
        for (let idx = 0; idx < 77; idx++) {
          const r = Math.floor(idx / cols);
          const c = idx % cols;
          const cx = 110 + c * gapX;
          const cy = gridY + r * gapY;
          ctx.beginPath();
          ctx.arc(cx, cy, format === 'story' ? 22 : 16, 0, Math.PI * 2);
          ctx.fillStyle = idx < visited ? '#FBBF24' : 'rgba(255,255,255,0.16)';
          ctx.fill();
          if (idx < visited) {
            ctx.strokeStyle = '#FEF08A';
            ctx.lineWidth = 3;
            ctx.stroke();
          }
        }

        // bottom summary strip
        const footerY = H - (format === 'story' ? 220 : 140);
        ctx.fillStyle = 'rgba(255,255,255,0.1)';
        roundRect(ctx, 84, footerY - 64, W - 168, 128, 24);
        ctx.fill();
        ctx.fillStyle = '#FDE68A';
        ctx.font = `700 34px ${font}`;
        ctx.fillText(data.progressText || `${visited}/77 จังหวัด`, 118, footerY - 8);
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.font = `500 24px ${font}`;
        ctx.fillText('สร้างการ์ดด้วยแอป เที่ยวไทย 77 จังหวัด · thai77', 118, footerY + 36);
      } else if (style === 'foodie') {
        // Michelin / Foodie Crimson-Gold Editorial Check-in Card
        if (img) drawCover(ctx, img, 0, 0, W, H);
        const fScrim = ctx.createLinearGradient(0, 0, 0, H);
        fScrim.addColorStop(0, 'rgba(127, 29, 29, 0.55)');
        fScrim.addColorStop(0.5, 'rgba(15, 23, 42, 0.25)');
        fScrim.addColorStop(1, 'rgba(69, 10, 10, 0.95)');
        ctx.fillStyle = fScrim;
        ctx.fillRect(0, 0, W, H);

        // crimson top ribbon
        ctx.fillStyle = '#B91C1C';
        roundRect(ctx, 72, 84, 420, 64, 32);
        ctx.fill();
        ctx.fillStyle = '#FEF3C7';
        ctx.font = `700 28px ${font}`;
        ctx.fillText('🍽️ THAI FOODIE CHECK-IN', 102, 126);

        let fy = H - (format === 'story' ? 370 : 270);
        if (data.provinceName) {
          ctx.fillStyle = '#FDE68A';
          ctx.font = `600 32px ${font}`;
          ctx.fillText(`📍 ${data.provinceName}`, 72, fy);
          fy += 54;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `700 ${format === 'story' ? 62 : 52}px ${font}`;
        for (const l of wrapLines(ctx, data.title, W - 144, 2)) { ctx.fillText(l, 72, fy); fy += 72; }
        if (data.subtitle) {
          ctx.fillStyle = '#FCA5A5';
          ctx.font = `600 32px ${font}`;
          ctx.fillText(data.subtitle, 72, fy + 6);
          fy += 52;
        }
        if (data.rating) {
          ctx.fillStyle = '#FBBF24';
          ctx.font = `700 38px ${font}`;
          ctx.fillText(`★ ${data.rating.toFixed(1)} / 5.0`, 72, fy + 10);
        }
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.font = `500 26px ${font}`;
        ctx.fillText('เที่ยวไทย 77 จังหวัด · thai77', 72, H - 56);
      } else {
        // magazine or sunset full-bleed
        if (img) {
          drawCover(ctx, img, 0, 0, W, H);
        } else {
          const g = ctx.createLinearGradient(0, 0, W, H);
          g.addColorStop(0, style === 'sunset' ? '#9A3412' : '#0F172A');
          g.addColorStop(1, style === 'sunset' ? '#F59E0B' : '#0369A1');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, W, H);
        }

        // rich gradient scrim
        const scrim = ctx.createLinearGradient(0, 0, 0, H);
        if (style === 'sunset') {
          scrim.addColorStop(0, 'rgba(124, 45, 18, 0.35)');
          scrim.addColorStop(0.45, 'rgba(15, 23, 42, 0.15)');
          scrim.addColorStop(1, 'rgba(67, 20, 7, 0.92)');
        } else {
          scrim.addColorStop(0, 'rgba(15, 23, 42, 0.45)');
          scrim.addColorStop(0.45, 'rgba(15, 23, 42, 0.12)');
          scrim.addColorStop(1, 'rgba(2, 6, 23, 0.92)');
        }
        ctx.fillStyle = scrim;
        ctx.fillRect(0, 0, W, H);

        // top pill badge
        const badgeText = data.progressText || data.provinceName || 'THAILAND 77';
        ctx.font = `600 30px ${font}`;
        const bw = Math.min(W - 140, ctx.measureText(badgeText).width + 64);
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        roundRect(ctx, 72, 84, bw, 64, 32);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(badgeText, 104, 127);

        // bottom editorial block
        let by = H - (format === 'story' ? 380 : 280);
        if (data.dateText) {
          ctx.fillStyle = style === 'sunset' ? '#FDE68A' : '#7DD3FC';
          ctx.font = `600 30px ${font}`;
          ctx.fillText(data.dateText, 72, by);
          by += 54;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `700 ${format === 'story' ? 66 : 56}px ${font}`;
        const lines = wrapLines(ctx, data.title, W - 144, 2);
        for (const l of lines) { ctx.fillText(l, 72, by); by += format === 'story' ? 80 : 68; }

        if (data.subtitle) {
          ctx.fillStyle = 'rgba(255,255,255,0.88)';
          ctx.font = `500 34px ${font}`;
          ctx.fillText(data.subtitle, 72, by + 6);
          by += 50;
        }
        if (data.highlights && data.highlights.length > 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.font = `500 28px ${font}`;
          const hl = data.highlights.slice(0, 3).map((x) => `• ${x}`).join('   ');
          ctx.fillText(hl.slice(0, 62), 72, by + 8);
        }
        if (data.rating) {
          ctx.fillStyle = '#FBBF24';
          ctx.font = `700 38px ${font}`;
          ctx.fillText('★'.repeat(Math.round(data.rating)), 72, by + 10);
        }

        // footer watermark
        ctx.fillStyle = 'rgba(255,255,255,0.68)';
        ctx.font = `500 26px ${font}`;
        ctx.fillText('เที่ยวไทย 77 จังหวัด · thai77', 72, H - 56);
      }
    };
    void render();
    return () => { alive = false; };
  }, [open, format, style, data]);

  const toBlob = (): Promise<Blob | null> =>
    new Promise((resolve) => canvasRef.current?.toBlob((b) => resolve(b), 'image/png'));

  const download = async () => {
    setBusy(true);
    try {
      const blob = await toBlob();
      if (!blob) throw new Error('สร้างรูปไม่สำเร็จ');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `thai77-${format}-${Date.now()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('บันทึกรูปการ์ดแล้ว พร้อมโพสต์ลง Social ได้เลย!', 'success');
    } catch {
      toast('บันทึกรูปไม่สำเร็จ', 'error');
    } finally {
      setBusy(false);
    }
  };

  const shareNative = async () => {
    setBusy(true);
    try {
      const blob = await toBlob();
      if (!blob) throw new Error('สร้างรูปไม่สำเร็จ');
      const file = new File([blob], `thai77-${format}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: data.title, text: caption });
      } else {
        await download();
      }
    } catch (e) {
      if ((e as { name?: string })?.name !== 'AbortError') await download();
    } finally {
      setBusy(false);
    }
  };

  const copyCaption = async () => {
    if (await copyText(caption)) {
      setCopied(true);
      toast('คัดลอกแคปชันและแฮชแท็กแล้ว', 'success');
      setTimeout(() => setCopied(false), 2000);
    } else {
      toast('คัดลอกไม่สำเร็จ', 'error');
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="สร้างการ์ดโพสต์ Social">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setFormat('story')}
            className={`min-h-10 rounded-xl border text-sm font-medium ${format === 'story' ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface-2'}`}>
            IG Story / TikTok (9:16)
          </button>
          <button type="button" onClick={() => setFormat('square')}
            className={`min-h-10 rounded-xl border text-sm font-medium ${format === 'square' ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface-2'}`}>
            Post สี่เหลี่ยม (1:1)
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {STYLES.map((s) => (
            <button key={s.id} type="button" onClick={() => setStyle(s.id)}
              className={`min-h-9 flex-1 rounded-full border px-2 text-xs font-medium whitespace-nowrap ${style === s.id ? 'border-primary bg-primary/15 text-primary' : 'border-line bg-surface'}`}>
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex justify-center rounded-2xl bg-surface-2 p-3">
          <canvas
            ref={canvasRef}
            className={`rounded-xl shadow-md ${format === 'story' ? 'max-h-[360px] w-auto' : 'max-h-[280px] w-auto'}`}
          />
        </div>

        <div className="space-y-2 rounded-2xl border border-line bg-surface-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-primary"><Sparkles size={14} /> แคปชัน & แฮชแท็กพร้อมโพสต์</span>
            <div className="flex gap-1">
              {TONES.map((t) => (
                <button key={t.id} type="button" onClick={() => setTone(t.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] ${tone === t.id ? 'bg-primary text-on-primary' : 'bg-surface text-muted'}`}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <p className="whitespace-pre-line rounded-xl bg-surface p-2.5 text-xs leading-relaxed">{caption}</p>
          <Button variant="secondary" className="w-full" icon={copied ? <Check size={16} /> : <Copy size={16} />} onClick={() => void copyCaption()}>
            {copied ? 'คัดลอกแคปชันแล้ว' : 'คัดลอกแคปชัน + แฮชแท็ก'}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" disabled={busy} icon={<Download size={18} />} onClick={() => void download()}>บันทึกรูป PNG</Button>
          <Button disabled={busy} icon={<Share2 size={18} />} onClick={() => void shareNative()}>แชร์ลง Social</Button>
        </div>
      </div>
    </BottomSheet>
  );
}
