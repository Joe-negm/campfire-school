import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import type { MatchPair } from '../types';

export function parseMatchAnswerMap(rawValue: string | undefined | null): Record<string, string> {
  if (!rawValue) return {};
  try {
    const parsed = JSON.parse(rawValue);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        const val = String(v ?? '').trim();
        if (k && val) out[k] = val;
      }
      return out;
    }
  } catch {
    // Fallback if serialized as "Left -> Right; Left2 -> Right2"
    const out: Record<string, string> = {};
    for (const seg of rawValue.split(';')) {
      const idx = seg.indexOf('->');
      if (idx > 0) {
        const l = seg.slice(0, idx).trim();
        const r = seg.slice(idx + 2).trim();
        if (l && r && r !== '—') out[l] = r;
      }
    }
    return out;
  }
  return {};
}

export function isMatchAnswerComplete(leftItems: string[] | undefined, rawValue: string | undefined | null): boolean {
  if (!leftItems || leftItems.length === 0) return false;
  const map = parseMatchAnswerMap(rawValue);
  return leftItems.every((l) => Boolean(map[l]?.trim()));
}

interface MatchPairsEditorProps {
  pairs: MatchPair[];
  onChange: (next: MatchPair[]) => void;
  disabled?: boolean;
  maxPairs?: number;
  compact?: boolean;
}

export const MatchPairsEditor: React.FC<MatchPairsEditorProps> = ({
  pairs,
  onChange,
  disabled = false,
  maxPairs = 10,
  compact = false,
}) => {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  const safePairs = pairs.length >= 2 ? pairs : [...pairs, ...Array(Math.max(0, 2 - pairs.length)).fill({ left: '', right: '' })];

  const handleUpdate = (idx: number, field: 'left' | 'right', value: string) => {
    const next = safePairs.map((p, i) => (i === idx ? { ...p, [field]: value } : p));
    onChange(next);
  };

  const handleAdd = () => {
    if (safePairs.length >= maxPairs) return;
    onChange([...safePairs, { left: '', right: '' }]);
  };

  const handleRemove = (idx: number) => {
    if (safePairs.length <= 2) return;
    onChange(safePairs.filter((_, i) => i !== idx));
  };

  return (
    <div className={`rounded-xl border border-indigo-200 bg-indigo-50/40 ${compact ? 'p-2.5' : 'p-3.5'} space-y-2.5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold text-indigo-950 break-words">
            {ar ? 'أزواج التوصيل (تُخلط تلقائياً للطلاب)' : 'Matching Pairs (Shuffled automatically for students)'}
          </p>
          <p className="text-[11px] text-indigo-700 break-words">
            {ar
              ? `حدّد كل عنصر وإجابته الصحيحة المقابلة. الحد الأدنى زوجان وحتى ${maxPairs} أزواج.`
              : `Define each left item and its correct right match. Minimum 2 pairs, up to ${maxPairs}.`}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-semibold tabular-nums text-indigo-800">
            {safePairs.length}/{maxPairs} {ar ? 'أزواج' : 'pairs'}
          </span>
          {safePairs.length < maxPairs && (
            <button
              type="button"
              disabled={disabled}
              onClick={handleAdd}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> {ar ? 'إضافة زوج' : 'Add Pair'}
            </button>
          )}
        </div>
      </div>

      <div className="space-y-2">
        {safePairs.map((pair, idx) => (
          <div
            key={idx}
            className="grid grid-cols-1 gap-2 rounded-lg border border-indigo-100 bg-white p-2 sm:grid-cols-[auto_1fr_auto_1fr_auto] sm:items-center"
          >
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-indigo-100 text-xs font-bold tabular-nums text-indigo-900">
              {idx + 1}
            </span>
            <input
              type="text"
              dir="auto"
              disabled={disabled}
              value={pair.left}
              onChange={(e) => handleUpdate(idx, 'left', e.target.value)}
              placeholder={ar ? `العنصر #${idx + 1} (مثال: H₂O)` : `Left prompt #${idx + 1} (e.g. H₂O)`}
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-600 focus:outline-none disabled:bg-slate-100"
            />
            <span className="hidden items-center justify-center text-indigo-400 sm:inline-flex" aria-hidden="true">
              <ArrowLeftRight className="h-4 w-4" />
            </span>
            <input
              type="text"
              dir="auto"
              disabled={disabled}
              value={pair.right}
              onChange={(e) => handleUpdate(idx, 'right', e.target.value)}
              placeholder={ar ? `الإجابة الصحيحة #${idx + 1} (مثال: ماء)` : `Correct match #${idx + 1} (e.g. Water)`}
              className="min-h-[40px] w-full rounded-lg border border-emerald-300 bg-emerald-50/30 px-2.5 py-1.5 text-xs focus:border-emerald-600 focus:outline-none disabled:bg-slate-100"
            />
            {safePairs.length > 2 ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleRemove(idx)}
                title={ar ? 'حذف الزوج' : 'Remove pair'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            ) : (
              <span className="hidden h-9 w-9 sm:inline-block" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

interface MatchQuestionPlayerProps {
  leftItems: string[];
  rightItems: string[];
  valueJson: string;
  onChange: (nextJson: string) => void;
  disabled?: boolean;
  accent?: 'blue' | 'amber';
}

export const MatchQuestionPlayer: React.FC<MatchQuestionPlayerProps> = ({
  leftItems,
  rightItems,
  valueJson,
  onChange,
  disabled = false,
  accent = 'blue',
}) => {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  const [activeLeft, setActiveLeft] = useState<string | null>(null);
  const currentMap = useMemo(() => parseMatchAnswerMap(valueJson), [valueJson]);

  const rightLetterMap = useMemo(() => {
    const map = new Map<string, string>();
    rightItems.forEach((item, idx) => {
      map.set(item, String.fromCharCode(65 + idx));
    });
    return map;
  }, [rightItems]);

  // Reverse lookup so right-side cards show which left numbers currently point to them
  const leftNumbersByRight = useMemo(() => {
    const rev = new Map<string, number[]>();
    leftItems.forEach((left, idx) => {
      const chosen = currentMap[left];
      if (!chosen) return;
      const arr = rev.get(chosen) || [];
      arr.push(idx + 1);
      rev.set(chosen, arr);
    });
    return rev;
  }, [leftItems, currentMap]);

  const matchedCount = leftItems.filter((l) => Boolean(currentMap[l])).length;

  const setPair = (left: string, right: string) => {
    if (disabled) return;
    const next = { ...currentMap };
    if (!right) {
      delete next[left];
    } else {
      const occurrences = rightItems.filter((r) => r === right).length;
      if (occurrences === 1) {
        for (const key of Object.keys(next)) {
          if (key !== left && next[key] === right) {
            delete next[key];
          }
        }
      }
      next[left] = right;
    }
    onChange(JSON.stringify(next));
  };

  const handleRightClick = (right: string) => {
    if (disabled) return;
    if (activeLeft) {
      setPair(activeLeft, right);
      const nextUnmatched = leftItems.find((l) => l !== activeLeft && !currentMap[l]);
      setActiveLeft(nextUnmatched || null);
      return;
    }
    const firstUnmatched = leftItems.find((l) => !currentMap[l]);
    if (firstUnmatched) {
      setPair(firstUnmatched, right);
    }
  };

  const handleReset = () => {
    if (disabled) return;
    setActiveLeft(null);
    onChange('{}');
  };

  const accentBorder = accent === 'amber' ? 'border-amber-600 bg-amber-50' : 'border-blue-600 bg-blue-50';
  const accentRing = accent === 'amber' ? 'ring-amber-300' : 'ring-blue-300';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-700 break-words">
          {ar
            ? `طابق كل عنصر مرقم بالخيار المناسب بالحروف (${matchedCount}/${leftItems.length} تم توصيله).`
            : `Match each numbered item on the left to a lettered option on the right (${matchedCount}/${leftItems.length} paired).`}
        </p>
        {!disabled && matchedCount > 0 && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" /> {ar ? 'مسح الكل' : 'Clear All'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {/* Prompts + inline select */}
        <div className="space-y-2 min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            {ar ? 'العناصر' : 'Prompts'}
          </div>
          {leftItems.map((left, idx) => {
            const pairedRight = currentMap[left] || '';
            const pairedLetter = pairedRight ? rightLetterMap.get(pairedRight) || '?' : '';
            const isSelected = activeLeft === left;
            return (
              <div
                key={`${left}-${idx}`}
                className={`rounded-xl border p-2.5 transition-colors ${
                  isSelected
                    ? `${accentBorder} ring-2 ${accentRing}`
                    : pairedRight
                      ? 'border-emerald-300 bg-emerald-50/40'
                      : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => setActiveLeft(isSelected ? null : left)}
                    className="flex min-h-[36px] min-w-0 flex-1 items-center gap-2 text-start cursor-pointer disabled:cursor-not-allowed"
                  >
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold tabular-nums ${
                        isSelected
                          ? 'bg-blue-700 text-white'
                          : pairedRight
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="text-sm font-medium text-slate-900 break-words" dir="auto">{left}</span>
                  </button>

                  {pairedRight && (
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                        → {pairedLetter}
                      </span>
                      {!disabled && (
                        <button
                          type="button"
                          onClick={() => setPair(left, '')}
                          title={ar ? 'مسح التوصيل' : 'Clear pair'}
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-2">
                  <select
                    aria-label={ar ? `المطابقة لـ ${left}` : `Match for ${left}`}
                    disabled={disabled}
                    value={pairedRight}
                    onChange={(e) => {
                      setPair(left, e.target.value);
                      setActiveLeft(null);
                    }}
                    className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                  >
                    <option value="">
                      {isSelected
                        ? ar ? 'اضغط خياراً من القائمة أو اختر هنا…' : 'Tap an option on the right or select here…'
                        : ar ? 'اختر المطابقة…' : 'Select match…'}
                    </option>
                    {rightItems.map((rightOpt, rIdx) => (
                      <option key={`${rightOpt}-${rIdx}`} value={rightOpt}>
                        {String.fromCharCode(65 + rIdx)}. {rightOpt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>

        {/* Clickable options */}
        <div className="space-y-2 min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            {ar ? `الخيارات${activeLeft ? ' — اضغط على أحدها للتوصيل' : ''}` : `Options ${activeLeft ? '— Tap one to pair' : ''}`}
          </div>
          {rightItems.map((right, rIdx) => {
            const letter = String.fromCharCode(65 + rIdx);
            const linkedNumbers = leftNumbersByRight.get(right) || [];
            const isLinked = linkedNumbers.length > 0;
            return (
              <button
                key={`${right}-${rIdx}`}
                type="button"
                disabled={disabled}
                onClick={() => handleRightClick(right)}
                className={`flex min-h-[52px] w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-start transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  activeLeft
                    ? 'border-blue-300 bg-blue-50/40 hover:border-blue-600 hover:bg-blue-50'
                    : isLinked
                      ? 'border-emerald-300 bg-emerald-50/60'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-bold ${
                      isLinked
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-300 bg-slate-50 text-slate-700'
                    }`}
                  >
                    {letter}
                  </span>
                  <span className="text-sm font-medium text-slate-900 break-words" dir="auto">{right}</span>
                </div>
                {isLinked && (
                  <span className="shrink-0 rounded-md border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-bold tabular-nums text-emerald-800">
                    ← {linkedNumbers.map((n) => `#${n}`).join(', ')}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
