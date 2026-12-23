import { GoogleGenAI, Type } from '@google/genai';

const NVIDIA_CHAT_COMPLETIONS_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const NVIDIA_MODELS_URL = 'https://integrate.api.nvidia.com/v1/models';
const DEFAULT_NVIDIA_MODELS = [
  'mistralai/mistral-small-24b-instruct',
  'google/gemma-2-27b-it',
  'meta/llama-3.3-70b-instruct',
  'qwen/qwen2.5-72b-instruct',
  'mistralai/mistral-nemo-12b-instruct',
];
const nvidiaModelCache = new Map<string, { models: string[]; expiresAt: number }>();

const keyCooldownUntil = new Map<string, number>();

function isCoolingDown(tag: string): boolean {
  const until = keyCooldownUntil.get(tag) || 0;
  return until > Date.now();
}

function markCooldown(tag: string, durationMs: number): void {
  keyCooldownUntil.set(tag, Date.now() + durationMs);
}

function sanitizeApiKey(raw: string): string {
  return raw
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
}

function getGeminiKeys(): string[] {
  const raw = [
    process.env.GEMINI_API_KEY || '',
    process.env.GEMINI_API_KEYS || '',
    process.env.GEMINI_API_KEY_BACKUP || '',
  ].join(',');
  return Array.from(
    new Set(
      raw
        .split(/[\n,;]+/)
        .map(sanitizeApiKey)
        .filter((k) => k.length > 0 && k !== 'MY_GEMINI_API_KEY'),
    ),
  );
}

function getNvidiaKeys(): string[] {
  const raw = [
    process.env.NVIDIA_API_KEY || '',
    process.env.NVIDIA_API_KEYS || '',
    process.env.NVIDIA_NIM_API_KEY || '',
  ].join(',');
  return Array.from(
    new Set(
      raw
        .split(/[\n,;]+/)
        .map(sanitizeApiKey)
        .filter((k) => k.length > 0 && k !== 'MY_NVIDIA_API_KEY'),
    ),
  );
}

function getNvidiaModels(preferArabic = false): string[] {
  const custom = [process.env.NVIDIA_MODEL || '', process.env.NVIDIA_FALLBACK_MODELS || '']
    .join(',')
    .split(/[\n,;]+/)
    .map((m) => m.trim())
    .filter(Boolean);
  const defaults = preferArabic
    ? [
        'qwen/qwen2.5-72b-instruct',
        'mistralai/mistral-small-24b-instruct',
        'meta/llama-3.3-70b-instruct',
        'google/gemma-2-27b-it',
        'mistralai/mistral-nemo-12b-instruct',
      ]
    : DEFAULT_NVIDIA_MODELS;
  return Array.from(new Set([...custom, ...defaults]));
}

const EXCLUDED_NVIDIA_MODEL_PATTERN =
  /embed|rerank|reward|guard|shield|moderation|safety|parse|ocr|speech|audio|whisper|tts|diffusion|flux|sdxl|stable-diffusion|vila|deplot|neva|kosmos|paligemma|fuyu|bge-|e5-|retriever|clip|bionemo|protein|alphafold|molmim|genmol|diffdock|evo2|cosmos|nv-yolov|grounding-dino|depth|segformer|nemotron-parse|llama-3\.1-8b-instruct/i;

function scoreNvidiaModel(id: string, preferArabic: boolean): number {
  const lower = id.toLowerCase();
  if (lower.includes('llama-3.1-8b-instruct')) return -100;
  let score = 0;
  if (lower.includes('instruct') || lower.includes('chat')) score += 20;
  if (lower.includes('nemotron-nano')) score += 16;
  if (lower.includes('12b') || lower.includes('14b') || lower.includes('24b') || lower.includes('27b') || lower.includes('32b')) {
    score += 18;
  } else if (lower.includes('70b') || lower.includes('72b') || lower.includes('49b')) {
    score += 12;
  }
  if (preferArabic) {
    if (lower.includes('qwen')) score += 35;
    if (lower.includes('llama-3.3') || lower.includes('llama-4')) score += 28;
    if (lower.includes('mistral')) score += 24;
    if (lower.includes('gemma')) score += 22;
    if (lower.includes('llama')) score += 14;
    if (lower.includes('deepseek')) score += 6;
  } else {
    if (lower.includes('mistral-small') || lower.includes('mistral-nemo')) score += 36;
    if (lower.includes('gemma')) score += 32;
    if (lower.includes('llama-3.3') || lower.includes('llama-4')) score += 28;
    if (lower.includes('qwen')) score += 24;
    if (lower.includes('mistral-large')) score += 20;
    if (lower.includes('llama')) score += 14;
    if (lower.includes('deepseek')) score += 6;
  }
  if (lower.startsWith('meta/') || lower.startsWith('qwen/') || lower.startsWith('mistralai/') || lower.startsWith('google/') || lower.startsWith('nvidia/')) {
    score += 6;
  }
  if (lower.includes('vision')) score -= 8;
  if (lower.includes('coder') || lower.includes('code')) score -= 12;
  if (lower.includes('r1') || lower.includes('qwq') || lower.includes('thinking') || lower.includes('nemotron-super')) {
    score -= 22; // reasoning models often spend too long thinking before JSON output
  }
  if (lower.includes('405b') || lower.includes('671b') || lower.includes('340b')) score -= 18; // very slow cold latency
  return score;
}

async function resolveActiveNvidiaModels(
  apiKey: string,
  keyTag: string,
  preferArabic: boolean,
  remainingMs: number,
): Promise<string[]> {
  const preferred = getNvidiaModels(preferArabic);
  const cached = nvidiaModelCache.get(keyTag);
  const discoverTimeout = Math.max(1200, Math.min(2000, remainingMs - 2000));

  let activeIds: string[] | null = cached && cached.expiresAt > Date.now() ? cached.models : null;
  if (!activeIds && remainingMs > 4500) {
    try {
      const res = await fetch(NVIDIA_MODELS_URL, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(discoverTimeout),
      });
      if (res.ok) {
        const payload = (await res.json()) as { data?: Array<{ id?: string }> };
        const ids = Array.isArray(payload?.data)
          ? payload.data
              .map((m) => String(m?.id || '').trim())
              .filter((id) => Boolean(id) && !EXCLUDED_NVIDIA_MODEL_PATTERN.test(id))
          : [];
        if (ids.length > 0) {
          activeIds = Array.from(new Set(ids));
          nvidiaModelCache.set(keyTag, { models: activeIds, expiresAt: Date.now() + 10 * 60_000 });
        }
      } else if (res.status === 401 || res.status === 403) {
        markCooldown(keyTag, 300_000);
        return [];
      }
    } catch {
      // Fall back to curated defaults if /v1/models lookup times out
    }
  }

  if (!activeIds || activeIds.length === 0) {
    return preferred;
  }

  const activeSet = new Set(activeIds);
  const matchingPreferred = preferred.filter((m) => activeSet.has(m));
  const discoveredRanked = activeIds
    .filter((id) => !matchingPreferred.includes(id))
    .sort((a, b) => scoreNvidiaModel(b, preferArabic) - scoreNvidiaModel(a, preferArabic))
    .slice(0, 6);

  return Array.from(new Set([...matchingPreferred, ...discoveredRanked])).slice(0, 6);
}

export function containsArabicText(text?: string | null): boolean {
  return Boolean(text && /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(text));
}

export function resolveAiLanguage(
  preferredLanguage?: string,
  ...samples: Array<string | undefined | null>
): 'ar' | 'en' {
  if (preferredLanguage === 'ar') return 'ar';
  if (samples.some((s) => containsArabicText(s))) return 'ar';
  return 'en';
}

export function hasAnyAiProviderConfigured(): boolean {
  return getGeminiKeys().length > 0 || getNvidiaKeys().length > 0;
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isAuthOrBillingError(err: unknown): boolean {
  const status = Number((err as any)?.status || (err as any)?.code || 0);
  if (status === 401 || status === 402 || status === 403) return true;
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    msg.includes('payment required') ||
    msg.includes('insufficient credit') ||
    msg.includes('billing') ||
    msg.includes('api key not valid') ||
    /\b402\b/.test(msg)
  );
}

function isQuotaOrRateLimitError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  const status = Number((err as any)?.status || (err as any)?.code || 0);
  return (
    status === 429 ||
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('too many requests') ||
    msg.includes('credit') ||
    msg.includes('exceeded')
  );
}

function isTransientHighDemandError(err: unknown): boolean {
  if (isQuotaOrRateLimitError(err)) return true;
  const msg = String((err as any)?.message || err || '').toLowerCase();
  const status = Number((err as any)?.status || (err as any)?.code || 0);
  return (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('aborted') ||
    msg.includes('fetch failed') ||
    msg.includes('econnreset') ||
    msg.includes('try again later')
  );
}

function shortErrCode(err: unknown): string {
  const status = Number((err as any)?.status || (err as any)?.code || 0);
  if (status >= 400 && status <= 599) return String(status);
  const msg = String((err as any)?.message || err || '').toLowerCase();
  if (msg.includes('timeout') || msg.includes('timed out') || msg.includes('aborted')) return 'timeout';
  if (msg.includes('not configured')) return 'nokey';
  if (msg.includes('json')) return 'badjson';
  return 'err';
}

function formatAiError(err: unknown, lang: 'ar' | 'en' = 'en', refTag = ''): Error {
  const raw = String(
    (err as any)?.message ||
      err ||
      (lang === 'ar' ? 'خدمة الذكاء الاصطناعي غير متاحة مؤقتاً.' : 'AI service temporarily unavailable.'),
  );
  let extracted = raw;
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) {
      extracted = String(parsed.error.message);
    }
  } catch {
    // Not a JSON string
  }
  const suffix = refTag ? ` (${refTag})` : '';
  const lower = extracted.toLowerCase();
  if (refTag.includes('G:402') || lower.includes('payment required') || /\b402\b/.test(lower)) {
    return new Error(
      lang === 'ar'
        ? `مفتاح الذكاء الاصطناعي الأساسي يحتاج إلى تفعيل الفوترة أو إضافة رصيد، ولم يستجب المزود الاحتياطي في الوقت المحدد.${suffix}`
        : `The primary AI key hit a billing/credit limit (HTTP 402), and the backup AI did not respond in time.${suffix}`,
    );
  }
  if (
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('503') ||
    lower.includes('429') ||
    lower.includes('410') ||
    lower.includes('has reached its end of life') ||
    lower.includes('quota') ||
    lower.includes('overloaded') ||
    lower.includes('timed out') ||
    lower.includes('aborted due to timeout') ||
    lower.includes('nvidia ') ||
    lower.includes('"type":"about:blank"') ||
    lower.includes('api key not configured')
  ) {
    return new Error(
      lang === 'ar'
        ? `خدمات الذكاء الاصطناعي غير متاحة مؤقتاً الآن. يرجى المحاولة بعد قليل.${suffix}`
        : `AI services are temporarily unavailable right now. Please try again in a moment.${suffix}`,
    );
  }
  return new Error(
    extracted.length > 180
      ? lang === 'ar'
        ? `تعذر إنشاء الرد بالذكاء الاصطناعي مؤقتاً. يرجى المحاولة مرة أخرى.${suffix}`
        : `Could not generate the AI response right now. Please try again.${suffix}`
      : `${extracted}${suffix}`,
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toJsonSchema(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  if (Array.isArray(raw)) {
    return raw.map((item) => toJsonSchema(item)) as unknown as Record<string, unknown>;
  }
  const obj = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'type' && typeof v === 'string') {
      out[k] = v.toLowerCase();
    } else if (k === 'properties' && v && typeof v === 'object') {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        props[pk] = toJsonSchema(pv);
      }
      out[k] = props;
    } else if (k === 'items') {
      out[k] = toJsonSchema(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function safeParseAiJson<T>(rawText: string): T {
  let cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned || '{}') as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
      return JSON.parse(cleaned) as T;
    }
    throw new Error('AI returned malformed JSON');
  }
}

async function generateJsonWithNvidia(
  prompt: string,
  systemInstruction: string,
  jsonSchemaInstruction: string,
  lang: 'ar' | 'en' = 'en',
  maxTokens = 900,
  deadlineMs = Date.now() + 18000,
): Promise<string> {
  const nvidiaKeys = getNvidiaKeys();
  if (nvidiaKeys.length === 0) {
    throw new Error('NVIDIA AI key not configured');
  }
  let lastErr: unknown = null;

  for (let keyIdx = 0; keyIdx < nvidiaKeys.length; keyIdx++) {
    const apiKey = nvidiaKeys[keyIdx];
    const keyTag = `nvidia:${keyIdx}`;
    if (isCoolingDown(keyTag)) continue;

    const models = await resolveActiveNvidiaModels(apiKey, keyTag, lang === 'ar', deadlineMs - Date.now());
    if (models.length === 0 || isCoolingDown(keyTag)) continue;

    for (const model of models) {
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs < 1500) break;

      const modelTag = `${keyTag}:${model}`;
      if (isCoolingDown(modelTag)) continue;

      const attemptTimeoutMs = Math.max(3000, Math.min(9500, remainingMs));
      try {
        const res = await fetch(NVIDIA_CHAT_COMPLETIONS_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0.25,
            top_p: 0.9,
            max_tokens: maxTokens,
            messages: [
              {
                role: 'system',
                content: `${systemInstruction}\n\nCRITICAL OUTPUT RULE: Respond strictly with a single valid JSON object matching this exact schema (no markdown code fences, no extra prose):\n${jsonSchemaInstruction}`,
              },
              {
                role: 'user',
                content: prompt,
              },
            ],
          }),
          signal: AbortSignal.timeout(attemptTimeoutMs),
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => res.statusText);
          console.warn(`[AI][NVIDIA] ${model} HTTP ${res.status}`);
          const err = new Error(`NVIDIA ${model} HTTP ${res.status}: ${errText}`) as Error & { status?: number };
          err.status = res.status;
          if (res.status === 429) {
            markCooldown(modelTag, 45_000);
          } else if (res.status === 404 || res.status === 410 || res.status === 400 || res.status === 422) {
            markCooldown(modelTag, 30 * 60_000);
          } else if (res.status === 401 || res.status === 402 || res.status === 403) {
            markCooldown(keyTag, 300_000);
          }
          throw err;
        }

        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = String(data?.choices?.[0]?.message?.content || '').trim();
        if (!content) {
          throw new Error(`NVIDIA ${model} returned an empty response.`);
        }
        // Validate JSON structure before accepting
        safeParseAiJson<Record<string, unknown>>(content);
        return content;
      } catch (err) {
        lastErr = err;
        const status = Number((err as any)?.status || 0);
        console.warn(
          `[AI][NVIDIA] ${model} failed (key#${keyIdx}, code=${shortErrCode(err)}): ${String((err as Error)?.message || err).slice(0, 120)}`,
        );
        if (isAuthOrBillingError(err) || status === 401 || status === 402 || status === 403) {
          markCooldown(keyTag, 300_000);
          break;
        }
        if (status === 404 || status === 410 || status === 400 || status === 422) {
          markCooldown(modelTag, 30 * 60_000);
          continue;
        }
        if (isQuotaOrRateLimitError(err)) {
          markCooldown(modelTag, 45_000);
        }
        continue;
      }
    }
  }

  throw lastErr || new Error('All NVIDIA backup AI models are temporarily unavailable.');
}

async function generateJsonMultiProvider(opts: {
  prompt: string;
  systemInstruction: string;
  geminiConfig: Record<string, unknown>;
  nvidiaSchemaDescription: string;
  preferFastFlashFirst?: boolean;
  language?: 'ar' | 'en';
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<string> {
  const lang = opts.language || 'en';
  const geminiKeys = getGeminiKeys();
  const nvidiaKeys = getNvidiaKeys();

  if (geminiKeys.length === 0 && nvidiaKeys.length === 0) {
    throw new Error('AI API key is not configured in Settings > Secrets.');
  }

  // Keep total wall-clock execution safely below reverse-proxy timeouts
  const totalBudgetMs = opts.timeoutMs ? Math.max(12000, Math.min(25000, opts.timeoutMs)) : 24000;
  const overallDeadline = Date.now() + totalBudgetMs;
  const hasBackup = nvidiaKeys.length > 0;
  const geminiDeadline = hasBackup ? Date.now() + Math.round(totalBudgetMs * 0.48) : overallDeadline;

  const jsonSchema = toJsonSchema(opts.geminiConfig?.responseSchema);
  let lastErr: unknown = null;
  let geminiRef = geminiKeys.length === 0 ? 'G:nokey' : '';
  let nvidiaRef = nvidiaKeys.length === 0 ? 'N:nokey' : '';

  // 1. Primary tier: Gemini API key(s) — Interactions API first, then standard generateContent fallback
  if (geminiKeys.length > 0) {
    const modelOrder = opts.preferFastFlashFirst
      ? [
          { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' as const, timeoutMs: 5500, delayMs: 0 },
          { model: 'gemini-3.1-flash-lite', thinkingLevel: 'minimal' as const, timeoutMs: 5000, delayMs: 50 },
          { model: 'gemini-helium', thinkingLevel: 'low' as const, timeoutMs: 5500, delayMs: 50 },
        ]
      : [
          { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' as const, timeoutMs: 5500, delayMs: 0 },
          { model: 'gemini-helium', thinkingLevel: 'low' as const, timeoutMs: 6000, delayMs: 50 },
          { model: 'gemini-3.1-flash-lite', thinkingLevel: 'minimal' as const, timeoutMs: 5000, delayMs: 50 },
        ];

    for (let keyIdx = 0; keyIdx < geminiKeys.length; keyIdx++) {
      const geminiKeyTag = `gemini:${keyIdx}`;
      if (isCoolingDown(geminiKeyTag)) {
        geminiRef = 'G:cooldown';
        continue;
      }
      if (geminiDeadline - Date.now() < 1500) break;

      const ai = createGeminiClient(geminiKeys[keyIdx]);
      let keyFailedAuthOrQuota = false;

      for (const attempt of modelOrder) {
        const remainingForGemini = geminiDeadline - Date.now();
        if (remainingForGemini < 1500) break;

        const modelTag = `${geminiKeyTag}:${attempt.model}`;
        if (isCoolingDown(modelTag)) continue;

        if (attempt.delayMs > 0) {
          await sleepMs(attempt.delayMs);
        }
        try {
          const perAttemptTimeout = Math.max(2500, Math.min(attempt.timeoutMs, remainingForGemini));
          const interaction = await ai.interactions.create(
            {
              model: attempt.model,
              input: opts.prompt,
              system_instruction: opts.systemInstruction,
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                ...(jsonSchema ? { schema: jsonSchema } : {}),
              },
              generation_config: {
                thinking_level: attempt.thinkingLevel,
              },
              store: false,
            },
            {
              timeout: perAttemptTimeout,
              maxRetries: 0,
              signal: AbortSignal.timeout(perAttemptTimeout),
            },
          );
          const text = String(interaction.output_text ?? '').trim();
          if (!text) {
            throw new Error(`Gemini ${attempt.model} returned an empty response.`);
          }
          safeParseAiJson<Record<string, unknown>>(text);
          return text;
        } catch (err) {
          lastErr = err;
          const status = Number((err as any)?.status || (err as any)?.code || 0);
          geminiRef = `G:${shortErrCode(err)}`;
          console.warn(
            `[AI][Gemini][interactions] ${attempt.model} failed (key#${keyIdx}, status=${status || 'err'}): ${String((err as Error)?.message || err).slice(0, 140)}`,
          );
          if (isAuthOrBillingError(err)) {
            markCooldown(geminiKeyTag, 300_000);
            keyFailedAuthOrQuota = true;
            break;
          }
          if (isQuotaOrRateLimitError(err)) {
            markCooldown(geminiKeyTag, 45_000);
            keyFailedAuthOrQuota = true;
            break;
          }
          if (status === 404 || status === 400) {
            markCooldown(modelTag, 300_000);
            continue;
          }
          if (isTransientHighDemandError(err) || String((err as Error)?.message || '').includes('JSON')) {
            markCooldown(modelTag, 30_000);
            continue;
          }
          continue;
        }
      }

      // Secondary Gemini transport: standard generateContent (fast fallback if interactions endpoint fails)
      if (!keyFailedAuthOrQuota && geminiDeadline - Date.now() >= 2000) {
        for (const fallbackModel of ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']) {
          const remainingForGemini = geminiDeadline - Date.now();
          if (remainingForGemini < 1500) break;
          const fbTag = `${geminiKeyTag}:gen:${fallbackModel}`;
          if (isCoolingDown(fbTag)) continue;
          try {
            const fbTimeout = Math.max(2000, Math.min(4500, remainingForGemini));
            const res = await ai.models.generateContent({
              model: fallbackModel,
              contents: opts.prompt,
              config: {
                systemInstruction: opts.systemInstruction,
                responseMimeType: 'application/json',
                ...(opts.geminiConfig?.responseSchema ? { responseSchema: opts.geminiConfig.responseSchema as any } : {}),
                abortSignal: AbortSignal.timeout(fbTimeout),
              },
            });
            const text = String(res.text ?? '').trim();
            if (!text) throw new Error(`Gemini generateContent ${fallbackModel} returned empty`);
            safeParseAiJson<Record<string, unknown>>(text);
            return text;
          } catch (fbErr) {
            lastErr = fbErr;
            const status = Number((fbErr as any)?.status || (fbErr as any)?.code || 0);
            geminiRef = `G:${shortErrCode(fbErr)}`;
            console.warn(
              `[AI][Gemini][generateContent] ${fallbackModel} failed (key#${keyIdx}, status=${status || 'err'}): ${String((fbErr as Error)?.message || fbErr).slice(0, 140)}`,
            );
            if (isAuthOrBillingError(fbErr) || isQuotaOrRateLimitError(fbErr)) {
              markCooldown(geminiKeyTag, isAuthOrBillingError(fbErr) ? 300_000 : 45_000);
              break;
            }
            markCooldown(fbTag, status === 404 ? 300_000 : 30_000);
          }
        }
      }
    }
  }

  // 2. Backup tier: NVIDIA NIM Free API Tier
  if (nvidiaKeys.length > 0 && overallDeadline - Date.now() >= 1500) {
    try {
      return await generateJsonWithNvidia(
        opts.prompt,
        opts.systemInstruction,
        opts.nvidiaSchemaDescription,
        lang,
        opts.maxTokens || 900,
        overallDeadline,
      );
    } catch (nvidiaErr) {
      lastErr = nvidiaErr;
      nvidiaRef = `N:${shortErrCode(nvidiaErr)}`;
      console.warn(`[AI][NVIDIA] backup exhausted: ${String((nvidiaErr as Error)?.message || nvidiaErr).slice(0, 140)}`);
    }
  }

  const refTag = [geminiRef, nvidiaRef].filter(Boolean).join('/');
  throw formatAiError(
    lastErr || new Error(lang === 'ar' ? 'خدمة الذكاء الاصطناعي غير متاحة مؤقتاً.' : 'AI service is temporarily unavailable.'),
    lang,
    refTag,
  );
}

export interface HintRequest {
  questionTitle: string;
  stage: string;
  subjectName?: string;
  topicName: string;
  slotPrompts?: string[];
  studentAttempt?: string;
  hintLevel: number;
  language?: 'ar' | 'en';
}

export async function generateStudentHint(req: HintRequest): Promise<{ hint: string; encouragement: string }> {
  const lang = resolveAiLanguage(
    req.language,
    req.questionTitle,
    req.subjectName,
    req.topicName,
    req.studentAttempt,
    ...(req.slotPrompts || []),
  );
  if (!hasAnyAiProviderConfigured()) {
    throw new Error(
      lang === 'ar'
        ? 'مفتاح Gemini أو NVIDIA AI غير مضبوط في الإعدادات (Settings > Secrets).'
        : 'Gemini or NVIDIA AI API key is not configured in Settings > Secrets.',
    );
  }

  const levelGuidance =
    req.hintLevel <= 1
      ? 'Give a gentle first clue that reminds the student of the core concept or rule needed without giving away the answer.'
      : req.hintLevel === 2
        ? 'Give a clearer step-by-step setup showing how to approach or start solving the problem, stopping just before the final step.'
        : 'Walk through the key reasoning closely and ask the student to complete only the final step themselves. Never write the final exact answer directly.';

  const slotPromptDetails =
    req.slotPrompts && req.slotPrompts.some(Boolean)
      ? `Sub-questions / Slots:\n${req.slotPrompts.map((p, idx) => `Slot ${idx + 1}: ${p || '(no specific sub-question)'}`).join('\n')}`
      : null;

  const langGuidance =
    lang === 'ar'
      ? 'Response Language: Write BOTH "hint" and "encouragement" strictly in clear, warm, age-appropriate Modern Standard Arabic (العربية الفصحى المبسطة). Keep JSON keys in English.'
      : 'Response Language: English.';

  const prompt = [
    `Subject: ${req.subjectName || 'School Subject'}`,
    `Topic: ${req.topicName}`,
    `Question Title: ${req.questionTitle}`,
    slotPromptDetails,
    `Stage / Level: ${req.stage}`,
    req.studentAttempt ? `Student's recent attempt: ${req.studentAttempt}` : 'Student has not submitted an attempt yet.',
    `Hint Level: ${req.hintLevel} of 3`,
    levelGuidance,
    langGuidance,
  ]
    .filter(Boolean)
    .join('\n');

  const systemInstruction =
    lang === 'ar'
      ? 'أنت معلّم ودود ومشجّع لطلاب المراحل الابتدائية والإعدادية (من 6 إلى 14 سنة) في اللغة العربية والرياضيات والعلوم واللغات والحاسب. قدّم تلميحاً موجزاً وواضحاً (جملتين إلى 3 جمل) بالعربية الفصحى المبسطة دون كشف الإجابة النهائية مباشرة. التزم بمفاتيح JSON الإنجليزية فقط بينما تكون النصوص كلها بالعربية.'
      : 'You are a warm, cheerful, encouraging tutor for Primary and Lower Secondary students (ages 6-14) across Mathematics, Science, English, Arabic, Computing, and other school subjects. Keep explanations concise (2-3 sentences), crystal clear, and positive. Never reveal the final answer directly.';

  const rawText = await generateJsonMultiProvider({
    prompt,
    systemInstruction,
    language: lang,
    geminiConfig: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          hint: {
            type: Type.STRING,
            description:
              lang === 'ar'
                ? 'تلميح واضح ومشجع باللغة العربية المبسطة يناسب المرحلة الدراسية.'
                : 'The clear, encouraging subject hint tailored to the student stage.',
          },
          encouragement: {
            type: Type.STRING,
            description:
              lang === 'ar'
                ? 'عبارة تشجيعية قصيرة ومبهجة بالعربية (أقل من 10 كلمات).'
                : 'A short cheerful motivational phrase (under 10 words).',
          },
        },
        required: ['hint', 'encouragement'],
      },
    },
    nvidiaSchemaDescription: '{ "hint": string, "encouragement": string }',
  });

  const parsed = safeParseAiJson<{ hint?: string; encouragement?: string }>(rawText);
  return {
    hint: String(
      parsed.hint ||
        (lang === 'ar'
          ? 'حاول تقسيم المسألة إلى خطوات بسيطة وتأكد من الوحدات والأرقام المستخدمة.'
          : 'Try breaking the problem down step by step and double-check your units.'),
    ),
    encouragement: String(
      parsed.encouragement ||
        (lang === 'ar' ? 'أحسنت المحاولة! استمر في التفكير!' : 'You are doing great, keep thinking it through!'),
    ),
  };
}

export interface GradeWorkRequest {
  questionTitle: string;
  stage: string;
  subjectName?: string;
  expectedAnswers?: string[];
  studentWork: string;
  maxScore: number;
  rubric?: string;
  language?: 'ar' | 'en';
}

export interface GradeWorkResult {
  score: number;
  maxScore: number;
  isCorrect: boolean;
  feedback: string;
  strengths: string;
  nextStep: string;
}

export async function gradeStudentWork(req: GradeWorkRequest): Promise<GradeWorkResult> {
  const lang = resolveAiLanguage(
    req.language,
    req.questionTitle,
    req.subjectName,
    req.studentWork,
    req.rubric,
    ...(req.expectedAnswers || []),
  );
  if (!hasAnyAiProviderConfigured()) {
    throw new Error(
      lang === 'ar'
        ? 'مفتاح Gemini أو NVIDIA AI غير مضبوط في الإعدادات (Settings > Secrets).'
        : 'Gemini or NVIDIA AI API key is not configured in Settings > Secrets.',
    );
  }

  const prompt = [
    req.subjectName ? `Subject: ${req.subjectName}` : '',
    `Task / Question: ${req.questionTitle} (${req.stage})`,
    req.expectedAnswers?.length ? `Reference accepted answers: ${req.expectedAnswers.join(', ')}` : '',
    req.rubric ? `Teacher Rubric: ${req.rubric}` : '',
    `Maximum Score: ${req.maxScore}`,
    `Student Response / Workings:\n${req.studentWork}`,
    lang === 'ar'
      ? 'Response Language: Write feedback, strengths, and nextStep strictly in clear Modern Standard Arabic (العربية الفصحى المبسطة). Keep JSON keys in English.'
      : 'Response Language: English.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const systemInstruction =
    lang === 'ar'
      ? 'أنت معلم مدرسة متعاون وعادل تقيّم خطوات الحل والإجابات الكتابية باللغة العربية أو غيرها من المواد. امنح درجات جزئية عادلة إذا كانت طريقة الحل صحيحة حتى مع خطأ بسيط. اكتب جميع حقول التقييم (feedback, strengths, nextStep) بلغة عربية واضحة ومشجعة للطلاب وأولياء الأمور، مع الإبقاء على أسماء مفاتيح JSON بالإنجليزية.'
      : 'You are a supportive, fair school teacher grading student workings, reasoning, and written explanations across subjects. Award fair partial credit when the reasoning or method is sound even if a small slip occurred. Keep feedback warm, constructive, and easy for students and parents to understand.';

  const rawText = await generateJsonMultiProvider({
    prompt,
    systemInstruction,
    language: lang,
    geminiConfig: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          score: { type: Type.NUMBER, description: 'Numeric score awarded between 0 and maxScore.' },
          maxScore: { type: Type.NUMBER, description: 'Maximum possible score.' },
          isCorrect: { type: Type.BOOLEAN, description: 'True if the student achieved full or passing mastery.' },
          feedback: {
            type: Type.STRING,
            description:
              lang === 'ar'
                ? 'تقييم إجمالي دافئ من جملتين إلى 3 جمل بالعربية.'
                : 'Warm 2-3 sentence overall feedback on the workings.',
          },
          strengths: {
            type: Type.STRING,
            description: lang === 'ar' ? 'ما أحسن الطالب فعله بالعربية.' : 'What the student did well.',
          },
          nextStep: {
            type: Type.STRING,
            description:
              lang === 'ar' ? 'خطوة عملية واحدة للتحسن بالعربية.' : 'One concrete next step to improve or consolidate.',
          },
        },
        required: ['score', 'maxScore', 'isCorrect', 'feedback', 'strengths', 'nextStep'],
      },
    },
    nvidiaSchemaDescription:
      '{ "score": number, "maxScore": number, "isCorrect": boolean, "feedback": string, "strengths": string, "nextStep": string }',
  });

  const parsed = safeParseAiJson<{
    score?: number;
    maxScore?: number;
    isCorrect?: boolean;
    feedback?: string;
    strengths?: string;
    nextStep?: string;
  }>(rawText);
  const rawScore = Number(parsed.score ?? 0);
  const clampedScore = Math.max(0, Math.min(req.maxScore, Math.round(rawScore * 2) / 2));
  return {
    score: clampedScore,
    maxScore: req.maxScore,
    isCorrect: Boolean(parsed.isCorrect),
    feedback: String(
      parsed.feedback ||
        (lang === 'ar' ? 'مجهود جميل في عرض خطوات الحل.' : 'Nice effort showing your reasoning.'),
    ),
    strengths: String(
      parsed.strengths ||
        (lang === 'ar' ? 'محاولة واضحة ومرتبة لشرح طريقة التفكير.' : 'Clear attempt at explaining your steps.'),
    ),
    nextStep: String(
      parsed.nextStep ||
        (lang === 'ar' ? 'راجع كل خطوة بعناية للتأكد من الدقة.' : 'Check every arithmetic step carefully.'),
    ),
  };
}

export interface ReportCommentRequest {
  studentName: string;
  studentGender?: 'male' | 'female' | null;
  schoolName?: string;
  accuracyPct: number | null;
  quizAvgPct: number | null;
  attendanceRate: number | null;
  questionsSolved: number;
  strongTopics: string[];
  focusTopics: string[];
  evaluationAvgPct?: number | null;
  evaluationBreakdown?: Array<{ criterion: string; avgPct: number }>;
  recentNotes?: Array<{ date: string; category: string; note: string }>;
  language?: 'ar' | 'en';
}

export async function generateReportComment(req: ReportCommentRequest): Promise<{ summary: string; parentTip: string }> {
  const noteJoined = (req.recentNotes || []).map((n) => `${n.category} ${n.note}`).join(' ');
  const lang = resolveAiLanguage(
    req.language,
    req.studentName,
    req.schoolName,
    ...req.strongTopics,
    ...req.focusTopics,
    noteJoined,
  );
  if (!hasAnyAiProviderConfigured()) {
    throw new Error(
      lang === 'ar'
        ? 'مفتاح Gemini أو NVIDIA AI غير مضبوط في الإعدادات (Settings > Secrets).'
        : 'Gemini or NVIDIA AI API key is not configured in Settings > Secrets.',
    );
  }

  const genderGuidance =
    req.studentGender === 'male'
      ? lang === 'ar'
        ? 'Student Gender (Recorded): Male (ذكر). Use strictly masculine Arabic grammar and pronouns (الطالب، هو، له، المتفوق، أبدع، يحتاج إلى).'
        : 'Student Gender (Recorded): Male. Always use he/him/his pronouns.'
      : req.studentGender === 'female'
        ? lang === 'ar'
          ? 'Student Gender (Recorded): Female (أنثى). Use strictly feminine Arabic grammar and pronouns (الطالبة، هي، لها، المتفوقة، أبدعت، تحتاج إلى).'
          : 'Student Gender (Recorded): Female. Always use she/her/hers pronouns.'
        : lang === 'ar'
          ? `Student Gender (Not recorded): Infer the student's gender carefully from their first name "${req.studentName.trim().split(/\s+/)[0] || req.studentName}". If it is clearly male (e.g., Omar, Youssef, Adam, Ali, Karim, Mohamed), use strictly masculine Arabic grammar (هو/الطالب). If clearly female (e.g., Salma, Amina, Laila, Mariam, Nourhan, Hana, Farida, Sara), use strictly feminine Arabic grammar (هي/الطالبة). If genuinely unisex/ambiguous, repeat the student's first name naturally and NEVER write awkward slashes like "الطالب/الطالبة".`
          : `Student Gender (Not recorded): Infer the student's gender carefully from their first name "${req.studentName.trim().split(/\s+/)[0] || req.studentName}" (for example Omar/Adam/Youssef -> he/him/his; Salma/Amina/Sara/Mariam -> she/her/hers). If the name is genuinely unisex or ambiguous, use the student's first name cleanly and NEVER write "he/she" or "his/her".`;

  const criteriaText =
    req.evaluationBreakdown && req.evaluationBreakdown.length > 0
      ? req.evaluationBreakdown.map((c) => `${c.criterion}: ${Math.round(c.avgPct)}%`).join('; ')
      : 'None recorded yet';
  const notesText =
    req.recentNotes && req.recentNotes.length > 0
      ? req.recentNotes
          .slice(0, 6)
          .map((n) => `[${n.date} - ${n.category}] ${n.note}`)
          .join(' | ')
      : 'None recorded yet';

  const prompt = [
    `Student: ${req.studentName}`,
    genderGuidance,
    req.schoolName ? `School: ${req.schoolName}` : '',
    `Questions Solved: ${req.questionsSolved}`,
    `Online Practice Accuracy: ${req.accuracyPct !== null ? `${Math.round(req.accuracyPct)}%` : 'No attempts yet'}`,
    `Quiz Average: ${req.quizAvgPct !== null ? `${Math.round(req.quizAvgPct)}%` : 'No quizzes recorded yet'}`,
    `Attendance Rate: ${req.attendanceRate !== null ? `${Math.round(req.attendanceRate)}%` : 'Not recorded yet'}`,
    `Behavior, Participation & Teacher Criteria Average: ${
      req.evaluationAvgPct !== null && req.evaluationAvgPct !== undefined
        ? `${Math.round(req.evaluationAvgPct)}%`
        : 'Not recorded yet'
    }`,
    `Teacher Criteria Breakdown: ${criteriaText}`,
    `Dated Teacher Notes: ${notesText}`,
    `Strong Topics: ${req.strongTopics.length ? req.strongTopics.join(', ') : 'Developing across topics'}`,
    `Areas for Growth: ${req.focusTopics.length ? req.focusTopics.join(', ') : 'None flagged yet'}`,
    lang === 'ar'
      ? 'Response Language: Write BOTH "summary" and "parentTip" strictly in warm, encouraging Modern Standard Arabic (العربية الفصحى). Keep JSON keys in English.'
      : 'Response Language: English.',
  ]
    .filter(Boolean)
    .join('\n');

  const systemInstruction =
    lang === 'ar'
      ? 'أنت تكتب تعليق تقرير مدرسي مشجع وبنّاء باللغة العربية الفصحى لأولياء الأمور والطلاب بناءً على الدرجات والحضور والسلوك وملاحظات المعلمين. انتبه بدقة لجنس الطالب/الطالبة (استخدم المذكر أو المؤنث الصحيح دائماً بدون صيغ مثل الطالب/الطالبة). اكتب الملخص في 3 إلى 4 جمل مع نصيحة عملية لولي الأمر في المنزل، مع الإبقاء على مفاتيح JSON بالإنجليزية.'
      : 'You write cheerful, insightful, constructive school report card comments for parents and students. Consider academic metrics, attendance, behavior/participation/custom teacher criteria marks, and dated teacher notes. Always match the student’s pronouns accurately (using recorded gender when given, or thoughtfully inferring from the first name; never use awkward "he/she"). Keep the summary to 3-4 sentences and include a brief home-support tip.';

  const rawText = await generateJsonMultiProvider({
    prompt,
    systemInstruction,
    language: lang,
    preferFastFlashFirst: true,
    maxTokens: 550,
    timeoutMs: 25000,
    geminiConfig: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: {
            type: Type.STRING,
            description:
              lang === 'ar'
                ? 'ملخص مخصص لتقرير الطالب باللغة العربية (3-4 جمل).'
                : '3-4 sentence personalized report card narrative.',
          },
          parentTip: {
            type: Type.STRING,
            description:
              lang === 'ar'
                ? 'نصيحة عملية قصيرة لولي الأمر في المنزل باللغة العربية (1-2 جملة).'
                : '1-2 sentence practical tip for parents at home.',
          },
        },
        required: ['summary', 'parentTip'],
      },
    },
    nvidiaSchemaDescription: '{ "summary": string, "parentTip": string }',
  });

  const parsed = safeParseAiJson<{ summary?: string; parentTip?: string }>(rawText);
  const firstName = req.studentName.trim().split(/\s+/)[0] || req.studentName;
  const arFallback =
    req.studentGender === 'female'
      ? `تحقق الطالبة ${req.studentName} تقدماً ثابتاً في الواجبات والأنشطة الصفية.`
      : req.studentGender === 'male'
        ? `يحقق الطالب ${req.studentName} تقدماً ثابتاً في الواجبات والأنشطة الصفية.`
        : `يظهر ${firstName} تقدماً ثابتاً في الواجبات والأنشطة الصفية.`;

  return {
    summary: String(
      parsed.summary ||
        (lang === 'ar'
          ? arFallback
          : `${req.studentName} is making steady progress across classwork and activities.`),
    ),
    parentTip: String(
      parsed.parentTip ||
        (lang === 'ar'
          ? 'شجّع طفلك على المراجعة الهادئة لمدة ١٠ دقائق ثلاث مرات أسبوعياً.'
          : 'Encourage 10 minutes of focused review and reading three times a week.'),
    ),
  };
}

export async function checkSemanticAnswerWithAi(req: {
  questionTitle: string;
  subjectName?: string;
  stage?: string;
  answerMode?: 'short' | 'explanation';
  answerGroups: Array<{ values: string[]; prompt?: string }>;
  submittedRaw: string;
  language?: 'ar' | 'en';
}): Promise<{ equivalent: boolean; feedback: string; unavailable?: boolean }> {
  const expectedTextSample = req.answerGroups.flatMap((g) => [g.prompt || '', ...(g.values || [])]).join(' ');
  const lang = resolveAiLanguage(
    req.language,
    req.questionTitle,
    req.subjectName,
    expectedTextSample,
    req.submittedRaw,
  );

  if (!hasAnyAiProviderConfigured()) {
    return { equivalent: false, feedback: '', unavailable: true };
  }

  let submittedList: string[] = [];
  try {
    const parsed = JSON.parse(req.submittedRaw);
    submittedList = Array.isArray(parsed) ? parsed.map((v) => String(v)) : [String(parsed)];
  } catch {
    submittedList = [req.submittedRaw];
  }

  if (req.answerGroups.length === 0 || submittedList.length === 0) {
    return { equivalent: false, feedback: '' };
  }
  if (submittedList.length !== req.answerGroups.length && req.answerGroups.length !== 1) {
    return { equivalent: false, feedback: '' };
  }

  const expectedSummary = req.answerGroups
    .map(
      (g, idx) =>
        `Slot ${idx + 1}${g.prompt?.trim() ? ` ("${g.prompt.trim()}")` : ''} reference answer(s): ${(g.values || []).join(' OR ')}`,
    )
    .join('\n');
  const studentSummary = req.answerGroups
    .map(
      (g, idx) =>
        `Slot ${idx + 1}${g.prompt?.trim() ? ` ("${g.prompt.trim()}")` : ''} student answer: ${submittedList[idx] ?? submittedList[0] ?? ''}`,
    )
    .join('\n');

  const isExplanation = req.answerMode === 'explanation';
  const arabicComparisonRules =
    'For Arabic answers: ignore differences in diacritics (تشكيل), Hamza forms (أ / إ / آ / ا), Taa Marbuta vs Haa (ة / ه), Alef Maksura vs Yaa (ى / ي), and Eastern Arabic vs Western digits (٠-٩ vs 0-9). Accept valid Arabic synonyms and equivalent paraphrasing.';
  const feedbackLangRule =
    lang === 'ar'
      ? 'Write the "feedback" string strictly in clear, warm Arabic (العربية الفصحى المبسطة).'
      : 'Write the "feedback" string in English.';

  const taskGuidance = isExplanation
    ? [
        'This is an EXPLANATION / WRITTEN-MEANING question for Primary/Lower Secondary students (ages 6-14).',
        'Judge by MEANING, not exact wording: accept the student answer (equivalent: true) if it clearly expresses the same core idea, cause/effect, or explanation as the reference answer, even using different words, simpler phrasing, synonyms, or minor spelling mistakes.',
        arabicComparisonRules,
        'Reject (equivalent: false) only if a key required idea is missing, contradicted, or factually wrong.',
        'Write a short, warm 1-sentence feedback message explaining why it is correct OR gently hinting what key idea is missing (do NOT copy the full reference answer verbatim).',
        feedbackLangRule,
      ].join(' ')
    : [
        'Determine if every student answer slot means the same final value, concept, or explanation as the accepted reference answer(s) for that slot (for example, number words like "Nine" or "تسعة" for "9", equivalent fractions/powers, equivalent wording/paraphrasing, spelling variants, or equivalent units).',
        arabicComparisonRules,
        'Be strict about wrong numbers or wrong concepts.',
        'If equivalent is true or close, write 1 short encouraging feedback sentence; otherwise keep feedback brief and helpful without revealing the exact answer.',
        feedbackLangRule,
      ].join(' ');

  const contents = [
    req.subjectName ? `Subject: ${req.subjectName}` : '',
    req.stage ? `Level: ${req.stage}` : '',
    `Question: ${req.questionTitle}`,
    expectedSummary,
    studentSummary,
    taskGuidance,
  ]
    .filter(Boolean)
    .join('\n\n');

  const systemInstruction =
    lang === 'ar'
      ? 'أنت مقيّم دقيق وعادل لإجابات الطلاب (من 6 إلى 14 سنة) في اللغة العربية والمواد المدرسية. قارن المعنى والتكافؤ الرياضي والعلمي والإملائي بدقة مع قبول التشكيل والهمزات والتاء المربوطة والمرادفات العربية الصحيحة، واكتب التغذية الراجعة بالعربية.'
      : 'You are an accurate, fair school subject answer evaluator for students aged 6-14. Compare meaning, mathematical equivalence, Arabic/English linguistic equivalence, and scientific accuracy cleanly.';

  try {
    const rawText = await generateJsonMultiProvider({
      prompt: contents,
      systemInstruction,
      preferFastFlashFirst: true,
      language: lang,
      geminiConfig: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            equivalent: { type: Type.BOOLEAN },
            feedback: { type: Type.STRING },
          },
          required: ['equivalent', 'feedback'],
        },
      },
      nvidiaSchemaDescription: '{ "equivalent": boolean, "feedback": string }',
    });

    const parsed = safeParseAiJson<{ equivalent?: boolean; feedback?: string }>(rawText);
    return {
      equivalent: Boolean(parsed.equivalent),
      feedback: String(parsed.feedback || '').trim(),
    };
  } catch {
    return { equivalent: false, feedback: '', unavailable: true };
  }
}

export interface AiExtractedScheduleSlot {
  day_of_week: string;
  start_time: string;
  end_time: string;
  subject: string;
  teacher?: string;
  room?: string;
  notes?: string;
}

export interface ScheduleExtractionRequest {
  pdfBase64?: string;
  tableText?: string;
  className: string;
  availableSubjects: Array<{ id: string; name: string }>;
  availableTeachers: Array<{ id: string; full_name: string }>;
  language?: 'ar' | 'en';
}

export async function extractScheduleSlotsWithAi(
  req: ScheduleExtractionRequest,
): Promise<AiExtractedScheduleSlot[]> {
  const lang = resolveAiLanguage(req.language, req.className, req.tableText);
  const subjectList = req.availableSubjects.map((s) => s.name).join(', ') || 'Mathematics, Science, English, Arabic';
  const teacherList = req.availableTeachers.map((t) => t.full_name).join(', ') || 'None specified';

  const systemInstruction = [
    'You are a school timetable extraction assistant.',
    'Extract EVERY class lesson slot from the provided timetable (table, grid, or PDF) in English or Arabic.',
    'Rules:',
    '1. day_of_week MUST be one of: Sunday, Monday, Tuesday, Wednesday, Thursday, Friday, Saturday. Translate Arabic days (الأحد=Sunday, الإثنين/الاثنين=Monday, الثلاثاء=Tuesday, الأربعاء=Wednesday, الخميس=Thursday, الجمعة=Friday, السبت=Saturday).',
    '2. start_time and end_time MUST be 24-hour HH:MM strings (e.g. "08:00", "13:15"). Convert 12-hour school afternoon hours (e.g. 01:00 PM or 1:00 after 12:00) to 24-hour ("13:00"). If only start_time is shown, estimate end_time as +45 minutes or up to the next period start.',
    '3. Skip empty cells and pure Break/Recess/Lunch rows unless they are a real lesson.',
    '4. Match subject names cleanly to the closest known school subject when clear, otherwise keep the concise subject name found in the file.',
    '5. Extract teacher name and room/lab if mentioned inside a cell, header, or note.',
  ].join('\n');

  const prompt = [
    `Class: ${req.className}`,
    `Known school subjects: ${subjectList}`,
    `Known school teachers: ${teacherList}`,
    req.tableText ? `Timetable content:\n${req.tableText.slice(0, 14000)}` : 'Extract the complete weekly class timetable from the attached PDF.',
  ].join('\n\n');

  const geminiSchema = {
    type: Type.OBJECT,
    properties: {
      slots: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            day_of_week: { type: Type.STRING },
            start_time: { type: Type.STRING },
            end_time: { type: Type.STRING },
            subject: { type: Type.STRING },
            teacher: { type: Type.STRING },
            room: { type: Type.STRING },
            notes: { type: Type.STRING },
          },
          required: ['day_of_week', 'start_time', 'end_time', 'subject'],
        },
      },
    },
    required: ['slots'],
  };

  let lastErr: unknown = null;

  if (req.pdfBase64) {
    const geminiKeys = getGeminiKeys();
    const modelOrder = [
      { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' as const, timeoutMs: 14000 },
      { model: 'gemini-3.1-flash-lite', thinkingLevel: 'minimal' as const, timeoutMs: 12000 },
      { model: 'gemini-helium', thinkingLevel: 'low' as const, timeoutMs: 14000 },
    ];
    const pdfJsonSchema = toJsonSchema(geminiSchema);
    for (let keyIdx = 0; keyIdx < geminiKeys.length; keyIdx++) {
      const geminiTag = `gemini:${keyIdx}`;
      if (isCoolingDown(geminiTag)) continue;
      const ai = createGeminiClient(geminiKeys[keyIdx]);
      for (const attempt of modelOrder) {
        const modelTag = `${geminiTag}:${attempt.model}`;
        if (isCoolingDown(modelTag)) continue;
        try {
          const interaction = await ai.interactions.create(
            {
              model: attempt.model,
              system_instruction: systemInstruction,
              input: [
                {
                  type: 'document',
                  mime_type: 'application/pdf',
                  data: req.pdfBase64,
                },
                {
                  type: 'text',
                  text: prompt,
                },
              ],
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                ...(pdfJsonSchema ? { schema: pdfJsonSchema } : {}),
              },
              generation_config: {
                thinking_level: attempt.thinkingLevel,
              },
              store: false,
            },
            {
              timeout: attempt.timeoutMs,
              maxRetries: 0,
              signal: AbortSignal.timeout(attempt.timeoutMs),
            },
          );
          const parsed = safeParseAiJson<{ slots?: AiExtractedScheduleSlot[] }>(interaction.output_text ?? '{}');
          if (Array.isArray(parsed.slots)) {
            return parsed.slots;
          }
        } catch (err) {
          lastErr = err;
          const status = Number((err as any)?.status || (err as any)?.code || 0);
          if (status === 401 || status === 403) {
            markCooldown(geminiTag, 300_000);
            break;
          }
          if (isQuotaOrRateLimitError(err)) {
            markCooldown(geminiTag, 45_000);
            break;
          }
          if (status === 404) {
            markCooldown(modelTag, 300_000);
          }
        }
      }
    }
  }

  if (req.tableText && req.tableText.trim().length > 0 && hasAnyAiProviderConfigured()) {
    const rawText = await generateJsonMultiProvider({
      prompt,
      systemInstruction,
      language: lang,
      maxTokens: 3500,
      timeoutMs: 25000,
      geminiConfig: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: geminiSchema,
      },
      nvidiaSchemaDescription:
        '{ "slots": [{ "day_of_week": "Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday", "start_time": "HH:MM", "end_time": "HH:MM", "subject": string, "teacher": string, "room": string, "notes": string }] }',
    });
    const parsed = safeParseAiJson<{ slots?: AiExtractedScheduleSlot[] }>(rawText);
    return Array.isArray(parsed.slots) ? parsed.slots : [];
  }

  if (lastErr) {
    throw formatAiError(lastErr, lang);
  }
  throw new Error(
    lang === 'ar'
      ? 'لاستيراد جدول بصيغة PDF، يرجى التأكد من ضبط مفتاح الذكاء الاصطناعي في Settings > Secrets أو استخدام ملف Excel.'
      : 'To extract a PDF timetable automatically, configure an AI key in Settings > Secrets or upload an Excel/CSV timetable.',
  );
}

