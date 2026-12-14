export type CurriculumSystemId = 'ig' | 'year_1_12' | 'american' | 'national';

export type YearGroupPresetId =
  | 'ig_y1_6'
  | 'y1_12'
  | 'american_grade'
  | 'american_stage'
  | 'national_highschool'
  | 'national_bachelor';

export type AmericanStyle = 'grade' | 'stage';
export type NationalSecondaryStyle = 'highschool' | 'bachelor';

export interface YearGroupPresetDefinition {
  id: YearGroupPresetId;
  system: CurriculumSystemId;
  names: string[];
  labelEn: string;
  labelAr: string;
  shortEn: string;
  shortAr: string;
  summaryEn: string;
  summaryAr: string;
}

const range = (count: number, prefix: string): string[] =>
  Array.from({ length: count }, (_, idx) => `${prefix} ${idx + 1}`);

export const YEAR_GROUP_PRESETS: Record<YearGroupPresetId, YearGroupPresetDefinition> = {
  ig_y1_6: {
    id: 'ig_y1_6',
    system: 'ig',
    names: range(6, 'Year'),
    labelEn: 'IG (Year 1 – Year 6)',
    labelAr: 'نظام IG (Year 1 – Year 6)',
    shortEn: 'IG · Year 1–6',
    shortAr: 'IG · Year 1–6',
    summaryEn: 'Year 1, Year 2, Year 3, Year 4, Year 5, Year 6',
    summaryAr: 'Year 1 إلى Year 6 (6 صفوف)',
  },
  y1_12: {
    id: 'y1_12',
    system: 'year_1_12',
    names: range(12, 'Year'),
    labelEn: 'Year 1 – Year 12',
    labelAr: 'الصفوف Year 1 – Year 12',
    shortEn: 'Year 1–12',
    shortAr: 'Year 1–12',
    summaryEn: 'Year 1 through Year 12 (12 year groups)',
    summaryAr: 'Year 1 إلى Year 12 (12 صفاً دراسياً)',
  },
  american_grade: {
    id: 'american_grade',
    system: 'american',
    names: range(12, 'Grade'),
    labelEn: 'American — Grade (Grade 1 – Grade 12)',
    labelAr: 'النظام الأمريكي — Grade (Grade 1 – Grade 12)',
    shortEn: 'American · Grade 1–12',
    shortAr: 'أمريكي · Grade 1–12',
    summaryEn: 'Grade 1 through Grade 12 (12 grades)',
    summaryAr: 'Grade 1 إلى Grade 12 (12 صفاً)',
  },
  american_stage: {
    id: 'american_stage',
    system: 'american',
    names: range(12, 'Stage'),
    labelEn: 'American — Stage (Stage 1 – Stage 12)',
    labelAr: 'النظام الأمريكي — Stage (Stage 1 – Stage 12)',
    shortEn: 'American · Stage 1–12',
    shortAr: 'أمريكي · Stage 1–12',
    summaryEn: 'Stage 1 through Stage 12 (12 stages)',
    summaryAr: 'Stage 1 إلى Stage 12 (12 مرحلة)',
  },
  national_highschool: {
    id: 'national_highschool',
    system: 'national',
    names: [
      ...range(6, 'Primary'),
      ...range(3, 'Middle'),
      ...range(3, 'High-school'),
    ],
    labelEn: 'National (Primary 1–6, Middle 1–3, High-school 1–3)',
    labelAr: 'النظام القومي (Primary 1–6، Middle 1–3، High-school 1–3)',
    shortEn: 'National · High-school',
    shortAr: 'قومي · High-school',
    summaryEn: 'Primary 1–6 · Middle 1–3 · High-school 1–3',
    summaryAr: 'Primary 1–6 · Middle 1–3 · High-school 1–3',
  },
  national_bachelor: {
    id: 'national_bachelor',
    system: 'national',
    names: [
      ...range(6, 'Primary'),
      ...range(3, 'Middle'),
      ...range(3, 'Bachelor'),
    ],
    labelEn: 'National (Primary 1–6, Middle 1–3, Bachelor 1–3)',
    labelAr: 'النظام القومي (Primary 1–6، Middle 1–3، Bachelor 1–3)',
    shortEn: 'National · Bachelor',
    shortAr: 'قومي · Bachelor',
    summaryEn: 'Primary 1–6 · Middle 1–3 · Bachelor 1–3',
    summaryAr: 'Primary 1–6 · Middle 1–3 · Bachelor 1–3',
  },
};

export const YEAR_GROUP_PRESET_LIST: YearGroupPresetDefinition[] = Object.values(YEAR_GROUP_PRESETS);

export function isValidYearGroupPresetId(value: unknown): value is YearGroupPresetId {
  return typeof value === 'string' && value in YEAR_GROUP_PRESETS;
}

export function resolveYearGroupPresetId(params: {
  preset?: unknown;
  system?: unknown;
  americanStyle?: unknown;
  nationalSecondaryStyle?: unknown;
}): YearGroupPresetId | null {
  if (isValidYearGroupPresetId(params.preset)) {
    return params.preset;
  }
  const sys = typeof params.system === 'string' ? params.system.trim().toLowerCase() : '';
  if (sys === 'ig') return 'ig_y1_6';
  if (sys === 'year_1_12' || sys === 'k12' || sys === 'years') return 'y1_12';
  if (sys === 'american') {
    const style = typeof params.americanStyle === 'string' ? params.americanStyle.trim().toLowerCase() : 'grade';
    return style === 'stage' ? 'american_stage' : 'american_grade';
  }
  if (sys === 'national') {
    const sec =
      typeof params.nationalSecondaryStyle === 'string'
        ? params.nationalSecondaryStyle.trim().toLowerCase()
        : 'highschool';
    return sec === 'bachelor' ? 'national_bachelor' : 'national_highschool';
  }
  return null;
}

export function decomposeYearGroupPresetId(presetId: YearGroupPresetId): {
  system: CurriculumSystemId;
  americanStyle: AmericanStyle;
  nationalSecondaryStyle: NationalSecondaryStyle;
} {
  switch (presetId) {
    case 'ig_y1_6':
      return { system: 'ig', americanStyle: 'grade', nationalSecondaryStyle: 'highschool' };
    case 'american_grade':
      return { system: 'american', americanStyle: 'grade', nationalSecondaryStyle: 'highschool' };
    case 'american_stage':
      return { system: 'american', americanStyle: 'stage', nationalSecondaryStyle: 'highschool' };
    case 'national_highschool':
      return { system: 'national', americanStyle: 'grade', nationalSecondaryStyle: 'highschool' };
    case 'national_bachelor':
      return { system: 'national', americanStyle: 'grade', nationalSecondaryStyle: 'bachelor' };
    case 'y1_12':
    default:
      return { system: 'year_1_12', americanStyle: 'grade', nationalSecondaryStyle: 'highschool' };
  }
}

export function inferYearGroupPresetFromNames(names: string[]): YearGroupPresetId | null {
  const normalized = names.map((n) => n.trim().toLowerCase()).filter(Boolean);
  if (normalized.length === 0) return null;
  for (const preset of YEAR_GROUP_PRESET_LIST) {
    if (preset.names.length !== normalized.length) continue;
    const expected = preset.names.map((n) => n.toLowerCase());
    if (expected.every((v, idx) => v === normalized[idx])) {
      return preset.id;
    }
  }
  return null;
}

export function extractYearGroupLevel(rawName?: string | null): number | null {
  if (!rawName) return null;
  const clean = rawName.trim();
  if (!clean) return null;

  let m = /^(?:year|grade|stage|primary stage|lower secondary stage|upper secondary stage)\s*(\d{1,2})$/i.exec(clean);
  if (m) {
    const n = Number(m[1]);
    return n >= 1 && n <= 12 ? n : null;
  }

  m = /^primary\s*(\d{1,2})$/i.exec(clean);
  if (m) {
    const n = Number(m[1]);
    return n >= 1 && n <= 6 ? n : null;
  }

  m = /^middle\s*(\d{1,2})$/i.exec(clean);
  if (m) {
    const n = Number(m[1]);
    return n >= 1 && n <= 3 ? 6 + n : null;
  }

  m = /^(?:high[- ]?school|bachelor)\s*(\d{1,2})$/i.exec(clean);
  if (m) {
    const n = Number(m[1]);
    return n >= 1 && n <= 3 ? 9 + n : null;
  }

  return null;
}

export function mapYearGroupNameForPreset(
  rawName: string | null | undefined,
  targetPresetId: YearGroupPresetId,
): string | null {
  if (!rawName) return null;
  const preset = YEAR_GROUP_PRESETS[targetPresetId];
  const level = extractYearGroupLevel(rawName);
  if (level && level >= 1 && level <= preset.names.length) {
    return preset.names[level - 1];
  }
  const exact = preset.names.find((n) => n.toLowerCase() === rawName.trim().toLowerCase());
  return exact || null;
}
