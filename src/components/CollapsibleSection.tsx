import React, { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface FoldSignal {
  version: number;
  mode: 'collapse' | 'expand';
}

interface FoldControlsContextValue {
  foldSignal: FoldSignal;
  allFolded: boolean;
  foldAll: () => void;
  unfoldAll: () => void;
  toggleAll: () => void;
  resetAllFoldedState: () => void;
}

const FoldControlsContext = createContext<FoldControlsContextValue | null>(null);

export const FoldControlsProvider: React.FC<{
  activeKey?: string;
  children: React.ReactNode;
}> = ({ activeKey, children }) => {
  const [foldSignal, setFoldSignal] = useState<FoldSignal>({ version: 0, mode: 'expand' });
  const [allFolded, setAllFolded] = useState(false);

  // Reset the global indicator when switching tabs so the button reflects the fresh page state
  useEffect(() => {
    setAllFolded(false);
  }, [activeKey]);

  const value = useMemo<FoldControlsContextValue>(
    () => ({
      foldSignal,
      allFolded,
      foldAll: () => {
        setAllFolded(true);
        setFoldSignal((prev) => ({ version: prev.version + 1, mode: 'collapse' }));
      },
      unfoldAll: () => {
        setAllFolded(false);
        setFoldSignal((prev) => ({ version: prev.version + 1, mode: 'expand' }));
      },
      toggleAll: () => {
        setAllFolded((prevFolded) => {
          const nextFolded = !prevFolded;
          setFoldSignal((prev) => ({
            version: prev.version + 1,
            mode: nextFolded ? 'collapse' : 'expand',
          }));
          return nextFolded;
        });
      },
      resetAllFoldedState: () => setAllFolded(false),
    }),
    [foldSignal, allFolded]
  );

  return <FoldControlsContext.Provider value={value}>{children}</FoldControlsContext.Provider>;
};

export const useFoldControls = () => useContext(FoldControlsContext);

export type CollapsibleTone = 'default' | 'indigo' | 'emerald' | 'amber' | 'rose' | 'teal';

export interface CollapsibleSectionProps {
  id?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Quiet inline summary metadata displayed next to the title (avoid pill styling). */
  meta?: React.ReactNode;
  icon?: React.ReactNode;
  /** Initial expanded state. Secondary setup/creation forms should default to false. */
  defaultOpen?: boolean;
  /** Optional controlled open state if parent manages it explicitly. */
  open?: boolean;
  onOpenChange?: (nextOpen: boolean) => void;
  /** Optional actions aligned to the trailing side of the header; clicks won't toggle the drawer. */
  headerActions?: React.ReactNode;
  tone?: CollapsibleTone;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
  /** Compact variant for denser secondary sections */
  compact?: boolean;
  children: React.ReactNode;
}

const TONE_SURFACE: Record<CollapsibleTone, { section: string; iconWrap: string; hover: string }> = {
  default: {
    section: 'border-slate-200/90 bg-white',
    iconWrap: 'bg-slate-100 text-slate-700',
    hover: 'hover:bg-slate-50/80',
  },
  indigo: {
    section: 'border-indigo-200/80 bg-white',
    iconWrap: 'bg-indigo-50 text-indigo-600',
    hover: 'hover:bg-indigo-50/40',
  },
  emerald: {
    section: 'border-emerald-200/80 bg-white',
    iconWrap: 'bg-emerald-50 text-emerald-600',
    hover: 'hover:bg-emerald-50/40',
  },
  amber: {
    section: 'border-amber-200/90 bg-white',
    iconWrap: 'bg-amber-50 text-amber-700',
    hover: 'hover:bg-amber-50/40',
  },
  rose: {
    section: 'border-rose-200/80 bg-white',
    iconWrap: 'bg-rose-50 text-rose-600',
    hover: 'hover:bg-rose-50/40',
  },
  teal: {
    section: 'border-teal-200/80 bg-white',
    iconWrap: 'bg-teal-50 text-teal-700',
    hover: 'hover:bg-teal-50/40',
  },
};

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  id,
  title,
  subtitle,
  meta,
  icon,
  defaultOpen = true,
  open: controlledOpen,
  onOpenChange,
  headerActions,
  tone = 'default',
  className = '',
  headerClassName = '',
  bodyClassName = '',
  compact = false,
  children,
}) => {
  const generatedId = useId();
  const panelId = id ? `${id}-panel` : `collapsible-${generatedId}`;
  const foldCtx = useFoldControls();

  const [internalOpen, setInternalOpen] = useState<boolean>(defaultOpen);
  const lastAppliedVersionRef = useRef<number>(foldCtx?.foldSignal.version ?? 0);

  const isControlled = typeof controlledOpen === 'boolean';
  const isOpen = isControlled ? controlledOpen : internalOpen;

  // Respond to global Fold All / Unfold All signals
  useEffect(() => {
    if (!foldCtx) return;
    const { version, mode } = foldCtx.foldSignal;
    if (version !== lastAppliedVersionRef.current) {
      lastAppliedVersionRef.current = version;
      const next = mode === 'expand';
      if (isControlled) {
        onOpenChange?.(next);
      } else {
        setInternalOpen(next);
      }
    }
  }, [foldCtx?.foldSignal, isControlled, onOpenChange]);

  const handleToggle = () => {
    const next = !isOpen;
    if (isControlled) {
      onOpenChange?.(next);
    } else {
      setInternalOpen(next);
    }
  };

  const styles = TONE_SURFACE[tone];

  return (
    <section
      id={id}
      className={`rounded-2xl border shadow-xs transition-colors ${styles.section} ${className}`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-2.5 ${
          compact ? 'px-4 py-2.5' : 'px-4 py-3 sm:px-5 sm:py-3.5'
        } ${styles.hover} rounded-t-2xl ${!isOpen ? 'rounded-b-2xl' : ''} transition-colors ${headerClassName}`}
      >
        <button
          type="button"
          onClick={handleToggle}
          aria-expanded={isOpen}
          aria-controls={panelId}
          className="flex flex-1 min-w-[min(100%,220px)] items-center gap-3 text-start focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 rounded-lg py-0.5 cursor-pointer"
        >
          {icon && (
            <span
              className={`shrink-0 inline-flex items-center justify-center rounded-xl ${
                compact ? 'h-8 w-8' : 'h-9 w-9'
              } ${styles.iconWrap}`}
              aria-hidden="true"
            >
              {icon}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <span
                className={`font-semibold text-slate-900 tracking-tight ${
                  compact ? 'text-sm' : 'text-[15px] sm:text-base'
                }`}
              >
                {title}
              </span>
              {meta && (
                <span className="text-xs font-medium text-slate-500 tabular-nums">
                  · {meta}
                </span>
              )}
            </span>
            {subtitle && (
              <span className="mt-0.5 block text-xs text-slate-500 leading-relaxed">
                {subtitle}
              </span>
            )}
          </span>
          <span
            className="ms-auto shrink-0 inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:text-slate-700"
            aria-hidden="true"
          >
            <ChevronDown
              className={`h-4 w-4 transition-transform duration-200 ${
                isOpen ? 'rotate-180 text-slate-700' : 'rotate-0'
              }`}
            />
          </span>
        </button>

        {headerActions && (
          <div
            className="flex flex-wrap items-center gap-2 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            {headerActions}
          </div>
        )}
      </div>

      {isOpen && (
        <div
          id={panelId}
          className={`border-t border-slate-100 ${
            compact ? 'p-4' : 'p-4 sm:p-5'
          } ${bodyClassName}`}
        >
          {children}
        </div>
      )}
    </section>
  );
};
