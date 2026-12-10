import type { School } from '../types';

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
  const ver = school ? encodeURIComponent(school.logo_updated_at || school.logo_url || '1') : '';
  const manifestHref = school
    ? `/api/schools/${encodeURIComponent(school.id)}/manifest.webmanifest?v=${ver}`
    : '/manifest.webmanifest';
  const touchHref = school ? getSchoolPwaIconUrl(school, '180') : '/apple-touch-icon.png';
  const pngIconHref = school ? getSchoolPwaIconUrl(school, '192') : '/pwa-192x192.png';

  document.title = titleText;

  const setMetaContent = (selector: string, content: string) => {
    const el = document.querySelector<HTMLMetaElement>(selector);
    if (el) el.content = content;
  };
  setMetaContent('meta[name="apple-mobile-web-app-title"]', shortTitle);
  setMetaContent('meta[property="og:title"]', titleText);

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
