// In-memory Bearer token and read-only staff view target (never persisted in localStorage or sessionStorage)
let authToken: string | null = null;
let viewAsUserId: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setViewAsUserId(userId: string | null): void {
  viewAsUserId = userId || null;
}

export function getViewAsUserId(): string | null {
  return viewAsUserId;
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (viewAsUserId) {
    headers.set('X-View-As-User', viewAsUserId);
  }
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (!isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const isAiPath = path.startsWith('/api/ai/');
  const timeoutId =
    controller && isAiPath
      ? setTimeout(() => controller.abort(), 28000)
      : null;

  let res: Response;
  try {
    res = await fetch(path, {
      ...options,
      headers,
      signal: options.signal ?? controller?.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('The AI request took too long. Please wait 15 seconds and try again.');
    }
    throw err;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (!data?.error && res.status === 503) {
      throw new Error('The server is waking up or temporarily busy. Please wait 15 seconds and try again.');
    }
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function uploadFile(file: File): Promise<{ url: string; originalName: string; mimeType: string }> {
  const form = new FormData();
  form.append('file', file);
  return apiRequest('/api/uploads', {
    method: 'POST',
    body: form,
  });
}

export function connectRealtimeSocket(
  onEvent: (event: { type: string; payload: any }) => void,
): () => void {
  if (!authToken) return () => {};
  let closedByUser = false;
  let lastSeq: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight = false;

  const scheduleNext = (delayMs = 3000) => {
    if (closedByUser || !authToken) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(poll, delayMs);
  };

  const poll = async () => {
    if (closedByUser || !authToken) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      scheduleNext(4000);
      return;
    }
    if (inFlight) {
      scheduleNext(3000);
      return;
    }
    inFlight = true;
    try {
      const qs = lastSeq === null ? '' : `?since=${lastSeq}`;
      const data = await apiRequest<{
        seq: number;
        events: Array<{ seq: number; type: string; payload: any }>;
      }>(`/api/events/poll${qs}`);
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
      scheduleNext(3000);
    }
  };

  const handleVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      poll();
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
