import { useState } from 'react';
import { AutoCover } from '../../components/ui/AutoCover';
import { creditText, imageAlt, resolveImageUrl, safeHttpsUrl, type PlaceImage } from './imageModel';
import { publicUrlOf } from './placeImagesApi';

const RATIO = { '16/9': '16 / 9', '4/3': '4 / 3', '1/1': '1 / 1', '3/1': '3 / 1' } as const;

type Props = {
  image: PlaceImage | null | undefined;
  placeName: string;
  /** Stable id so the local fallback illustration looks the same every time. */
  seed: string;
  color?: string | null;
  icon?: string | null;
  ratio?: keyof typeof RATIO;
  rounded?: boolean;
  /** first picture on the page: load now instead of lazily */
  eager?: boolean;
  title?: string;
  subtitle?: string;
  className?: string;
};

function pickScenicFallback(placeName: string, icon?: string | null): string {
  const base = import.meta.env.BASE_URL || '/';
  const b = base.endsWith('/') ? base : `${base}/`;
  const n = placeName.trim();
  if (/วัด|พระธาตุ|ศาลเจ้า|เจดีย์|โบสถ์|พระพุทธ/.test(n) || icon === 'Sparkles') return `${b}img/regions/central.jpg`;
  if (/เกาะ|หาด|ทะเล|อ่าว|แหลม/.test(n) || icon === 'Waves' || icon === 'Palmtree') return `${b}img/regions/south.jpg`;
  if (/น้ำตก|ถ้ำ|ป่า|อุทยาน/.test(n) || icon === 'Droplets' || icon === 'Trees' || icon === 'Leaf' || icon === 'Footprints') return `${b}img/regions/west.jpg`;
  if (/ดอย|ภู|เขา|จุดชมวิว/.test(n) || icon === 'Mountain') return `${b}img/regions/north.jpg`;
  if (/ปราสาท|โบราณ|พิพิธภัณฑ์|ประวัติศาสตร์|ตลาด|ถนนคนเดิน|ชุมชน/.test(n) || icon === 'Castle' || icon === 'Building2' || icon === 'Landmark' || icon === 'Store' || icon === 'Moon') {
    return `${b}img/regions/northeast.jpg`;
  }
  return `${b}img/regions/east.jpg`;
}

/** A real picture (lazy-loaded, fixed ratio, Thai alt text) or, when there is none / it fails to load, a scenic Thai illustration. */
export function PlaceImageView({
  image, placeName, seed, color, icon, ratio = '16/9', rounded = true, eager = false, title, subtitle, className = '',
}: Props) {
  const url = image ? resolveImageUrl(image, publicUrlOf) : null;
  const [failed, setFailed] = useState<string | null>(null);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  if (!image || !url || failed === url) {
    if (fallbackFailed) {
      return <AutoCover seed={seed} color={color} icon={icon} title={title} subtitle={subtitle} ratio={ratio} rounded={rounded} badge className={className} />;
    }
    const scenic = pickScenicFallback(placeName, icon);
    return (
      <div style={{ aspectRatio: RATIO[ratio] }} className={`relative isolate w-full overflow-hidden bg-surface-2 ${rounded ? 'rounded-2xl' : ''} ${className}`}>
        <img
          src={scenic}
          alt={`ภาพประกอบ ${placeName}`}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFallbackFailed(true)}
          className="h-full w-full object-cover"
        />
        <span className="absolute left-2 top-2 rounded-full bg-black/50 px-2 py-0.5 text-[11px] text-white backdrop-blur-xs">ภาพประกอบ</span>
        {(title || subtitle) && (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-3 pt-10 text-white">
            {title && <p className="truncate text-lg font-bold leading-tight">{title}</p>}
            {subtitle && <p className="truncate text-sm text-white/90">{subtitle}</p>}
          </div>
        )}
      </div>
    );
  }
  return (
    <div style={{ aspectRatio: RATIO[ratio] }} className={`relative isolate w-full overflow-hidden bg-surface-2 ${rounded ? 'rounded-2xl' : ''} ${className}`}>
      <img
        src={url}
        alt={imageAlt(image, placeName)}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(url)}
        className="h-full w-full object-cover"
      />
      {(title || subtitle) && (
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-3 pt-10 text-white">
          {title && <p className="truncate text-lg font-bold leading-tight">{title}</p>}
          {subtitle && <p className="truncate text-sm text-white/90">{subtitle}</p>}
        </div>
      )}
    </div>
  );
}

/** "ภาพ: ผู้ถ่าย · License" — linked to the source page when there is one */
export function ImageCredit({ image, className = '' }: { image: PlaceImage | null | undefined; className?: string }) {
  if (!image) return null;
  const link = safeHttpsUrl(image.source_url);
  const text = creditText(image);
  return (
    <p className={`text-[11px] leading-snug text-muted ${className}`}>
      {link ? <a href={link} target="_blank" rel="noopener noreferrer nofollow" className="underline">{text}</a> : text}
    </p>
  );
}

/** small square-ish thumbnail (admin list, gallery strip) */
export function PlaceThumb({ image, className = '' }: { image: PlaceImage; className?: string }) {
  const url = resolveImageUrl(image, publicUrlOf);
  return url ? (
    <img src={url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className={`h-full w-full object-cover ${className}`} />
  ) : (
    <span aria-hidden="true" className="flex h-full w-full items-center justify-center bg-surface-2 text-xs text-muted">ไม่มีรูป</span>
  );
}
