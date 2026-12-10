import type { School } from '../types';

export interface ResolvedSchoolTheme {
  primary: string;
  secondary: string;
  accent: string;
}

export const DEFAULT_SCHOOL_THEME: ResolvedSchoolTheme = {
  primary: '#0F2942',
  secondary: '#0D9488',
  accent: '#F59E0B',
};

export const SCHOOL_THEME_PRESETS: Array<{
  id: string;
  labelEn: string;
  labelAr: string;
  primary: string;
  secondary: string;
  accent: string;
}> = [
  {
    id: 'campfire-classic',
    labelEn: 'Ocean Navy & Teal',
    labelAr: 'أزرق محيطي وفيروزي',
    primary: '#0F2942',
    secondary: '#0D9488',
    accent: '#F59E0B',
  },
  {
    id: 'royal-indigo',
    labelEn: 'Royal Indigo & Sky',
    labelAr: 'نيلي ملكي وسماوي',
    primary: '#1E1B4B',
    secondary: '#4F46E5',
    accent: '#F59E0B',
  },
  {
    id: 'emerald-gold',
    labelEn: 'Emerald Forest & Gold',
    labelAr: 'أخضر زمردي وذهبي',
    primary: '#064E3B',
    secondary: '#059669',
    accent: '#D97706',
  },
  {
    id: 'crimson-slate',
    labelEn: 'Crimson Academy',
    labelAr: 'أحمر قرمزي وأردوازي',
    primary: '#450A0A',
    secondary: '#B91C1C',
    accent: '#F59E0B',
  },
  {
    id: 'plum-amber',
    labelEn: 'Deep Violet & Amber',
    labelAr: 'بنفسجي داكن وعنبري',
    primary: '#3B0764',
    secondary: '#7C3AED',
    accent: '#F59E0B',
  },
  {
    id: 'sapphire-coral',
    labelEn: 'Sapphire & Coral',
    labelAr: 'ياقوتي ومرجاني',
    primary: '#172554',
    secondary: '#0284C7',
    accent: '#EA580C',
  },
];

export function normalizeHexColor(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(trimmed)) return null;
  return trimmed.toUpperCase();
}

export function resolveSchoolTheme(
  school?: Partial<Pick<School, 'theme_primary' | 'theme_secondary' | 'theme_accent'>> | null,
): ResolvedSchoolTheme {
  return {
    primary: normalizeHexColor(school?.theme_primary) || DEFAULT_SCHOOL_THEME.primary,
    secondary: normalizeHexColor(school?.theme_secondary) || DEFAULT_SCHOOL_THEME.secondary,
    accent: normalizeHexColor(school?.theme_accent) || DEFAULT_SCHOOL_THEME.accent,
  };
}

export function resolveSafeUploadImageUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^\/uploads\/[a-zA-Z0-9._-]+\.(png|jpe?g|webp|gif)$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function getRequestedSchoolIdFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const pathMatch = /^\/s\/([a-zA-Z0-9_-]{3,80})\/?$/.exec(window.location.pathname || '');
  if (pathMatch) return pathMatch[1];
  const params = new URLSearchParams(window.location.search || '');
  const q = params.get('school')?.trim();
  if (q && /^[a-zA-Z0-9_-]{3,80}$/.test(q)) return q;
  return null;
}

export function getSchoolPortalPath(schoolId: string): string {
  return `/s/${encodeURIComponent(schoolId)}`;
}

export function getSchoolPortalUrl(schoolId: string, origin?: string): string {
  const base =
    (origin || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '') ||
    '';
  return `${base}${getSchoolPortalPath(schoolId)}`;
}

export function getSchoolPwaIconUrl(
  school: Pick<School, 'id' | 'logo_url' | 'logo_updated_at'>,
  variant: '180' | '192' | '512' | 'maskable-512' = '192',
): string {
  const ver = encodeURIComponent(school.logo_updated_at || school.logo_url || '1');
  return `/api/schools/${encodeURIComponent(school.id)}/pwa-icon/${variant}.png?v=${ver}`;
}

export function makeShortSchoolTitle(name: string): string {
  const clean = name.trim();
  if (!clean) return 'Campfire';
  if (clean.length <= 12) return clean;
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    let acc = words[0];
    for (let i = 1; i < words.length; i++) {
      if (`${acc} ${words[i]}`.length <= 12) {
        acc = `${acc} ${words[i]}`;
      } else {
        break;
      }
    }
    if (acc.length <= 12) return acc;
  }
  return clean.slice(0, 12).trim();
}

export function applyDocumentSchoolBranding(school: School | null): void {
  if (typeof document === 'undefined') return;

  const titleText = school ? school.name : 'Campfire';
  const shortTitle = school ? makeShortSchoolTitle(school.name) : 'Campfire';
  const ver = school
    ? encodeURIComponent(school.updated_at || school.logo_updated_at || school.logo_url || '1')
    : '';
  const manifestHref = school
    ? `/api/schools/${encodeURIComponent(school.id)}/manifest.webmanifest?v=${ver}`
    : '/manifest.webmanifest';
  const touchHref = school ? getSchoolPwaIconUrl(school, '180') : '/apple-touch-icon.png';
  const pngIconHref = school ? getSchoolPwaIconUrl(school, '192') : '/pwa-192x192.png';
  const theme = resolveSchoolTheme(school);

  document.title = titleText;

  const setMetaContent = (selector: string, content: string) => {
    const el = document.querySelector<HTMLMetaElement>(selector);
    if (el) el.content = content;
  };
  setMetaContent('meta[name="apple-mobile-web-app-title"]', shortTitle);
  setMetaContent('meta[property="og:title"]', titleText);
  setMetaContent('meta[name="theme-color"]', school ? theme.secondary : DEFAULT_SCHOOL_THEME.secondary);

  const upsertLink = (selector: string, attrs: Record<string, string>) => {
    let el = document.querySelector<HTMLLinkElement>(selector);
    if (!el) {
      el = document.createElement('link');
      document.head.appendChild(el);
    }
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
  };

  upsertLink('link[rel="manifest"]', { rel: 'manifest', href: manifestHref });
  upsertLink('link[rel="apple-touch-icon"]', {
    rel: 'apple-touch-icon',
    sizes: '180x180',
    href: touchHref,
  });
  upsertLink('link[rel="icon"][sizes="192x192"], link[rel="icon"][type="image/png"]', {
    rel: 'icon',
    type: 'image/png',
    sizes: '192x192',
    href: pngIconHref,
  });
  const svgIcon = document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]');
  if (svgIcon) {
    if (school) {
      svgIcon.setAttribute('href', pngIconHref);
      svgIcon.setAttribute('type', 'image/png');
    } else {
      svgIcon.setAttribute('href', '/icon.svg');
      svgIcon.setAttribute('type', 'image/svg+xml');
    }
  }
}
