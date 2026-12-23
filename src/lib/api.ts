// In-memory Bearer token + HttpOnly cookie session flag (never persisted in localStorage or sessionStorage)
let authToken: string | null = null;
let sessionActive = false;
let viewAsUserId: string | null = null;
let ownerSchoolId: string | null = null;
let rateLimitUntilMs = 0;

export function setAuthToken(token: string | null): void {
  authToken = token;
  if (token) {
    sessionActive = true;
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setSessionActive(active: boolean): void {
  sessionActive = active;
  if (!active) {
    authToken = null;
  }
}

export function hasActiveSession(): boolean {
  return Boolean(authToken) || sessionActive;
}

export function setViewAsUserId(userId: string | null): void {
  viewAsUserId = userId || null;
}

export function getViewAsUserId(): string | null {
  return viewAsUserId;
}

export function setOwnerSchoolId(schoolId: string | null): void {
  ownerSchoolId = schoolId || null;
}

export function getOwnerSchoolId(): string | null {
  return ownerSchoolId;
}

export function getAppLanguage(): 'en' | 'ar' {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem('campfire_lang');
      if (saved === 'ar' || saved === 'en') return saved;
    } catch {
      // Ignore storage errors
    }
    if (typeof document !== 'undefined' && document.documentElement?.lang === 'ar') {
      return 'ar';
    }
  }
  return 'en';
}

export function setAppLanguagePreference(lang: 'en' | 'ar'): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem('campfire_lang', lang);
    } catch {
      // Ignore storage errors
    }
  }
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }
}

export function getRateLimitWaitMs(): number {
  return Math.max(0, rateLimitUntilMs - Date.now());
}

export type ApiRequestOptions = RequestInit & {
  skipRateLimitRetry?: boolean;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerVal: string | null, attempt: number): number {
  const fallback = Math.min(8000, 1800 * Math.pow(2, attempt) + Math.floor(Math.random() * 250));
  if (!headerVal) return fallback;
  const numericSec = Number(headerVal);
  if (Number.isFinite(numericSec) && numericSec > 0) {
    return Math.min(8000, Math.max(1500, Math.round(numericSec * 1000)));
  }
  const dateMs = Date.parse(headerVal);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    if (delta > 0) return Math.min(8000, Math.max(1500, delta));
  }
  return fallback;
}

export async function apiRequest<T = any>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { skipRateLimitRetry = false, ...fetchOptions } = options;
  const maxAttempts = skipRateLimitRetry ? 1 : 3;
  const currentLang = getAppLanguage();

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (!skipRateLimitRetry) {
      const cooldownMs = getRateLimitWaitMs();
      if (cooldownMs > 0) {
        await sleep(Math.min(cooldownMs, 8000));
      }
    }

    const headers = new Headers(fetchOptions.headers || {});
    if (authToken) {
      headers.set('Authorization', `Bearer ${authToken}`);
    }
    if (!headers.has('X-Requested-With')) {
      headers.set('X-Requested-With', 'CampfireClient');
    }
    if (viewAsUserId) {
      headers.set('X-View-As-User', viewAsUserId);
    }
    if (ownerSchoolId) {
      headers.set('X-Owner-School-Id', ownerSchoolId);
    }
    if (!headers.has('Accept-Language')) {
      headers.set('Accept-Language', currentLang);
    }
    const isFormData = typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;
    if (!isFormData && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const isAiPath = path.startsWith('/api/ai/');
    const timeoutId =
      controller && isAiPath
        ? setTimeout(() => controller.abort(), 35000)
        : null;

    let res: Response;
    try {
      res = await fetch(path, {
        ...fetchOptions,
        credentials: fetchOptions.credentials ?? 'include',
        headers,
        signal: fetchOptions.signal ?? controller?.signal,
      });
    } catch (err: any) {
      if (timeoutId) clearTimeout(timeoutId);
      if (err?.name === 'AbortError') {
        throw new Error(
          currentLang === 'ar'
            ? 'استغرق طلب الذكاء الاصطناعي وقتاً طويلاً. يرجى الانتظار ١٥ ثانية والمحاولة مرة أخرى.'
            : 'The AI request took too long. Please wait 15 seconds and try again.',
        );
      }
      if (!skipRateLimitRetry && attempt < maxAttempts - 1 && !fetchOptions.signal?.aborted) {
        await sleep(2000 * (attempt + 1));
        continue;
      }
      throw err;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    if (res.status === 429) {
      const waitMs = parseRetryAfterMs(res.headers.get('Retry-After'), attempt);
      rateLimitUntilMs = Math.max(rateLimitUntilMs, Date.now() + waitMs);
      if (attempt < maxAttempts - 1 && !fetchOptions.signal?.aborted) {
        await sleep(waitMs);
        continue;
      }
    }

    const data = await res.json().catch(() => ({}));
    if (
      !res.ok &&
      !isAiPath &&
      !data?.error &&
      (res.status === 502 || res.status === 503 || res.status === 504) &&
      !skipRateLimitRetry &&
      attempt < maxAttempts - 1 &&
      !fetchOptions.signal?.aborted
    ) {
      await sleep(2200 * (attempt + 1));
      continue;
    }

    if (!res.ok) {
      if (!data?.error && res.status === 429) {
        throw new Error(
          currentLang === 'ar'
            ? 'طلبات كثيرة في الوقت نفسه — يرجى الانتظار بضع ثوانٍ والمحاولة مرة أخرى.'
            : 'Too many requests right now — please wait a few seconds and try again.',
        );
      }
      if (!data?.error && (res.status === 502 || res.status === 503 || res.status === 504)) {
        throw new Error(
          currentLang === 'ar'
            ? 'الخادم مشغول مؤقتاً الآن. يرجى الانتظار ١٥ ثانية والمحاولة مرة أخرى.'
            : 'The server is waking up or temporarily busy. Please wait 15 seconds and try again.',
        );
      }
      throw new Error(data?.error || `Request failed (${res.status})`);
    }
    return data as T;
  }

  throw new Error(
    currentLang === 'ar'
      ? 'طلبات كثيرة في الوقت نفسه — يرجى الانتظار بضع ثوانٍ والمحاولة مرة أخرى.'
      : 'Too many requests right now — please wait a few seconds and try again.',
  );
}

export async function uploadFile(file: File): Promise<{ url: string; originalName: string; mimeType: string }> {
  const form = new FormData();
  form.append('file', file);
  return apiRequest('/api/uploads', {
    method: 'POST',
    body: form,
  });
}

export async function uploadFilesBatch(
  files: File[],
): Promise<{ files: Array<{ url: string; originalName: string; mimeType: string }> }> {
  const form = new FormData();
  for (const file of files) {
    form.append('files', file);
  }
  return apiRequest('/api/uploads/batch', {
    method: 'POST',
    body: form,
  });
}

export function connectRealtimeSocket(
  onEvent: (event: { type: string; payload: any }) => void,
): () => void {
  if (!hasActiveSession()) return () => {};
  const VISIBLE_POLL_MS = 8000;
  const HIDDEN_POLL_MS = 20000;
  let closedByUser = false;
  let lastSeq: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight = false;
  let lastPollAt = 0;

  const scheduleNext = (delayMs = VISIBLE_POLL_MS) => {
    if (closedByUser || !hasActiveSession()) return;
    if (timer) clearTimeout(timer);
    const waitMs = Math.max(delayMs, getRateLimitWaitMs());
    timer = setTimeout(poll, waitMs);
  };

  const poll = async () => {
    if (closedByUser || !hasActiveSession()) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      scheduleNext(HIDDEN_POLL_MS);
      return;
    }
    const cooldownMs = getRateLimitWaitMs();
    if (cooldownMs > 0) {
      scheduleNext(cooldownMs + 250);
      return;
    }
    if (inFlight) {
      scheduleNext(VISIBLE_POLL_MS);
      return;
    }
    inFlight = true;
    lastPollAt = Date.now();
    try {
      const qs = lastSeq === null ? '' : `?since=${lastSeq}`;
      const data = await apiRequest<{
        seq: number;
        events: Array<{ seq: number; type: string; payload: any }>;
      }>(`/api/events/poll${qs}`, { skipRateLimitRetry: true });
      if (typeof data.seq === 'number') {
        lastSeq = data.seq;
      }
      if (Array.isArray(data.events)) {
        for (const ev of data.events) {
          if (ev && ev.type) {
            onEvent({ type: ev.type, payload: ev.payload });
          }
        }
      }
    } catch {
      // Transient polling errors are retried silently
    } finally {
      inFlight = false;
      scheduleNext(VISIBLE_POLL_MS);
    }
  };

  const handleVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      if (Date.now() - lastPollAt >= 4000) {
        poll();
      }
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }
  poll();

  return () => {
    closedByUser = true;
    if (timer) clearTimeout(timer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
  };
}

export function trackContentView(
  contentType: 'material' | 'question' | 'quiz',
  contentId: string,
): void {
  if (!hasActiveSession() || !contentId) return;
  void apiRequest('/api/views/track', {
    method: 'POST',
    body: JSON.stringify({ content_type: contentType, content_id: contentId }),
    skipRateLimitRetry: true,
  }).catch(() => {});
}

export function trackContentViewsBatch(
  items: Array<{ content_type: 'material' | 'question' | 'quiz'; content_id: string }>,
): void {
  if (!hasActiveSession() || !items || items.length === 0) return;
  void apiRequest('/api/views/track-batch', {
    method: 'POST',
    body: JSON.stringify({ items }),
    skipRateLimitRetry: true,
  }).catch(() => {});
}

