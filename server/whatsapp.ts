import crypto from 'node:crypto';
import {
  convertArabicDigitsAndPunctuation,
  getDb,
  saveDb,
  type StoredUser,
  type WhatsAppNotificationCategory,
  type WhatsAppNotificationPreferences,
  type WhatsAppNotificationRecord,
} from './store.ts';

export type WhatsAppProviderKind = 'meta_cloud' | 'twilio' | 'webhook' | 'none';

export const DEFAULT_WHATSAPP_PREFERENCES: Required<WhatsAppNotificationPreferences> = {
  attendance: true,
  homework: true,
  marks: true,
  messages: true,
  weekly_plans: true,
  certificates: true,
  lessons: true,
};

export function normalizeWhatsAppPreferences(
  raw?: Partial<WhatsAppNotificationPreferences> | null,
): Required<WhatsAppNotificationPreferences> {
  return {
    attendance: raw?.attendance !== false,
    homework: raw?.homework !== false,
    marks: raw?.marks !== false,
    messages: raw?.messages !== false,
    weekly_plans: raw?.weekly_plans !== false,
    certificates: raw?.certificates !== false,
    lessons: raw?.lessons !== false,
  };
}

/**
 * Validates and normalizes WhatsApp numbers into strict E.164 format (+[country][number], 8..15 digits).
 * Supports Arabic-Indic numerals and optional leading "00" or "whatsapp:" prefix.
 */
export function normalizeWhatsAppPhone(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  let cleaned = convertArabicDigitsAndPunctuation(String(raw))
    .replace(/^whatsapp:/i, '')
    .trim()
    .replace(/[\s\-().]/g, '');

  if (!cleaned) return null;
  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }
  if (!cleaned.startsWith('+')) {
    // Reject ambiguous local-only numbers that start with 0 (country code required for international WhatsApp routing)
    if (cleaned.startsWith('0')) return null;
    cleaned = `+${cleaned}`;
  }
  if (!/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function getWhatsAppProviderStatus(): {
  configured: boolean;
  provider: WhatsAppProviderKind;
  label: string;
  provider_label: string;
} {
  if (
    process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim() &&
    process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID?.trim()
  ) {
    return {
      configured: true,
      provider: 'meta_cloud',
      label: 'Meta WhatsApp Cloud API',
      provider_label: 'Meta WhatsApp Cloud API',
    };
  }
  if (
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
    process.env.TWILIO_AUTH_TOKEN?.trim() &&
    process.env.TWILIO_WHATSAPP_FROM?.trim()
  ) {
    return {
      configured: true,
      provider: 'twilio',
      label: 'Twilio WhatsApp API',
      provider_label: 'Twilio WhatsApp API',
    };
  }
  const webhookUrl = process.env.WHATSAPP_WEBHOOK_URL?.trim();
  if (webhookUrl && isAllowedWebhookUrl(webhookUrl)) {
    return {
      configured: true,
      provider: 'webhook',
      label: 'WhatsApp Webhook Gateway',
      provider_label: 'WhatsApp Webhook Gateway',
    };
  }
  return {
    configured: false,
    provider: 'none',
    label: 'In-App WhatsApp Feed (Server Gateway Not Configured)',
    provider_label: 'In-App WhatsApp Feed (Server Gateway Not Configured)',
  };
}

function isAllowedWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    // Prevent SSRF to cloud metadata or loopback internals unless explicitly HTTPS external gateway
    if (
      host === '169.254.169.254' ||
      host === 'metadata.google.internal' ||
      host === '0.0.0.0' ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function dispatchWhatsAppText(
  toPhone: string,
  message: string,
  meta: {
    notificationId: string;
    category: WhatsAppNotificationCategory;
    title: string;
    studentName?: string | null;
    schoolId?: string | null;
  },
): Promise<{
  status: 'sent' | 'queued_no_provider' | 'failed';
  provider: WhatsAppProviderKind;
  providerMessageId?: string | null;
  errorDetail?: string | null;
}> {
  const cloudToken = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim();
  const cloudPhoneId = process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID?.trim();
  const cloudVersion = process.env.WHATSAPP_CLOUD_API_VERSION?.trim() || 'v21.0';

  if (cloudToken && cloudPhoneId) {
    try {
      const res = await fetch(
        `https://graph.facebook.com/${encodeURIComponent(cloudVersion)}/${encodeURIComponent(cloudPhoneId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cloudToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: toPhone.replace(/^\+/, ''),
            type: 'text',
            text: { preview_url: false, body: message.slice(0, 4000) },
          }),
          signal: AbortSignal.timeout(8000),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        return {
          status: 'failed',
          provider: 'meta_cloud',
          errorDetail: data?.error?.message || `HTTP ${res.status}`,
        };
      }
      return {
        status: 'sent',
        provider: 'meta_cloud',
        providerMessageId: data?.messages?.[0]?.id || null,
      };
    } catch (err: any) {
      return {
        status: 'failed',
        provider: 'meta_cloud',
        errorDetail: err?.message || 'Network timeout contacting Meta WhatsApp Cloud API',
      };
    }
  }

  const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const twilioFrom = process.env.TWILIO_WHATSAPP_FROM?.trim();
  if (twilioSid && twilioToken && twilioFrom) {
    try {
      const normalizedFrom = twilioFrom.startsWith('whatsapp:') ? twilioFrom : `whatsapp:${twilioFrom}`;
      const form = new URLSearchParams({
        To: `whatsapp:${toPhone}`,
        From: normalizedFrom,
        Body: message.slice(0, 1600),
      });
      const authHeader = Buffer.from(`${twilioSid}:${twilioToken}`, 'utf8').toString('base64');
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
          signal: AbortSignal.timeout(8000),
        },
      );
      const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
      if (!res.ok) {
        return {
          status: 'failed',
          provider: 'twilio',
          errorDetail: data?.message || `HTTP ${res.status}`,
        };
      }
      return {
        status: 'sent',
        provider: 'twilio',
        providerMessageId: data?.sid || null,
      };
    } catch (err: any) {
      return {
        status: 'failed',
        provider: 'twilio',
        errorDetail: err?.message || 'Network timeout contacting Twilio WhatsApp API',
      };
    }
  }

  const webhookUrl = process.env.WHATSAPP_WEBHOOK_URL?.trim();
  if (webhookUrl && isAllowedWebhookUrl(webhookUrl)) {
    try {
      const webhookSecret = process.env.WHATSAPP_WEBHOOK_SECRET?.trim();
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(webhookSecret ? { Authorization: `Bearer ${webhookSecret}` } : {}),
        },
        body: JSON.stringify({
          id: meta.notificationId,
          to: toPhone,
          category: meta.category,
          title: meta.title,
          message,
          student_name: meta.studentName || null,
          school_id: meta.schoolId || null,
          sent_at: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        return {
          status: 'failed',
          provider: 'webhook',
          errorDetail: `Webhook responded with HTTP ${res.status}`,
        };
      }
      return {
        status: 'sent',
        provider: 'webhook',
      };
    } catch (err: any) {
      return {
        status: 'failed',
        provider: 'webhook',
        errorDetail: err?.message || 'Webhook delivery failed',
      };
    }
  }

  return {
    status: 'queued_no_provider',
    provider: 'none',
  };
}

export function isParentSubscribedToWhatsAppCategory(
  parent: StoredUser,
  category: WhatsAppNotificationCategory,
): boolean {
  if (parent.role !== 'parent') return false;
  if (!parent.whatsapp_phone) return false;
  if (parent.whatsapp_enabled === false) return false;
  if (category === 'test') return true;
  const prefs = normalizeWhatsAppPreferences(parent.whatsapp_preferences);
  return prefs[category] !== false;
}

export interface WhatsAppDispatchParams {
  parents: StoredUser[];
  student?: StoredUser | null;
  schoolId?: string | null;
  schoolName?: string | null;
  category: WhatsAppNotificationCategory;
  title: string;
  message: string;
  onEvent?: (
    eventType: string,
    payload: unknown,
    predicate?: (clientUser: StoredUser) => boolean,
  ) => void;
}

export function triggerParentWhatsAppNotifications(params: WhatsAppDispatchParams): WhatsAppNotificationRecord[] {
  const db = getDb();
  if (!Array.isArray(db.whatsapp_notifications)) {
    db.whatsapp_notifications = [];
  }
  const seenParentIds = new Set<string>();
  const providerStatus = getWhatsAppProviderStatus();
  const createdRecords: WhatsAppNotificationRecord[] = [];
  const now = new Date().toISOString();

  const headerLine = params.schoolName?.trim()
    ? `[${params.schoolName.trim()}] ${params.title}`
    : params.title;
  const fullMessage = `${headerLine}\n${params.message}`.trim();

  for (const parent of params.parents) {
    if (!parent || seenParentIds.has(parent.id)) continue;
    seenParentIds.add(parent.id);
    if (!isParentSubscribedToWhatsAppCategory(parent, params.category)) continue;

    const normalizedPhone = normalizeWhatsAppPhone(parent.whatsapp_phone);
    if (!normalizedPhone) continue;

    const rec: WhatsAppNotificationRecord = {
      id: `wa-${crypto.randomUUID()}`,
      parent_id: parent.id,
      parent_name: parent.full_name,
      student_id: params.student?.id ?? null,
      student_name: params.student?.full_name ?? null,
      school_id: params.schoolId ?? params.student?.school_id ?? parent.school_id ?? null,
      phone: normalizedPhone,
      category: params.category,
      title: params.title,
      message: fullMessage,
      status: providerStatus.configured ? 'queued_no_provider' : 'queued_no_provider',
      provider: providerStatus.provider,
      provider_message_id: null,
      error_detail: null,
      created_at: now,
    };

    db.whatsapp_notifications.unshift(rec);
    createdRecords.push(rec);
  }

  if (db.whatsapp_notifications.length > 1000) {
    db.whatsapp_notifications.length = 1000;
  }

  if (createdRecords.length > 0) {
    saveDb();
    for (const rec of createdRecords) {
      params.onEvent?.('whatsapp:notification', { notification: rec }, (u) => u.id === rec.parent_id);

      if (providerStatus.configured) {
        void dispatchWhatsAppText(rec.phone, rec.message, {
          notificationId: rec.id,
          category: rec.category,
          title: rec.title,
          studentName: rec.student_name,
          schoolId: rec.school_id,
        }).then((outcome) => {
          const latestDb = getDb();
          const stored = (latestDb.whatsapp_notifications || []).find((n) => n.id === rec.id);
          if (stored) {
            stored.status = outcome.status;
            stored.provider = outcome.provider;
            stored.provider_message_id = outcome.providerMessageId ?? null;
            stored.error_detail = outcome.errorDetail ?? null;
            saveDb();
            params.onEvent?.('whatsapp:notification', { notification: stored }, (u) => u.id === stored.parent_id);
          }
        });
      }
    }
  }

  return createdRecords;
}

export function findParentsForStudent(studentId: string): StoredUser[] {
  const db = getDb();
  return db.users.filter(
    (u) => u.role === 'parent' && Array.isArray(u.child_ids) && u.child_ids.includes(studentId),
  );
}
