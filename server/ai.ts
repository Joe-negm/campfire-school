import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const NVIDIA_CHAT_COMPLETIONS_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const DEFAULT_NVIDIA_MODELS = [
  'meta/llama-3.3-70b-instruct',
  'qwen/qwen2.5-72b-instruct',
  'meta/llama-3.1-8b-instruct',
];

const keyCooldownUntil = new Map<string, number>();

function isCoolingDown(tag: string): boolean {
  const until = keyCooldownUntil.get(tag) || 0;
  return until > Date.now();
}

function markCooldown(tag: string, durationMs: number): void {
  keyCooldownUntil.set(tag, Date.now() + durationMs);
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
        .map((k) => k.trim())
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
        .map((k) => k.trim())
        .filter((k) => k.length > 0 && k !== 'MY_NVIDIA_API_KEY'),
    ),
  );
}

function getNvidiaModels(): string[] {
  const custom = [process.env.NVIDIA_MODEL || '', process.env.NVIDIA_FALLBACK_MODELS || '']
    .join(',')
    .split(/[\n,;]+/)
    .map((m) => m.trim())
    .filter(Boolean);
  return Array.from(new Set([...custom, ...DEFAULT_NVIDIA_MODELS]));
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

function formatAiError(err: unknown): Error {
  const raw = String((err as any)?.message || err || 'AI service temporarily unavailable.');
  let extracted = raw;
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) {
      extracted = String(parsed.error.message);
    }
  } catch {
    // Not a JSON string
  }
  const lower = extracted.toLowerCase();
  if (
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('503') ||
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('overloaded') ||
    lower.includes('timed out')
  ) {
    return new Error('AI services are temporarily busy right now. Please wait 15 seconds and click again.');
  }
  return new Error(extracted);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeParseAiJson<T>(rawText: string): T {
  let cleaned = rawText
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
): Promise<string> {
  const nvidiaKeys = getNvidiaKeys();
  if (nvidiaKeys.length === 0) {
    throw new Error('NVIDIA AI key not configured');
  }
  const models = getNvidiaModels();
  let lastErr: unknown = null;

  for (let keyIdx = 0; keyIdx < nvidiaKeys.length; keyIdx++) {
    const apiKey = nvidiaKeys[keyIdx];
    const keyTag = `nvidia:${keyIdx}`;
    if (isCoolingDown(keyTag)) continue;

    for (const model of models) {
      const modelTag = `${keyTag}:${model}`;
      if (isCoolingDown(modelTag)) continue;

      try {
        const res = await fetch(NVIDIA_CHAT_COMPLETIONS_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0.2,
            top_p: 0.9,
            max_tokens: 900,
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
          signal: AbortSignal.timeout(15000),
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => res.statusText);
          const err = new Error(`NVIDIA ${model} HTTP ${res.status}: ${errText}`) as Error & { status?: number };
          err.status = res.status;
          if (res.status === 429) {
            markCooldown(modelTag, 45_000);
          } else if (res.status === 401 || res.status === 403) {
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
        if (isQuotaOrRateLimitError(err)) {
          markCooldown(modelTag, 45_000);
        }
        if (!isTransientHighDemandError(err) && !String((err as Error)?.message || '').includes('JSON')) {
          // Try next model/key even on model-specific errors before giving up
          continue;
        }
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
}): Promise<string> {
  const geminiKeys = getGeminiKeys();
  const nvidiaKeys = getNvidiaKeys();

  if (geminiKeys.length === 0 && nvidiaKeys.length === 0) {
    throw new Error('AI API key is not configured in Settings > Secrets.');
  }

  let lastErr: unknown = null;

  // 1. Primary tier: Gemini API key(s)
  if (geminiKeys.length > 0) {
    const modelOrder = opts.preferFastFlashFirst
      ? [
          { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 11000, delayMs: 0 },
          { model: 'gemini-4-hydrogen', useLowThinking: true, timeoutMs: 13000, delayMs: 300 },
        ]
      : [
          { model: 'gemini-4-hydrogen', useLowThinking: true, timeoutMs: 13000, delayMs: 0 },
          { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 13000, delayMs: 350 },
        ];

    for (let keyIdx = 0; keyIdx < geminiKeys.length; keyIdx++) {
      const geminiTag = `gemini:${keyIdx}`;
      if (isCoolingDown(geminiTag)) continue;

      const ai = createGeminiClient(geminiKeys[keyIdx]);
      for (const attempt of modelOrder) {
        if (attempt.delayMs > 0) {
          await sleepMs(attempt.delayMs);
        }
        try {
          const attemptConfig = attempt.useLowThinking
            ? { ...opts.geminiConfig, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : opts.geminiConfig;
          const response = await Promise.race([
            ai.models.generateContent({
              model: attempt.model,
              contents: opts.prompt,
              config: attemptConfig,
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('AI request timed out')), attempt.timeoutMs),
            ),
          ]);
          const text = (response.text ?? '{}').trim();
          safeParseAiJson<Record<string, unknown>>(text);
          return text;
        } catch (err) {
          lastErr = err;
          if (isQuotaOrRateLimitError(err)) {
            markCooldown(geminiTag, 45_000);
            break; // Immediately switch to next key or NVIDIA backup
          }
          if (!isTransientHighDemandError(err) && !String((err as Error)?.message || '').includes('JSON')) {
            // Try NVIDIA backup on unexpected error if NVIDIA is configured
            break;
          }
        }
      }
    }
  }

  // 2. Backup tier: NVIDIA NIM Free API Tier
  if (nvidiaKeys.length > 0) {
    try {
      return await generateJsonWithNvidia(opts.prompt, opts.systemInstruction, opts.nvidiaSchemaDescription);
    } catch (nvidiaErr) {
      lastErr = nvidiaErr;
    }
  }

  throw formatAiError(lastErr || new Error('AI service is temporarily unavailable.'));
}

export interface HintRequest {
  questionTitle: string;
  stage: string;
  subjectName?: string;
  topicName: string;
  slotPrompts?: string[];
  studentAttempt?: string;
  hintLevel: number;
}

export async function generateStudentHint(req: HintRequest): Promise<{ hint: string; encouragement: string }> {
  if (!hasAnyAiProviderConfigured()) {
    throw new Error('Gemini or NVIDIA AI API key is not configured in Settings > Secrets.');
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

  const prompt = [
    `Subject: ${req.subjectName || 'School Subject'}`,
    `Topic: ${req.topicName}`,
    `Question Title: ${req.questionTitle}`,
    slotPromptDetails,
    `Stage / Level: ${req.stage}`,
    req.studentAttempt ? `Student's recent attempt: ${req.studentAttempt}` : 'Student has not submitted an attempt yet.',
    `Hint Level: ${req.hintLevel} of 3`,
    levelGuidance,
  ]
    .filter(Boolean)
    .join('\n');

  const systemInstruction =
    'You are a warm, cheerful, encouraging tutor for Primary and Lower Secondary students (ages 6-14) across Mathematics, Science, English, Computing, and other school subjects. Keep explanations concise (2-3 sentences), crystal clear, and positive. Never reveal the final answer directly.';

  const rawText = await generateJsonMultiProvider({
    prompt,
    systemInstruction,
    geminiConfig: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          hint: {
            type: Type.STRING,
            description: 'The clear, encouraging subject hint tailored to the student stage.',
          },
          encouragement: {
            type: Type.STRING,
            description: 'A short cheerful motivational phrase (under 10 words).',
          },
        },
        required: ['hint', 'encouragement'],
      },
    },
    nvidiaSchemaDescription: '{ "hint": string, "encouragement": string }',
  });

  const parsed = safeParseAiJson<{ hint?: string; encouragement?: string }>(rawText);
  return {
    hint: String(parsed.hint || 'Try breaking the problem down step by step and double-check your units.'),
    encouragement: String(parsed.encouragement || 'You are doing great, keep thinking it through!'),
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
  if (!hasAnyAiProviderConfigured()) {
    throw new Error('Gemini or NVIDIA AI API key is not configured in Settings > Secrets.');
  }

  const prompt = [
    req.subjectName ? `Subject: ${req.subjectName}` : '',
    `Task / Question: ${req.questionTitle} (${req.stage})`,
    req.expectedAnswers?.length ? `Reference accepted answers: ${req.expectedAnswers.join(', ')}` : '',
    req.rubric ? `Teacher Rubric: ${req.rubric}` : '',
    `Maximum Score: ${req.maxScore}`,
    `Student Response / Workings:\n${req.studentWork}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const systemInstruction =
    'You are a supportive, fair school teacher grading student workings, reasoning, and written explanations across subjects. Award fair partial credit when the reasoning or method is sound even if a small slip occurred. Keep feedback warm, constructive, and easy for students and parents to understand.';

  const rawText = await generateJsonMultiProvider({
    prompt,
    systemInstruction,
    geminiConfig: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          score: { type: Type.NUMBER, description: 'Numeric score awarded between 0 and maxScore.' },
          maxScore: { type: Type.NUMBER, description: 'Maximum possible score.' },
          isCorrect: { type: Type.BOOLEAN, description: 'True if the student achieved full or passing mastery.' },
          feedback: { type: Type.STRING, description: 'Warm 2-3 sentence overall feedback on the workings.' },
          strengths: { type: Type.STRING, description: 'What the student did well.' },
          nextStep: { type: Type.STRING, description: 'One concrete next step to improve or consolidate.' },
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
    feedback: String(parsed.feedback || 'Nice effort showing your reasoning.'),
    strengths: String(parsed.strengths || 'Clear attempt at explaining your steps.'),
    nextStep: String(parsed.nextStep || 'Check every arithmetic step carefully.'),
  };
}

export interface ReportCommentRequest {
  studentName: string;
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
}

export async function generateReportComment(req: ReportCommentRequest): Promise<{ summary: string; parentTip: string }> {
  if (!hasAnyAiProviderConfigured()) {
    throw new Error('Gemini or NVIDIA AI API key is not configured in Settings > Secrets.');
  }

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
  ]
    .filter(Boolean)
    .join('\n');

  const systemInstruction =
    'You write cheerful, insightful, constructive school report card comments for parents and students. Consider academic metrics, attendance, behavior/participation/custom teacher criteria marks, and dated teacher notes. Keep the summary to 3-4 sentences and include a brief home-support tip.';

  const rawText = await generateJsonMultiProvider({
    prompt,
    systemInstruction,
    geminiConfig: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING, description: '3-4 sentence personalized report card narrative.' },
          parentTip: { type: Type.STRING, description: '1-2 sentence practical tip for parents at home.' },
        },
        required: ['summary', 'parentTip'],
      },
    },
    nvidiaSchemaDescription: '{ "summary": string, "parentTip": string }',
  });

  const parsed = safeParseAiJson<{ summary?: string; parentTip?: string }>(rawText);
  return {
    summary: String(parsed.summary || `${req.studentName} is making steady progress across classwork and activities.`),
    parentTip: String(parsed.parentTip || 'Encourage 10 minutes of focused review and reading three times a week.'),
  };
}

export async function checkSemanticAnswerWithAi(req: {
  questionTitle: string;
  subjectName?: string;
  stage?: string;
  answerMode?: 'short' | 'explanation';
  answerGroups: Array<{ values: string[]; prompt?: string }>;
  submittedRaw: string;
}): Promise<{ equivalent: boolean; feedback: string; unavailable?: boolean }> {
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
  const taskGuidance = isExplanation
    ? [
        'This is an EXPLANATION / WRITTEN-MEANING question for Primary/Lower Secondary students (ages 6-14).',
        'Judge by MEANING, not exact wording: accept the student answer (equivalent: true) if it clearly expresses the same core idea, cause/effect, or explanation as the reference answer, even using different words, simpler phrasing, synonyms, or minor spelling mistakes.',
        'Reject (equivalent: false) only if a key required idea is missing, contradicted, or factually wrong.',
        'Write a short, warm 1-sentence feedback message explaining why it is correct OR gently hinting what key idea is missing (do NOT copy the full reference answer verbatim).',
      ].join(' ')
    : [
        'Determine if every student answer slot means the same final value, concept, or explanation as the accepted reference answer(s) for that slot (for example, number words like "Nine" for "9", equivalent fractions/powers, equivalent wording/paraphrasing, spelling variants, or equivalent units).',
        'Be strict about wrong numbers or wrong concepts.',
        'If equivalent is true or close, write 1 short encouraging feedback sentence; otherwise keep feedback brief and helpful without revealing the exact answer.',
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
    'You are an accurate, fair school subject answer evaluator for students aged 6-14. Compare meaning, mathematical equivalence, and scientific accuracy cleanly.';

  try {
    const rawText = await generateJsonMultiProvider({
      prompt: contents,
      systemInstruction,
      preferFastFlashFirst: true,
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
