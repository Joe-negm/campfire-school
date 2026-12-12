import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, EyeOff, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import type { QuizIntegrityEventType } from '../types';

export interface ExamViolationCounts {
  tabSwitches: number;
  windowBlurs: number;
  copyAttempts: number;
  pasteAttempts: number;
  shortcutAttempts: number;
  rightClicks: number;
  totalFlags: number;
}

interface UseExamFocusMonitorOptions {
  active: boolean;
  maxTabSwitches?: number | null;
  onReportEvent?: (eventType: QuizIntegrityEventType, detail?: string) => void | Promise<{ should_auto_submit?: boolean } | void>;
  onAutoSubmit?: (reason: string) => void;
  onWarn?: (message: string) => void;
}

export function useExamFocusMonitor({
  active,
  maxTabSwitches = null,
  onReportEvent,
  onAutoSubmit,
  onWarn,
}: UseExamFocusMonitorOptions) {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  const [focusLost, setFocusLost] = useState(false);
  const [counts, setCounts] = useState<ExamViolationCounts>({
    tabSwitches: 0,
    windowBlurs: 0,
    copyAttempts: 0,
    pasteAttempts: 0,
    shortcutAttempts: 0,
    rightClicks: 0,
    totalFlags: 0,
  });

  const lastLeaveAtRef = useRef<number>(0);
  const lastEventAtRef = useRef<Record<string, number>>({});
  const autoLockedRef = useRef(false);
  const tabSwitchesRef = useRef(0);

  const resetMonitor = useCallback(() => {
    setFocusLost(false);
    autoLockedRef.current = false;
    tabSwitchesRef.current = 0;
    setCounts({
      tabSwitches: 0,
      windowBlurs: 0,
      copyAttempts: 0,
      pasteAttempts: 0,
      shortcutAttempts: 0,
      rightClicks: 0,
      totalFlags: 0,
    });
  }, []);

  const recordViolation = useCallback(
    (eventType: QuizIntegrityEventType, detail?: string) => {
      if (!active || autoLockedRef.current) return;
      const now = Date.now();
      const prevAt = lastEventAtRef.current[eventType] || 0;
      if (now - prevAt < 650) return;
      lastEventAtRef.current[eventType] = now;

      setCounts((prev) => {
        const next: ExamViolationCounts = {
          tabSwitches: prev.tabSwitches + (eventType === 'tab_switch' ? 1 : 0),
          windowBlurs: prev.windowBlurs + (eventType === 'window_blur' ? 1 : 0),
          copyAttempts: prev.copyAttempts + (eventType === 'copy_attempt' ? 1 : 0),
          pasteAttempts: prev.pasteAttempts + (eventType === 'paste_attempt' ? 1 : 0),
          shortcutAttempts:
            prev.shortcutAttempts + (eventType === 'shortcut_attempt' || eventType === 'print_attempt' ? 1 : 0),
          rightClicks: prev.rightClicks + (eventType === 'right_click' ? 1 : 0),
          totalFlags: prev.totalFlags + 1,
        };
        tabSwitchesRef.current = next.tabSwitches;
        return next;
      });

      if (eventType === 'tab_switch' || eventType === 'window_blur') {
        setFocusLost(true);
      }

      if (onReportEvent) {
        Promise.resolve(onReportEvent(eventType, detail))
          .then((res) => {
            if (res && res.should_auto_submit && !autoLockedRef.current) {
              autoLockedRef.current = true;
              onAutoSubmit?.(
                ar
                  ? `تم تجاوز حد تبديل التبويبات (${maxTabSwitches})`
                  : `Exceeded tab-switch limit (${maxTabSwitches})`,
              );
            }
          })
          .catch(() => {
            // Keep monitoring locally even if telemetry network request fails transiently
          });
      }

      if (
        eventType === 'tab_switch' &&
        maxTabSwitches &&
        maxTabSwitches > 0 &&
        tabSwitchesRef.current + 1 >= maxTabSwitches &&
        !autoLockedRef.current
      ) {
        queueMicrotask(() => {
          if (tabSwitchesRef.current >= maxTabSwitches && !autoLockedRef.current) {
            autoLockedRef.current = true;
            onAutoSubmit?.(
              ar
                ? `تم تجاوز حد تبديل التبويبات (${maxTabSwitches})`
                : `Exceeded tab-switch limit (${maxTabSwitches})`,
            );
          }
        });
      }
    },
    [active, ar, maxTabSwitches, onAutoSubmit, onReportEvent],
  );

  useEffect(() => {
    if (!active) {
      setFocusLost(false);
      return;
    }

    const handleVisibility = () => {
      if (document.hidden) {
        const now = Date.now();
        if (now - lastLeaveAtRef.current < 500) return;
        lastLeaveAtRef.current = now;
        recordViolation('tab_switch', 'Switched browser tab or minimized window');
        onWarn?.(
          ar
            ? 'تم رصد تبديل التبويب — تم إخفاء الأسئلة وتسجيل الحدث لمراجعة المعلم.'
            : 'Tab switch detected — questions hidden and logged for teacher review.',
        );
      }
    };

    const handleWindowBlur = () => {
      if (document.hidden) return;
      const now = Date.now();
      if (now - lastLeaveAtRef.current < 800) return;
      lastLeaveAtRef.current = now;
      recordViolation('window_blur', 'Left quiz window focus');
      onWarn?.(
        ar
          ? 'تم فقدان التركيز على النافذة — أبقِ هذه الصفحة مفتوحة فقط أثناء الإجابة.'
          : 'Window focus lost — keep only this quiz open while answering.',
      );
    };

    const handleBeforePrint = () => {
      recordViolation('print_attempt', 'Opened print dialog');
      onWarn?.(
        ar
          ? 'طباعة الأسئلة أو حفظها بصيغة PDF معطّلة للطلاب.'
          : 'Printing or saving questions to PDF is disabled for students.',
      );
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('beforeprint', handleBeforePrint);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('beforeprint', handleBeforePrint);
    };
  }, [active, ar, onWarn, recordViolation]);

  return {
    focusLost,
    dismissFocusLost: () => setFocusLost(false),
    counts,
    recordViolation,
    resetMonitor,
  };
}

interface AntiCheatShieldProps {
  enabled: boolean;
  blockPaste?: boolean;
  studentWatermark?: string;
  badgeLabel?: string;
  onViolation?: (eventType: QuizIntegrityEventType, detail?: string) => void;
  onWarn?: (message: string) => void;
  children: React.ReactNode;
}

export const AntiCheatShield: React.FC<AntiCheatShieldProps> = ({
  enabled,
  blockPaste = true,
  studentWatermark,
  badgeLabel,
  onViolation,
  onWarn,
  children,
}) => {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  const resolvedBadgeLabel =
    badgeLabel ||
    (ar
      ? 'حماية مكافحة الغش مفعّلة — النسخ والنقر الأيمن والسحب والطباعة واللصق الخارجي معطّل'
      : 'Anti-AI Protection Active — Copy, right-click, drag, print & external paste disabled');
  const [bannerWarning, setBannerWarning] = useState<string | null>(null);
  const clearTimerRef = useRef<number | null>(null);

  const showWarning = useCallback(
    (msg: string) => {
      setBannerWarning(msg);
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = window.setTimeout(() => setBannerWarning(null), 4000);
      onWarn?.(msg);
    },
    [onWarn],
  );

  useEffect(() => {
    return () => {
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === 'F12' || (mod && e.shiftKey && ['i', 'j', 'c'].includes(key))) {
        e.preventDefault();
        e.stopPropagation();
        onViolation?.('shortcut_attempt', `Blocked ${e.key}`);
        showWarning(
          ar
            ? 'اختصارات أدوات المطور والفحص معطّلة أثناء عرض الأسئلة.'
            : 'Developer/Inspect shortcuts are disabled while viewing student questions.',
        );
        return;
      }

      if (e.key === 'PrintScreen' || (mod && e.shiftKey && ['s', '3', '4', '5'].includes(key))) {
        e.preventDefault();
        onViolation?.('print_attempt', `Screenshot shortcut (${e.key})`);
        showWarning(
          ar
            ? 'يتم تسجيل اختصارات لقطة الشاشة أثناء فتح الأسئلة المحمية.'
            : 'Screen capture shortcuts are flagged while protected questions are open.',
        );
        return;
      }

      if (mod && ['p', 's', 'u'].includes(key)) {
        e.preventDefault();
        e.stopPropagation();
        onViolation?.(key === 'p' ? 'print_attempt' : 'shortcut_attempt', `Blocked Ctrl/Cmd+${key.toUpperCase()}`);
        showWarning(
          ar ? 'حفظ أو طباعة الأسئلة المحمية معطّل.' : 'Saving or printing protected questions is disabled.',
        );
        return;
      }

      if (mod && key === 'c' && !isEditable) {
        e.preventDefault();
        e.stopPropagation();
        onViolation?.('copy_attempt', 'Blocked keyboard copy');
        showWarning(
          ar ? 'نسخ الأسئلة معطّل — حل باستخدام تفكيرك الخاص.' : 'Copying questions is disabled — solve using your own reasoning.',
        );
        return;
      }

      if (mod && key === 'x' && !isEditable) {
        e.preventDefault();
        e.stopPropagation();
        onViolation?.('copy_attempt', 'Blocked keyboard cut');
        showWarning(ar ? 'قص النص المحمي معطّل.' : 'Cutting protected text is disabled.');
        return;
      }

      if (mod && key === 'a' && !isEditable) {
        e.preventDefault();
        e.stopPropagation();
        onViolation?.('copy_attempt', 'Blocked select-all');
        showWarning(ar ? 'تحديد كل نص السؤال معطّل.' : 'Selecting all question text is disabled.');
        return;
      }

      if (blockPaste && mod && key === 'v' && isEditable) {
        e.preventDefault();
        e.stopPropagation();
        onViolation?.('paste_attempt', 'Blocked Ctrl/Cmd+V paste into answer field');
        showWarning(
          ar ? 'اللصق من مصادر خارجية معطّل — اكتب إجابتك بنفسك.' : 'Pasting external answers is blocked — please type your own answer.',
        );
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [ar, blockPaste, enabled, onViolation, showWarning]);

  if (!enabled) {
    return <>{children}</>;
  }

  return (
    <div
      className="anti-cheat-protected relative space-y-3"
      onCopy={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
        e.preventDefault();
        onViolation?.('copy_attempt', 'Blocked copy event');
        showWarning(
          ar ? 'نسخ الأسئلة معطّل لحماية النزاهة الأكاديمية.' : 'Copying questions is disabled to protect academic integrity.',
        );
      }}
      onCut={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
        e.preventDefault();
        onViolation?.('copy_attempt', 'Blocked cut event');
        showWarning(ar ? 'قص نص السؤال معطّل.' : 'Cutting question text is disabled.');
      }}
      onPaste={(e) => {
        if (!blockPaste) return;
        const target = e.target as HTMLElement | null;
        if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') {
          e.preventDefault();
          onViolation?.('paste_attempt', 'Blocked paste into answer field');
          showWarning(
            ar ? 'لصق إجابات من مصادر خارجية معطّل — اكتب إجابتك بنفسك.' : 'Pasting answers from external sources is disabled — type your own answer.',
          );
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onViolation?.('right_click', 'Blocked right-click context menu');
        showWarning(ar ? 'النقر بزر الفأرة الأيمن معطّل على أسئلة الطلاب.' : 'Right-click is disabled on student questions.');
      }}
      onDragStart={(e) => {
        e.preventDefault();
        onViolation?.('copy_attempt', 'Blocked drag-and-drop');
        showWarning(ar ? 'سحب محتوى السؤال معطّل.' : 'Dragging question content is disabled.');
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2 text-xs text-teal-900 min-w-0">
        <span className="flex items-start sm:items-center gap-1.5 font-semibold flex-1 min-w-[min(100%,200px)] break-words">
          <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0 mt-0.5 sm:mt-0" />
          <span className="min-w-0 break-words">{resolvedBadgeLabel}</span>
        </span>
        {studentWatermark && (
          <span className="text-[11px] font-medium text-teal-700 break-words">
            {ar ? `معرّف الجلسة: ${studentWatermark}` : `Session ID: ${studentWatermark}`}
          </span>
        )}
      </div>

      {bannerWarning && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-950 shadow-xs min-w-0"
        >
          <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
          <span className="min-w-0 break-words">{bannerWarning}</span>
        </div>
      )}

      {children}
    </div>
  );
};

export const ProtectedWatermarkOverlay: React.FC<{ label?: string; enabled?: boolean }> = ({
  label,
  enabled = true,
}) => {
  if (!enabled || !label) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none opacity-20 flex items-center justify-center"
    >
      <span className="-rotate-12 whitespace-nowrap text-xs sm:text-sm font-bold tracking-widest text-slate-500">
        {label} · {label}
      </span>
    </div>
  );
};

interface ExamFocusCurtainProps {
  visible: boolean;
  tabSwitches: number;
  maxTabSwitches?: number | null;
  onResume: () => void;
}

export const ExamFocusCurtain: React.FC<ExamFocusCurtainProps> = ({
  visible,
  tabSwitches,
  maxTabSwitches,
  onResume,
}) => {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  if (!visible) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 p-4 backdrop-blur-md">
      <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-slate-900 p-6 text-center text-white shadow-2xl space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
          <EyeOff className="h-7 w-7" />
        </div>
        <div className="space-y-1.5">
          <h3 className="text-lg font-bold text-white">
            {ar ? 'تم إخفاء الأسئلة — فقدان التركيز على النافذة' : 'Questions Hidden — Window Focus Lost'}
          </h3>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            {ar
              ? 'يتم تسجيل تبديل التبويبات أو تصغير المتصفح أو فتح تطبيق آخر أثناء الإجابة وإبلاغ المعلم بذلك.'
              : 'Switching tabs, minimizing the browser, or opening another app while answering is logged and reported to your teacher.'}
          </p>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs font-semibold text-amber-200 flex items-center justify-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
          <span>
            {ar ? 'مرات تبديل التبويب/النافذة المسجلة:' : 'Tab/Focus switches recorded:'}{' '}
            <strong>{tabSwitches}</strong>
            {maxTabSwitches && maxTabSwitches > 0
              ? ar
                ? ` من ${maxTabSwitches} كحد أقصى (يتم التسليم تلقائياً عند الحد)`
                : ` of ${maxTabSwitches} max (auto-submits at limit)`
              : ''}
          </span>
        </div>
        <button
          type="button"
          onClick={onResume}
          className="w-full rounded-xl bg-teal-600 px-5 py-3 text-sm font-bold text-white hover:bg-teal-500 cursor-pointer"
        >
          {ar ? 'العودة إلى الاختبار وفتح الأسئلة' : 'Return to Quiz & Unlock Questions'}
        </button>
      </div>
    </div>
  );
};
