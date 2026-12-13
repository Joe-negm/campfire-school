import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';
import { getDb, saveDb, type StoredDatabase } from './store.ts';

let vapidConfiguredForKey: string | null = null;

export function getOrCreateVapidKeys(): { publicKey: string; privateKey: string } {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate };
  }
  const db = getDb();
  if (db.vapid_keys?.publicKey && db.vapid_keys?.privateKey) {
    return db.vapid_keys;
  }
  const generated = generateVAPIDKeys();
  db.vapid_keys = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
  };
  saveDb();
  return db.vapid_keys;
}

function ensureVapidConfigured(): void {
  const keys = getOrCreateVapidKeys();
  if (vapidConfiguredForKey === keys.publicKey) return;
  const rawSubject = process.env.VAPID_SUBJECT?.trim() || 'mailto:notifications@school-portal.app';
  const subject = rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
    ? rawSubject
    : `mailto:${rawSubject}`;
  setVapidDetails(subject, keys.publicKey, keys.privateKey);
  vapidConfiguredForKey = keys.publicKey;
}

export interface DevicePushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
  schoolId?: string | null;
  icon?: string;
  badge?: string;
}

type StoredSchool = StoredDatabase['schools'][number];

export function resolveSchoolForPushRecipient(
  db: StoredDatabase,
  userId: string,
  explicitSchoolId?: string | null,
): StoredSchool | null {
  if (explicitSchoolId) {
    const explicit = db.schools.find((s) => s.id === explicitSchoolId);
    if (explicit) return explicit;
  }
  const user = db.users.find((u) => u.id === userId);
  if (!user) return null;
  if (user.school_id) {
    const direct = db.schools.find((s) => s.id === user.school_id);
    if (direct) return direct;
  }
  if (user.role === 'parent' && Array.isArray(user.child_ids)) {
    for (const childId of user.child_ids) {
      const child = db.users.find((u) => u.id === childId && u.school_id);
      if (child?.school_id) {
        const childSchool = db.schools.find((s) => s.id === child.school_id);
        if (childSchool) return childSchool;
      }
    }
  }
  return null;
}

function replacePlatformBrandWithSchool(text: string, schoolName: string): string {
  return text
    .replace(/Campfire\s+Learning\s+Hub/gi, schoolName)
    .replace(/Campfire/gi, schoolName)
    .replace(/كامب\s*فاير/g, schoolName)
    .trim();
}

export function buildSchoolPushIconUrl(school: StoredSchool): string {
  const version = encodeURIComponent(
    school.logo_updated_at || school.updated_at || school.logo_url || '1',
  );
  return `/api/schools/${encodeURIComponent(school.id)}/pwa-icon/192.png?v=${version}`;
}

export function buildBrandedPushMessage(
  payload: DevicePushPayload,
  school: StoredSchool | null,
): {
  title: string;
  body: string;
  url: string;
  tag: string;
  dir: 'ltr' | 'rtl' | 'auto';
  icon: string;
  badge: string;
  schoolName?: string;
  schoolId?: string;
} {
  if (!school) {
    const fallbackIcon = payload.icon || '/pwa-192x192.png';
    return {
      title: payload.title,
      body: payload.body,
      url: payload.url || '/',
      tag: payload.tag || 'school-alert',
      dir: payload.dir || 'auto',
      icon: fallbackIcon,
      badge: payload.badge || fallbackIcon,
    };
  }

  const schoolName = school.name.trim();
  const schoolIcon = buildSchoolPushIconUrl(school);
  const rawTitle = replacePlatformBrandWithSchool(payload.title || '', schoolName);
  const cleanBody = replacePlatformBrandWithSchool(payload.body || '', schoolName);

  let finalTitle = schoolName;
  if (rawTitle) {
    const alreadyIncludesSchool = rawTitle.toLowerCase().includes(schoolName.toLowerCase());
    finalTitle = alreadyIncludesSchool ? rawTitle : `${schoolName} — ${rawTitle}`;
  }

  const baseTag = (payload.tag || 'alert').replace(/^campfire-/i, '');
  const targetUrl =
    payload.url && payload.url !== '/'
      ? payload.url
      : `/s/${encodeURIComponent(school.id)}`;

  return {
    title: finalTitle,
    body: cleanBody,
    url: targetUrl,
    tag: `school-${school.id}-${baseTag}`,
    dir: payload.dir || 'auto',
    icon: payload.icon || schoolIcon,
    badge: payload.badge || schoolIcon,
    schoolName,
    schoolId: school.id,
  };
}

export async function sendDevicePushToUsers(
  userIds: string[],
  payload: DevicePushPayload,
): Promise<{ attempted: number; sent: number; removed: number }> {
  const uniqueIds = new Set(userIds.filter(Boolean));
  if (uniqueIds.size === 0) return { attempted: 0, sent: 0, removed: 0 };

  const db = getDb();
  const subs = (db.push_subscriptions || []).filter((s) => uniqueIds.has(s.user_id));
  if (subs.length === 0) return { attempted: 0, sent: 0, removed: 0 };

  try {
    ensureVapidConfigured();
  } catch (err: any) {
    console.error('[WebPush] Failed to configure VAPID:', err?.message || err);
    return { attempted: 0, sent: 0, removed: 0 };
  }

  let sent = 0;
  const staleEndpoints = new Set<string>();

  await Promise.all(
    subs.map(async (sub) => {
      const school = resolveSchoolForPushRecipient(db, sub.user_id, payload.schoolId);
      const branded = buildBrandedPushMessage(payload, school);
      const serialized = JSON.stringify(branded);
      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          serialized,
          { TTL: 86_400 },
        );
        sent += 1;
      } catch (err: any) {
        const statusCode = Number(err?.statusCode || err?.status || 0);
        if (statusCode === 404 || statusCode === 410) {
          staleEndpoints.add(sub.endpoint);
        } else {
          console.error('[WebPush] Delivery error:', statusCode || err?.message || err);
        }
      }
    }),
  );

  if (staleEndpoints.size > 0 && Array.isArray(db.push_subscriptions)) {
    db.push_subscriptions = db.push_subscriptions.filter((s) => !staleEndpoints.has(s.endpoint));
    saveDb();
  }

  return { attempted: subs.length, sent, removed: staleEndpoints.size };
}
