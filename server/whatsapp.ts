import crypto from 'node:crypto';
import {
  convertArabicDigitsAndPunctuation,
  getDb,
  saveDb,
  type StoredUser,
  type StoredWhatsAppGatewayConfig,
  type WhatsAppGatewayProvider,
  type WhatsAppNotificationCategory,
  type WhatsAppNotificationPreferences,
  type WhatsAppNotificationRecord,
} from './store.ts';

export type WhatsAppProviderKind = 'meta_cloud' | 'twilio' | 'webhook' | 'none';
export type WhatsAppConfigSource = 'school' | 'platform' | 'env' | 'none';

export interface ResolvedWhatsAppRuntimeConfig {
  configured: boolean;
  provider: WhatsAppProviderKind;
  source: WhatsAppConfigSource;
  displayPhone: string | null;
  cloudPhoneNumberId: string | null;
  cloudAccessToken: string | null;
  cloudApiVersion: string;
  twilioAccountSid: string | null;
  twilioAuthToken: string | null;
  twilioWhatsappFrom: string | null;
  webhookUrl: string | null;
  webhookSecret: string | null;
}

export interface WhatsAppProviderStatusInfo {
  configured: boolean;
  provider: WhatsAppProviderKind;
  label: string;
  provider_label: string;
  source: WhatsAppConfigSource;
  display_phone: string | null;
}

export interface PublicWhatsAppGatewayConfigDto {
  provider: WhatsAppGatewayProvider;
  display_phone: string | null;
  cloud_phone_number_id: string | null;
  has_cloud_access_token: boolean;
  cloud_access_token_hint: string | null;
  cloud_api_version: string;
  twilio_account_sid: string | null;
  has_twilio_auth_token: boolean;
  twilio_auth_token_hint: string | null;
  twilio_whatsapp_from: string | null;
  webhook_url: string | null;
  has_webhook_secret: boolean;
  webhook_secret_hint: string | null;
  updated_at: string | null;
}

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

export function maskWhatsAppSecret(raw?: string | null): string | null {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return null;
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

export function isAllowedWebhookUrl(rawUrl: string): boolean {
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

export function toPublicWhatsAppGatewayConfig(
  cfg?: StoredWhatsAppGatewayConfig | null,
): PublicWhatsAppGatewayConfigDto | null {
  if (!cfg) return null;
  const cloudToken = cfg.cloud_access_token?.trim() || '';
  const twilioToken = cfg.twilio_auth_token?.trim() || '';
  const webhookSecret = cfg.webhook_secret?.trim() || '';
  return {
    provider: cfg.provider,
    display_phone: cfg.display_phone?.trim() || null,
    cloud_phone_number_id: cfg.cloud_phone_number_id?.trim() || null,
    has_cloud_access_token: Boolean(cloudToken),
    cloud_access_token_hint: maskWhatsAppSecret(cloudToken),
    cloud_api_version: cfg.cloud_api_version?.trim() || 'v21.0',
    twilio_account_sid: cfg.twilio_account_sid?.trim() || null,
    has_twilio_auth_token: Boolean(twilioToken),
    twilio_auth_token_hint: maskWhatsAppSecret(twilioToken),
    twilio_whatsapp_from: cfg.twilio_whatsapp_from?.trim() || null,
    webhook_url: cfg.webhook_url?.trim() || null,
    has_webhook_secret: Boolean(webhookSecret),
    webhook_secret_hint: maskWhatsAppSecret(webhookSecret),
    updated_at: cfg.updated_at || null,
  };
}

export function getEnvWhatsAppSummary() {
  const cloudToken = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim() || '';
  const cloudPhoneId = process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID?.trim() || '';
  const cloudVersion = process.env.WHATSAPP_CLOUD_API_VERSION?.trim() || 'v21.0';
  const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim() || '';
  const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim() || '';
  const twilioFrom = process.env.TWILIO_WHATSAPP_FROM?.trim() || '';
  const webhookUrl = process.env.WHATSAPP_WEBHOOK_URL?.trim() || '';
  const webhookSecret = process.env.WHATSAPP_WEBHOOK_SECRET?.trim() || '';

  let provider: WhatsAppProviderKind = 'none';
  if (cloudToken && cloudPhoneId) {
    provider = 'meta_cloud';
  } else if (twilioSid && twilioToken && twilioFrom) {
    provider = 'twilio';
  } else if (webhookUrl && isAllowedWebhookUrl(webhookUrl)) {
    provider = 'webhook';
  }

  return {
    provider,
    cloud_phone_number_id: cloudPhoneId || null,
    has_cloud_access_token: Boolean(cloudToken),
    cloud_access_token_hint: maskWhatsAppSecret(cloudToken),
    cloud_api_version: cloudVersion,
    twilio_account_sid: twilioSid || null,
    has_twilio_auth_token: Boolean(twilioToken),
    twilio_auth_token_hint: maskWhatsAppSecret(twilioToken),
    twilio_whatsapp_from: twilioFrom || null,
    webhook_url: webhookUrl || null,
    has_webhook_secret: Boolean(webhookSecret),
  };
}

function resolveGatewayObject(
  cfg: StoredWhatsAppGatewayConfig,
  source: 'school' | 'platform',
  fallbackPlatform: StoredWhatsAppGatewayConfig | null,
): ResolvedWhatsAppRuntimeConfig | null {
  const envCloudToken = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim() || null;
  const envCloudPhoneId = process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID?.trim() || null;
  const envCloudVersion = process.env.WHATSAPP_CLOUD_API_VERSION?.trim() || 'v21.0';
  const envTwilioSid = process.env.TWILIO_ACCOUNT_SID?.trim() || null;
  const envTwilioToken = process.env.TWILIO_AUTH_TOKEN?.trim() || null;
  const envTwilioFrom = process.env.TWILIO_WHATSAPP_FROM?.trim() || null;
  const envWebhookUrl = process.env.WHATSAPP_WEBHOOK_URL?.trim() || null;
  const envWebhookSecret = process.env.WHATSAPP_WEBHOOK_SECRET?.trim() || null;

  if (cfg.provider === 'meta_cloud') {
    const fallbackMetaToken =
      (fallbackPlatform?.provider === 'meta_cloud'
        ? fallbackPlatform.cloud_access_token?.trim()
        : null) || envCloudToken;
    const fallbackMetaVersion =
      (fallbackPlatform?.provider === 'meta_cloud'
        ? fallbackPlatform.cloud_api_version?.trim()
        : null) || envCloudVersion;
    const phoneId =
      cfg.cloud_phone_number_id?.trim() ||
      (source === 'platform' ? envCloudPhoneId : null);
    const token = cfg.cloud_access_token?.trim() || fallbackMetaToken;
    const version = cfg.cloud_api_version?.trim() || fallbackMetaVersion || 'v21.0';

    if (phoneId && token) {
      return {
        configured: true,
        provider: 'meta_cloud',
        source,
        displayPhone: cfg.display_phone?.trim() || null,
        cloudPhoneNumberId: phoneId,
        cloudAccessToken: token,
        cloudApiVersion: version,
        twilioAccountSid: null,
        twilioAuthToken: null,
        twilioWhatsappFrom: null,
        webhookUrl: null,
        webhookSecret: null,
      };
    }
    return null;
  }

  if (cfg.provider === 'twilio') {
    const fallbackSid =
      (fallbackPlatform?.provider === 'twilio'
        ? fallbackPlatform.twilio_account_sid?.trim()
        : null) || envTwilioSid;
    const fallbackToken =
      (fallbackPlatform?.provider === 'twilio'
        ? fallbackPlatform.twilio_auth_token?.trim()
        : null) || envTwilioToken;
    const sid = cfg.twilio_account_sid?.trim() || fallbackSid;
    const token = cfg.twilio_auth_token?.trim() || fallbackToken;
    const from =
      cfg.twilio_whatsapp_from?.trim() ||
      cfg.display_phone?.trim() ||
      (source === 'platform' ? envTwilioFrom : null);

    if (sid && token && from) {
      return {
        configured: true,
        provider: 'twilio',
        source,
        displayPhone: cfg.display_phone?.trim() || from,
        cloudPhoneNumberId: null,
        cloudAccessToken: null,
        cloudApiVersion: 'v21.0',
        twilioAccountSid: sid,
        twilioAuthToken: token,
        twilioWhatsappFrom: from,
        webhookUrl: null,
        webhookSecret: null,
      };
    }
    return null;
  }

  if (cfg.provider === 'webhook') {
    const fallbackSecret =
      (fallbackPlatform?.provider === 'webhook'
        ? fallbackPlatform.webhook_secret?.trim()
        : null) || envWebhookSecret;
    const url =
      cfg.webhook_url?.trim() ||
      (source === 'platform' ? envWebhookUrl : null);
    const secret = cfg.webhook_secret?.trim() || fallbackSecret || null;
    if (url && isAllowedWebhookUrl(url)) {
      return {
        configured: true,
        provider: 'webhook',
        source,
        displayPhone: cfg.display_phone?.trim() || null,
        cloudPhoneNumberId: null,
        cloudAccessToken: null,
        cloudApiVersion: 'v21.0',
        twilioAccountSid: null,
        twilioAuthToken: null,
        twilioWhatsappFrom: null,
        webhookUrl: url,
        webhookSecret: secret,
      };
    }
    return null;
  }

  return null;
}

export function resolveWhatsAppRuntimeConfig(
  schoolId?: string | null,
): ResolvedWhatsAppRuntimeConfig {
  const db = getDb();
  const platformCfg = db.platform_whatsapp_config || null;
  const schoolCfg = schoolId ? db.school_whatsapp_configs?.[schoolId] || null : null;

  if (schoolCfg) {
    const resolvedSchool = resolveGatewayObject(schoolCfg, 'school', platformCfg);
    if (resolvedSchool) return resolvedSchool;
  }

  if (platformCfg) {
    const resolvedPlatform = resolveGatewayObject(platformCfg, 'platform', null);
    if (resolvedPlatform) return resolvedPlatform;
  }

  const envCloudToken = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim() || null;
  const envCloudPhoneId = process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID?.trim() || null;
  const envCloudVersion = process.env.WHATSAPP_CLOUD_API_VERSION?.trim() || 'v21.0';
  if (envCloudToken && envCloudPhoneId) {
    return {
      configured: true,
      provider: 'meta_cloud',
      source: 'env',
      displayPhone: process.env.WHATSAPP_DISPLAY_PHONE?.trim() || null,
      cloudPhoneNumberId: envCloudPhoneId,
      cloudAccessToken: envCloudToken,
      cloudApiVersion: envCloudVersion,
      twilioAccountSid: null,
      twilioAuthToken: null,
      twilioWhatsappFrom: null,
      webhookUrl: null,
      webhookSecret: null,
    };
  }

  const envTwilioSid = process.env.TWILIO_ACCOUNT_SID?.trim() || null;
  const envTwilioToken = process.env.TWILIO_AUTH_TOKEN?.trim() || null;
  const envTwilioFrom = process.env.TWILIO_WHATSAPP_FROM?.trim() || null;
  if (envTwilioSid && envTwilioToken && envTwilioFrom) {
    return {
      configured: true,
      provider: 'twilio',
      source: 'env',
      displayPhone: envTwilioFrom,
      cloudPhoneNumberId: null,
      cloudAccessToken: null,
      cloudApiVersion: 'v21.0',
      twilioAccountSid: envTwilioSid,
      twilioAuthToken: envTwilioToken,
      twilioWhatsappFrom: envTwilioFrom,
      webhookUrl: null,
      webhookSecret: null,
    };
  }

  const envWebhookUrl = process.env.WHATSAPP_WEBHOOK_URL?.trim() || null;
  const envWebhookSecret = process.env.WHATSAPP_WEBHOOK_SECRET?.trim() || null;
  if (envWebhookUrl && isAllowedWebhookUrl(envWebhookUrl)) {
    return {
      configured: true,
      provider: 'webhook',
      source: 'env',
      displayPhone: null,
      cloudPhoneNumberId: null,
      cloudAccessToken: null,
      cloudApiVersion: 'v21.0',
      twilioAccountSid: null,
      twilioAuthToken: null,
      twilioWhatsappFrom: null,
      webhookUrl: envWebhookUrl,
      webhookSecret: envWebhookSecret,
    };
  }

  return {
    configured: false,
    provider: 'none',
    source: 'none',
    displayPhone: null,
    cloudPhoneNumberId: null,
    cloudAccessToken: null,
    cloudApiVersion: 'v21.0',
    twilioAccountSid: null,
    twilioAuthToken: null,
    twilioWhatsappFrom: null,
    webhookUrl: null,
    webhookSecret: null,
  };
}

export function formatWhatsAppProviderStatus(
  runtime: ResolvedWhatsAppRuntimeConfig,
): WhatsAppProviderStatusInfo {
  if (!runtime.configured || runtime.provider === 'none') {
    return {
      configured: false,
      provider: 'none',
      label: 'In-App WhatsApp Feed (Server Gateway Not Configured)',
      provider_label: 'In-App WhatsApp Feed (Server Gateway Not Configured)',
      source: 'none',
      display_phone: null,
    };
  }

  const baseLabel =
    runtime.provider === 'meta_cloud'
      ? 'Meta WhatsApp Cloud API'
      : runtime.provider === 'twilio'
        ? 'Twilio WhatsApp API'
        : 'WhatsApp Webhook Gateway';

  const label = runtime.displayPhone ? `${baseLabel} (${runtime.displayPhone})` : baseLabel;

  return {
    configured: true,
    provider: runtime.provider,
    label,
    provider_label: label,
    source: runtime.source,
    display_phone: runtime.displayPhone,
  };
}

export function getWhatsAppProviderStatus(schoolId?: string | null): WhatsAppProviderStatusInfo {
  return formatWhatsAppProviderStatus(resolveWhatsAppRuntimeConfig(schoolId));
}

export function validateWhatsAppGatewayInput(
  rawBody: Record<string, unknown>,
  options: {
    existing?: StoredWhatsAppGatewayConfig | null;
    platformFallback?: StoredWhatsAppGatewayConfig | null;
  } = {},
): { ok: true; config: StoredWhatsAppGatewayConfig } | { ok: false; error: string } {
  const providerRaw = String(rawBody?.provider || 'meta_cloud').trim();
  if (providerRaw !== 'meta_cloud' && providerRaw !== 'twilio' && providerRaw !== 'webhook') {
    return { ok: false, error: 'Provider must be meta_cloud, twilio, or webhook.' };
  }
  const provider: WhatsAppGatewayProvider = providerRaw;
  const existing = options.existing || null;
  const platformFallback = options.platformFallback || null;

  let displayPhone: string | null = null;
  const rawDisplayPhone = typeof rawBody?.display_phone === 'string' ? rawBody.display_phone.trim() : '';
  if (rawDisplayPhone) {
    const normalized = normalizeWhatsAppPhone(rawDisplayPhone);
    if (!normalized) {
      return {
        ok: false,
        error:
          'Display WhatsApp number must include country code (e.g. +1 555-648-3002 or +201012345678).',
      };
    }
    displayPhone = normalized;
  }

  const now = new Date().toISOString();

  if (provider === 'meta_cloud') {
    const phoneNumberId = String(rawBody?.cloud_phone_number_id || '').trim();
    if (!phoneNumberId || !/^[A-Za-z0-9_-]{4,64}$/.test(phoneNumberId)) {
      return {
        ok: false,
        error: 'Enter a valid Meta Phone Number ID (4–64 characters).',
      };
    }

    const apiVersion = String(rawBody?.cloud_api_version || 'v21.0').trim() || 'v21.0';
    if (!/^v\d+(\.\d+)?$/.test(apiVersion)) {
      return {
        ok: false,
        error: 'Meta Graph API version must look like v21.0 or v22.0.',
      };
    }

    const clearToken = rawBody?.clear_cloud_access_token === true;
    const incomingToken = typeof rawBody?.cloud_access_token === 'string' ? rawBody.cloud_access_token.trim() : '';
    const keptToken = clearToken
      ? null
      : incomingToken || existing?.cloud_access_token?.trim() || null;

    const hasInheritedToken = Boolean(
      (platformFallback?.provider === 'meta_cloud' && platformFallback.cloud_access_token?.trim()) ||
        process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim(),
    );

    if (!keptToken && !hasInheritedToken) {
      return {
        ok: false,
        error: 'Enter a Meta WhatsApp Cloud Access Token (or configure a platform/server token first).',
      };
    }

    return {
      ok: true,
      config: {
        provider: 'meta_cloud',
        display_phone: displayPhone,
        cloud_phone_number_id: phoneNumberId,
        cloud_access_token: keptToken,
        cloud_api_version: apiVersion,
        twilio_account_sid: null,
        twilio_auth_token: null,
        twilio_whatsapp_from: null,
        webhook_url: null,
        webhook_secret: null,
        updated_at: now,
      },
    };
  }

  if (provider === 'twilio') {
    const accountSid = String(rawBody?.twilio_account_sid || '').trim();
    const rawFrom = String(rawBody?.twilio_whatsapp_from || displayPhone || '').trim();
    const normalizedFrom = normalizeWhatsAppPhone(rawFrom);
    if (!normalizedFrom) {
      return {
        ok: false,
        error: 'Enter a valid Twilio WhatsApp sender number including country code.',
      };
    }

    const clearToken = rawBody?.clear_twilio_auth_token === true;
    const incomingToken = typeof rawBody?.twilio_auth_token === 'string' ? rawBody.twilio_auth_token.trim() : '';
    const keptToken = clearToken
      ? null
      : incomingToken || existing?.twilio_auth_token?.trim() || null;

    const effectiveSid =
      accountSid ||
      (platformFallback?.provider === 'twilio' ? platformFallback.twilio_account_sid?.trim() : null) ||
      process.env.TWILIO_ACCOUNT_SID?.trim() ||
      null;
    const hasEffectiveToken = Boolean(
      keptToken ||
        (platformFallback?.provider === 'twilio' ? platformFallback.twilio_auth_token?.trim() : null) ||
        process.env.TWILIO_AUTH_TOKEN?.trim(),
    );

    if (!effectiveSid || !/^[A-Za-z0-9_-]{8,64}$/.test(effectiveSid)) {
      return {
        ok: false,
        error: 'Enter a valid Twilio Account SID (or configure a platform/server Twilio SID).',
      };
    }
    if (!hasEffectiveToken) {
      return {
        ok: false,
        error: 'Enter a Twilio Auth Token (or configure a platform/server Twilio Auth Token).',
      };
    }

    return {
      ok: true,
      config: {
        provider: 'twilio',
        display_phone: displayPhone || normalizedFrom,
        cloud_phone_number_id: null,
        cloud_access_token: null,
        cloud_api_version: null,
        twilio_account_sid: accountSid || null,
        twilio_auth_token: keptToken,
        twilio_whatsapp_from: normalizedFrom,
        webhook_url: null,
        webhook_secret: null,
        updated_at: now,
      },
    };
  }

  // Webhook gateway
  const webhookUrl = String(rawBody?.webhook_url || '').trim();
  if (!webhookUrl || !isAllowedWebhookUrl(webhookUrl)) {
    return {
      ok: false,
      error: 'Enter a valid external HTTPS/HTTP webhook gateway URL.',
    };
  }
  const clearSecret = rawBody?.clear_webhook_secret === true;
  const incomingSecret = typeof rawBody?.webhook_secret === 'string' ? rawBody.webhook_secret.trim() : '';
  const keptSecret = clearSecret
    ? null
    : incomingSecret || existing?.webhook_secret?.trim() || null;

  return {
    ok: true,
    config: {
      provider: 'webhook',
      display_phone: displayPhone,
      cloud_phone_number_id: null,
      cloud_access_token: null,
      cloud_api_version: null,
      twilio_account_sid: null,
      twilio_auth_token: null,
      twilio_whatsapp_from: null,
      webhook_url: webhookUrl,
      webhook_secret: keptSecret,
      updated_at: now,
    },
  };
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
  runtime: ResolvedWhatsAppRuntimeConfig,
): Promise<{
  status: 'sent' | 'queued_no_provider' | 'failed';
  provider: WhatsAppProviderKind;
  providerMessageId?: string | null;
  errorDetail?: string | null;
}> {
  if (
    runtime.provider === 'meta_cloud' &&
    runtime.cloudAccessToken &&
    runtime.cloudPhoneNumberId
  ) {
    try {
      const res = await fetch(
        `https://graph.facebook.com/${encodeURIComponent(runtime.cloudApiVersion || 'v21.0')}/${encodeURIComponent(runtime.cloudPhoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${runtime.cloudAccessToken}`,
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

  if (
    runtime.provider === 'twilio' &&
    runtime.twilioAccountSid &&
    runtime.twilioAuthToken &&
    runtime.twilioWhatsappFrom
  ) {
    try {
      const normalizedFrom = runtime.twilioWhatsappFrom.startsWith('whatsapp:')
        ? runtime.twilioWhatsappFrom
        : `whatsapp:${runtime.twilioWhatsappFrom}`;
      const form = new URLSearchParams({
        To: `whatsapp:${toPhone}`,
        From: normalizedFrom,
        Body: message.slice(0, 1600),
      });
      const authHeader = Buffer.from(
        `${runtime.twilioAccountSid}:${runtime.twilioAuthToken}`,
        'utf8',
      ).toString('base64');
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(runtime.twilioAccountSid)}/Messages.json`,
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

  if (
    runtime.provider === 'webhook' &&
    runtime.webhookUrl &&
    isAllowedWebhookUrl(runtime.webhookUrl)
  ) {
    try {
      const res = await fetch(runtime.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(runtime.webhookSecret ? { Authorization: `Bearer ${runtime.webhookSecret}` } : {}),
        },
        body: JSON.stringify({
          id: meta.notificationId,
          to: toPhone,
          from_number: runtime.displayPhone || null,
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

function enqueueAndDispatchWhatsApp(params: WhatsAppDispatchParams): {
  createdRecords: WhatsAppNotificationRecord[];
  dispatchPromises: Promise<void>[];
} {
  const db = getDb();
  if (!Array.isArray(db.whatsapp_notifications)) {
    db.whatsapp_notifications = [];
  }
  const seenParentIds = new Set<string>();
  const queuedItems: Array<{
    rec: WhatsAppNotificationRecord;
    runtime: ResolvedWhatsAppRuntimeConfig;
  }> = [];
  const createdRecords: WhatsAppNotificationRecord[] = [];
  const dispatchPromises: Promise<void>[] = [];
  const now = new Date().toISOString();

  const headerLine = params.schoolName?.trim()
    ? `[${params.schoolName.trim()}] ${params.title}`
    : params.title;
  const fullMessage = `${headerLine}\n${params.message}`.trim();

  for (const parent of params.parents) {
    if (!parent || seenParentIds.has(parent.id)) continue;
    seenParentIds.add(parent.id);
    if (!isParentSubscribedToWhatsAppCategory(parent, params.category)) continue;

    const targetSchoolId = params.schoolId ?? params.student?.school_id ?? parent.school_id ?? null;
    if (targetSchoolId) {
      const targetSchool = db.schools.find((s) => s.id === targetSchoolId);
      if (targetSchool && targetSchool.whatsapp_enabled === false) {
        continue;
      }
    }

    const normalizedPhone = normalizeWhatsAppPhone(parent.whatsapp_phone);
    if (!normalizedPhone) continue;

    const runtime = resolveWhatsAppRuntimeConfig(targetSchoolId);
    const providerStatus = formatWhatsAppProviderStatus(runtime);

    const rec: WhatsAppNotificationRecord = {
      id: `wa-${crypto.randomUUID()}`,
      parent_id: parent.id,
      parent_name: parent.full_name,
      student_id: params.student?.id ?? null,
      student_name: params.student?.full_name ?? null,
      school_id: targetSchoolId,
      phone: normalizedPhone,
      category: params.category,
      title: params.title,
      message: fullMessage,
      status: providerStatus.configured ? 'sending' : 'queued_no_provider',
      provider: providerStatus.provider,
      provider_message_id: null,
      error_detail: null,
      created_at: now,
    };

    db.whatsapp_notifications.unshift(rec);
    createdRecords.push(rec);
    queuedItems.push({ rec, runtime });
  }

  if (db.whatsapp_notifications.length > 1000) {
    db.whatsapp_notifications.length = 1000;
  }

  if (queuedItems.length > 0) {
    saveDb();
    for (const { rec, runtime } of queuedItems) {
      params.onEvent?.('whatsapp:notification', { notification: rec }, (u) => u.id === rec.parent_id);

      if (runtime.configured) {
        const p = dispatchWhatsAppText(
          rec.phone,
          rec.message,
          {
            notificationId: rec.id,
            category: rec.category,
            title: rec.title,
            studentName: rec.student_name,
            schoolId: rec.school_id,
          },
          runtime,
        ).then((outcome) => {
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
        dispatchPromises.push(p);
      }
    }
  }

  return { createdRecords, dispatchPromises };
}

export function triggerParentWhatsAppNotifications(params: WhatsAppDispatchParams): WhatsAppNotificationRecord[] {
  const { createdRecords } = enqueueAndDispatchWhatsApp(params);
  return createdRecords;
}

export async function triggerParentWhatsAppNotificationsAndWait(
  params: WhatsAppDispatchParams,
): Promise<WhatsAppNotificationRecord[]> {
  const { createdRecords, dispatchPromises } = enqueueAndDispatchWhatsApp(params);
  if (dispatchPromises.length > 0) {
    await Promise.allSettled(dispatchPromises);
    const db = getDb();
    return createdRecords.map(
      (rec) => (db.whatsapp_notifications || []).find((n) => n.id === rec.id) || rec,
    );
  }
  return createdRecords;
}

export function findParentsForStudent(studentId: string): StoredUser[] {
  const db = getDb();
  return db.users.filter(
    (u) => u.role === 'parent' && Array.isArray(u.child_ids) && u.child_ids.includes(studentId),
  );
}
