import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isTransientHighDemandError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  const status = Number((err as any)?.status || (err as any)?.code || 0);
  return (
    status === 503 ||
    status === 429 ||
    status === 504 ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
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
    lower.includes('overloaded') ||
    lower.includes('timed out')
  ) {
    return new Error('Google AI is temporarily busy right now. Please wait 15 seconds and click again.');
  }
  return new Error(extracted);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateJsonWithRetry(
  ai: GoogleGenAI,
  contents: string,
  config: Record<string, unknown>,
): Promise<string> {
  const attempts: Array<{ model: string; useLowThinking: boolean; timeoutMs: number; delayMs: number }> = [
    { model: 'gemini-4-hydrogen', useLowThinking: true, timeoutMs: 14000, delayMs: 0 },
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 14000, delayMs: 450 },
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 16000, delayMs: 1200 + Math.floor(Math.random() * 400) },
  ];

  let lastErr: unknown = null;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleepMs(attempt.delayMs);
    }
    try {
      const attemptConfig = attempt.useLowThinking
        ? { ...config, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : config;
      const response = await Promise.race([
        ai.models.generateContent({
          model: attempt.model,
          contents,
          config: attemptConfig,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('AI request timed out')), attempt.timeoutMs),
        ),
      ]);
      return (response.text ?? '{}').trim();
    } catch (err) {
      lastErr = err;
      if (!isTransientHighDemandError(err)) {
        throw formatAiError(err);
      }
    }
  }

  throw formatAiError(lastErr);
}

function safeParseAiJson<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned || '{}') as T;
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
  const ai = getAiClient();
  if (!ai) {
    throw new Error('Gemini API key is not configured in Settings > Secrets.');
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

  const rawText = await generateJsonWithRetry(ai, prompt, {
    systemInstruction:
      'You are a warm, cheerful, encouraging tutor for Primary and Lower Secondary students (ages 6-14) across Mathematics, Science, English, Computing, and other school subjects. Keep explanations concise (2-3 sentences), crystal clear, and positive. Never reveal the final answer directly.',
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
  const ai = getAiClient();
  if (!ai) {
    throw new Error('Gemini API key is not configured in Settings > Secrets.');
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

  const rawText = await generateJsonWithRetry(ai, prompt, {
    systemInstruction:
      'You are a supportive, fair school teacher grading student workings, reasoning, and written explanations across subjects. Award fair partial credit when the reasoning or method is sound even if a small slip occurred. Keep feedback warm, constructive, and easy for students and parents to understand.',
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
  const ai = getAiClient();
  if (!ai) {
    throw new Error('Gemini API key is not configured in Settings > Secrets.');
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

  const rawText = await generateJsonWithRetry(ai, prompt, {
    systemInstruction:
      'You write cheerful, insightful, constructive school report card comments for parents and students. Consider academic metrics, attendance, behavior/participation/custom teacher criteria marks, and dated teacher notes. Keep the summary to 3-4 sentences and include a brief home-support tip.',
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING, description: '3-4 sentence personalized report card narrative.' },
        parentTip: { type: Type.STRING, description: '1-2 sentence practical tip for parents at home.' },
      },
      required: ['summary', 'parentTip'],
    },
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
  const ai = getAiClient();
  if (!ai) {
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
        'Determine if every student answer slot means the same final value, concept, or explanation as the accepted reference answer(s) for that slot (for example, number words like "Nine" for "9", equivalent wording/paraphrasing, spelling variants, or equivalent units).',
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

  const attempts: Array<{ model: string; useLowThinking: boolean; timeoutMs: number; delayMs: number }> = [
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 11000, delayMs: 0 },
    { model: 'gemini-4-hydrogen', useLowThinking: true, timeoutMs: 12000, delayMs: 350 },
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, timeoutMs: 13000, delayMs: 900 },
  ];

  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleepMs(attempt.delayMs);
    }
    try {
      const config: Record<string, unknown> = {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            equivalent: { type: Type.BOOLEAN },
            feedback: { type: Type.STRING },
          },
          required: ['equivalent', 'feedback'],
        },
        ...(attempt.useLowThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
      };
      const response = await Promise.race([
        ai.models.generateContent({
          model: attempt.model,
          contents,
          config,
        }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), attempt.timeoutMs)),
      ]);
      const parsed = safeParseAiJson<{ equivalent?: boolean; feedback?: string }>((response.text ?? '{}').trim());
      return {
        equivalent: Boolean(parsed.equivalent),
        feedback: String(parsed.feedback || '').trim(),
      };
    } catch (err) {
      if (!isTransientHighDemandError(err)) {
        // Non-transient parsing or validation failure: try fallback once then bail
        continue;
      }
    }
  }

  return { equivalent: false, feedback: '', unavailable: true };
}
