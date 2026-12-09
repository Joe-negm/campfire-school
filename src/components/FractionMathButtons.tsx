import React, { useState } from 'react';
import { useI18n } from '../lib/i18n';

interface FractionMathButtonsProps {
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  commaSeparatedMode?: boolean;
  compact?: boolean;
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
};

function renderTokenSuperscript(exp: string): string {
  const clean = exp.trim();
  const mapped = Array.from(clean)
    .map((ch) => SUPERSCRIPT_MAP[ch] ?? '')
    .join('');
  return mapped.length === clean.length ? mapped : '';
}

function StackedFractionSpan({
  whole,
  num,
  den,
  className = '',
}: {
  whole?: string;
  num: string;
  den: string;
  className?: string;
}) {
  return (
    <span dir="ltr" className={`math-ltr inline-flex items-center gap-1 align-middle mx-0.5 ${className}`}>
      {whole ? <span className="font-bold text-slate-900 leading-none">{whole}</span> : null}
      <span className="inline-flex flex-col items-center leading-none text-center font-bold text-slate-900">
        <span className="px-1 pb-0.5 border-b-2 border-slate-800 text-[0.82em] min-w-[1.1rem]">
          {num}
        </span>
        <span className="px-1 pt-0.5 text-[0.82em] min-w-[1.1rem]">{den}</span>
      </span>
    </span>
  );
}

function PowerIndexSpan({
  base,
  power,
  className = '',
}: {
  base: string;
  power: string;
  className?: string;
}) {
  return (
    <span dir="ltr" className={`math-ltr inline-flex items-baseline font-bold text-slate-900 mx-0.5 ${className}`}>
      <span>{base}</span>
      <sup className="text-[0.72em] font-extrabold text-indigo-700 leading-none ml-0.5 -top-1.5 relative">
        {power}
      </sup>
    </span>
  );
}

/**
 * Renders mixed numbers (`2 3/4`), stacked fractions (`3/4`), and powers/indices (`2^5`, `x^2`, `3²`)
 * inline as proper stacked fractions and raised superscript powers while ignoring URLs and ISO/calendar dates.
 */
export function MathFormattedText({ text, className = '' }: { text: string; className?: string }) {
  if (!text) return null;

  // Replace Unicode superscripts attached to a base into clean base^exp form for uniform rendering
  const unicodeNormalized = text.replace(
    /([A-Za-z0-9\)\]])([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)/g,
    (_m, base: string, sup: string) => {
      const rev: Record<string, string> = {
        '⁰': '0',
        '¹': '1',
        '²': '2',
        '³': '3',
        '⁴': '4',
        '⁵': '5',
        '⁶': '6',
        '⁷': '7',
        '⁸': '8',
        '⁹': '9',
        '⁺': '+',
        '⁻': '-',
      };
      const digits = Array.from(sup)
        .map((c) => rev[c] ?? c)
        .join('');
      return `${base}^${digits}`;
    },
  );

  // Split safely around URLs, dates (DD/MM/YYYY or MM/DD/YYYY), mixed numbers, stacked fractions, and powers
  const tokenRegex =
    /(https?:\/\/\S+)|(\b\d{1,2}\/\d{1,2}\/\d{2,4}\b)|((?:^|(?<=[\s(,=+\-×÷]))[+-]?\d+\s+\d+\/\d+(?=$|[\s).,;!?+\-×÷%]))|((?:^|(?<=[\s(,=+\-×÷]))[+-]?\d+\/\d+(?=$|[\s).,;!?+\-×÷%]))|((?:\([^()]+\)|[A-Za-z0-9]+)\^(?:\([^()]+\)|[+-]?[A-Za-z0-9]+))/g;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = tokenRegex.exec(unicodeNormalized)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(unicodeNormalized.slice(lastIndex, match.index));
    }
    const [full, urlMatch, dateMatch, mixedMatch, fracMatch, powerMatch] = match;
    keyCounter += 1;

    if (urlMatch || dateMatch) {
      nodes.push(full);
    } else if (mixedMatch) {
      const m = mixedMatch.match(/^([+-]?\d+)\s+(\d+)\/(\d+)$/);
      if (m) {
        nodes.push(<StackedFractionSpan key={`m-${keyCounter}`} whole={m[1]} num={m[2]} den={m[3]} />);
      } else {
        nodes.push(full);
      }
    } else if (fracMatch) {
      const f = fracMatch.match(/^([+-]?\d+)\/(\d+)$/);
      if (f) {
        nodes.push(<StackedFractionSpan key={`f-${keyCounter}`} num={f[1]} den={f[2]} />);
      } else {
        nodes.push(full);
      }
    } else if (powerMatch) {
      const p = powerMatch.match(/^(.+?)\^(.+)$/);
      if (p) {
        const cleanExp = p[2].replace(/^\((.+)\)$/, '$1');
        nodes.push(<PowerIndexSpan key={`p-${keyCounter}`} base={p[1]} power={cleanExp} />);
      } else {
        nodes.push(full);
      }
    } else {
      nodes.push(full);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < unicodeNormalized.length) {
    nodes.push(unicodeNormalized.slice(lastIndex));
  }

  return <span className={className}>{nodes}</span>;
}

export function FractionMathButtons({
  value,
  onChange,
  disabled = false,
  commaSeparatedMode = false,
  compact = false,
}: FractionMathButtonsProps) {
  const { t, lang } = useI18n();
  const [openTool, setOpenTool] = useState<'fraction' | 'mixed' | 'power' | null>(null);
  const [whole, setWhole] = useState('');
  const [numerator, setNumerator] = useState('');
  const [denominator, setDenominator] = useState('');
  const [baseVal, setBaseVal] = useState('');
  const [powerVal, setPowerVal] = useState('');
  const [builderError, setBuilderError] = useState<string | null>(null);

  const insertToken = (token: string) => {
    const existing = value.trim();
    if (!existing) {
      onChange(token);
      return;
    }
    if (commaSeparatedMode) {
      const separator = existing.endsWith(',') ? ' ' : ', ';
      onChange(`${existing}${separator}${token}`);
      return;
    }
    // Append cleanly if there is already part of an expression, otherwise replace
    if (/[+\-×÷*=(\s]$/.test(value)) {
      onChange(`${value}${token}`);
    } else {
      onChange(token);
    }
  };

  const handleApplyFraction = () => {
    const num = numerator.trim();
    const den = denominator.trim();
    if (!num || !den) {
      setBuilderError('Enter both top numerator and bottom denominator.');
      return;
    }
    if (den === '0') {
      setBuilderError('Denominator cannot be 0.');
      return;
    }
    insertToken(`${num}/${den}`);
    setNumerator('');
    setDenominator('');
    setBuilderError(null);
    setOpenTool(null);
  };

  const handleApplyMixed = () => {
    const w = whole.trim();
    const num = numerator.trim();
    const den = denominator.trim();
    if (!w || !num || !den) {
      setBuilderError('Enter the whole number, numerator, and denominator.');
      return;
    }
    if (den === '0') {
      setBuilderError('Denominator cannot be 0.');
      return;
    }
    insertToken(`${w} ${num}/${den}`);
    setWhole('');
    setNumerator('');
    setDenominator('');
    setBuilderError(null);
    setOpenTool(null);
  };

  const handleApplyPower = () => {
    const b = baseVal.trim();
    const p = powerVal.trim();
    if (!b || !p) {
      setBuilderError('Enter both the base and the power / index.');
      return;
    }
    const safePower = p.startsWith('-') && p.length > 1 && !p.startsWith('(') ? `(${p})` : p;
    insertToken(`${b}^${safePower}`);
    setBaseVal('');
    setPowerVal('');
    setBuilderError(null);
    setOpenTool(null);
  };

  const toggleTool = (tool: 'fraction' | 'mixed' | 'power') => {
    setBuilderError(null);
    setOpenTool((prev) => (prev === tool ? null : tool));
  };

  const hasMathNotation =
    /\d+\/\d+/.test(value) || /\^/.test(value) || /[⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(value);

  return (
    <div className={compact ? 'mt-1.5 space-y-1.5' : 'mt-2 space-y-2'}>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => toggleTool('fraction')}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-50 ${
            openTool === 'fraction'
              ? 'bg-emerald-600 text-white border-emerald-700'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-emerald-50 hover:border-emerald-300'
          }`}
          title="Write a stacked fraction (numerator above denominator)"
        >
          <span className="inline-flex flex-col items-center leading-[0.85] text-[10px] font-bold">
            <span className="border-b border-current px-0.5 pb-[1px]">a</span>
            <span className="px-0.5 pt-[1px]">b</span>
          </span>
          <span>{t('math_fraction', 'Fraction')}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => toggleTool('mixed')}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-50 ${
            openTool === 'mixed'
              ? 'bg-emerald-600 text-white border-emerald-700'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-emerald-50 hover:border-emerald-300'
          }`}
          title="Write a mixed number (whole number with stacked fraction)"
        >
          <span className="inline-flex items-center gap-0.5 font-bold text-[10px]">
            <span>w</span>
            <span className="inline-flex flex-col items-center leading-[0.85]">
              <span className="border-b border-current px-0.5 pb-[1px]">a</span>
              <span className="px-0.5 pt-[1px]">b</span>
            </span>
          </span>
          <span>{t('math_mixed', 'Mixed Number')}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => toggleTool('power')}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-50 ${
            openTool === 'power'
              ? 'bg-indigo-600 text-white border-indigo-700'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-indigo-50 hover:border-indigo-300'
          }`}
          title="Write a power / index (base raised to exponent)"
        >
          <span className="font-bold text-[11px] leading-none">
            b<sup className="text-[9px] ml-[1px]">p</sup>
          </span>
          <span>{t('math_power', 'Power (Indices)')}</span>
        </button>
      </div>

      {openTool === 'fraction' && (
        <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl flex flex-wrap items-center gap-3">
          <div dir="ltr" className="math-ltr inline-flex flex-col items-center gap-1">
            <input
              type="text"
              value={numerator}
              onChange={(e) => setNumerator(e.target.value)}
              placeholder={t('math_numerator', 'Top')}
              aria-label="Fraction numerator"
              className="w-24 px-2 py-1 text-center text-sm font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <div className="w-24 h-0.5 bg-slate-800 rounded-full" />
            <input
              type="text"
              value={denominator}
              onChange={(e) => setDenominator(e.target.value)}
              placeholder={t('math_denominator', 'Bottom')}
              aria-label="Fraction denominator"
              className="w-24 px-2 py-1 text-center text-sm font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="text-xs text-slate-600">
              {t('math_preview', 'Preview')}:{' '}
              <StackedFractionSpan num={numerator.trim() || '3'} den={denominator.trim() || '4'} />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleApplyFraction}
                className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg"
              >
                {t('math_insert_fraction', 'Insert Fraction')}
              </button>
              <button
                type="button"
                onClick={() => setOpenTool(null)}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-800"
              >
                {t('cancel', 'Cancel')}
              </button>
            </div>
            {builderError && <p className="text-xs text-rose-600 font-medium">{builderError}</p>}
          </div>
        </div>
      )}

      {openTool === 'mixed' && (
        <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl flex flex-wrap items-center gap-3">
          <div dir="ltr" className="math-ltr inline-flex items-center gap-2">
            <input
              type="text"
              value={whole}
              onChange={(e) => setWhole(e.target.value)}
              placeholder={t('math_whole', 'Whole')}
              aria-label="Mixed number whole part"
              className="w-20 px-2 py-2 text-center text-sm font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <div className="inline-flex flex-col items-center gap-1">
              <input
                type="text"
                value={numerator}
                onChange={(e) => setNumerator(e.target.value)}
                placeholder={t('math_numerator', 'Top')}
                aria-label="Mixed number numerator"
                className="w-24 px-2 py-1 text-center text-sm font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <div className="w-24 h-0.5 bg-slate-800 rounded-full" />
              <input
                type="text"
                value={denominator}
                onChange={(e) => setDenominator(e.target.value)}
                placeholder={t('math_denominator', 'Bottom')}
                aria-label="Mixed number denominator"
                className="w-24 px-2 py-1 text-center text-sm font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="text-xs text-slate-600">
              {t('math_preview', 'Preview')}:{' '}
              <StackedFractionSpan
                whole={whole.trim() || '2'}
                num={numerator.trim() || '3'}
                den={denominator.trim() || '4'}
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleApplyMixed}
                className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg"
              >
                {t('math_insert_mixed', 'Insert Mixed Number')}
              </button>
              <button
                type="button"
                onClick={() => setOpenTool(null)}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-800"
              >
                {t('cancel', 'Cancel')}
              </button>
            </div>
            {builderError && <p className="text-xs text-rose-600 font-medium">{builderError}</p>}
          </div>
        </div>
      )}

      {openTool === 'power' && (
        <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl flex flex-wrap items-center gap-3">
          <div dir="ltr" className="math-ltr inline-flex items-start gap-1.5">
            <div className="flex flex-col items-center">
              <span className="text-[10px] font-semibold text-slate-500 uppercase mb-0.5">{t('math_base', 'Base')}</span>
              <input
                type="text"
                value={baseVal}
                onChange={(e) => setBaseVal(e.target.value)}
                placeholder="e.g. 2"
                aria-label="Power base"
                className="w-20 px-2 py-1.5 text-center text-sm font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="flex flex-col items-center -mt-2">
              <span className="text-[10px] font-semibold text-indigo-700 uppercase mb-0.5">{t('math_exponent', 'Power')}</span>
              <input
                type="text"
                value={powerVal}
                onChange={(e) => setPowerVal(e.target.value)}
                placeholder="e.g. 5"
                aria-label="Power exponent"
                className="w-16 px-2 py-1 text-center text-xs font-bold bg-white border border-indigo-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="text-xs text-slate-600 flex items-center gap-2">
              <span>
                {t('math_preview', 'Preview')}:{' '}
                <PowerIndexSpan base={baseVal.trim() || '2'} power={powerVal.trim() || '5'} />
                {renderTokenSuperscript(powerVal.trim() || '5') ? (
                  <span dir="ltr" className="text-[11px] text-slate-400 ms-1">
                    ({baseVal.trim() || '2'}
                    {renderTokenSuperscript(powerVal.trim() || '5')})
                  </span>
                ) : null}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {['2', '3', '4', '5'].map((quickExp) => (
                <button
                  key={quickExp}
                  type="button"
                  onClick={() => setPowerVal(quickExp)}
                  className="px-2 py-0.5 text-[11px] font-bold bg-white border border-indigo-200 rounded text-indigo-700 hover:bg-indigo-100"
                >
                  ^{quickExp}
                </button>
              ))}
              <button
                type="button"
                onClick={handleApplyPower}
                className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg ms-1"
              >
                {t('math_insert_power', 'Insert Power')}
              </button>
              <button
                type="button"
                onClick={() => setOpenTool(null)}
                className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-800"
              >
                {t('cancel', 'Cancel')}
              </button>
            </div>
            {builderError && <p className="text-xs text-rose-600 font-medium">{builderError}</p>}
          </div>
        </div>
      )}

      {hasMathNotation && (
        <div className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-500">
            {lang === 'ar' ? 'معاينة رياضية:' : 'Math View:'}
          </span>
          <MathFormattedText text={value} className="text-sm font-semibold text-slate-900 math-ltr" />
        </div>
      )}
    </div>
  );
}
