import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw, Ruler, TriangleRight, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface MeasuringToolsModalProps {
  imageUrl: string;
  initialTool: 'protractor' | 'ruler';
  widthInCm?: number | null;
  onClose: () => void;
}

interface ToolState {
  x: number;
  y: number;
  rot: number;
  scale: number;
}

const PR = 200;
const CMU = 40;
const SCREEN_PX_PER_CM = 96 / 2.54;

function polar(r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [+(r * Math.cos(a)).toFixed(2), +(-r * Math.sin(a)).toFixed(2)];
}

export const MeasuringToolsModal: React.FC<MeasuringToolsModalProps> = ({
  imageUrl,
  initialTool,
  widthInCm,
  onClose,
}) => {
  const { lang } = useI18n();
  const ar = lang === 'ar';
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const [showProtractor, setShowProtractor] = useState(initialTool === 'protractor');
  const [showRuler, setShowRuler] = useState(initialTool === 'ruler');
  const [activeTool, setActiveTool] = useState<'protractor' | 'ruler'>(initialTool);
  const [stageSize, setStageSize] = useState({ width: 640, height: 420 });
  const [protoState, setProtoState] = useState<ToolState>({ x: 320, y: 320, rot: 0, scale: 0.9 });
  const [rulerState, setRulerState] = useState<ToolState>({ x: 30, y: 36, rot: 0, scale: 1 });
  const [rulerLenCm, setRulerLenCm] = useState(15);

  const dragRef = useRef<{
    tool: 'protractor' | 'ruler';
    mode: 'move' | 'rotate';
    dx: number;
    dy: number;
  } | null>(null);

  const placeAll = () => {
    const stage = stageRef.current;
    if (!stage) return;
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const img = imgRef.current;
    const ir = img ? img.getBoundingClientRect() : null;

    setStageSize({ width: r.width, height: r.height });
    const pScale = Math.max(0.35, Math.min(1.2, Math.min(r.width, r.height * 1.7) / 470));
    setProtoState({ x: r.width / 2, y: r.height * 0.8, rot: 0, scale: pScale });

    const wCm = widthInCm && widthInCm > 0 ? widthInCm : null;
    const lenCm = wCm ? Math.min(30, Math.max(5, Math.ceil(wCm))) : 15;
    setRulerLenCm(lenCm);
    const ppc = wCm && ir?.width ? ir.width / wCm : SCREEN_PX_PER_CM;
    setRulerState({
      x: wCm ? 12 : Math.max(12, r.width * 0.04),
      y: r.height * 0.08,
      rot: 0,
      scale: ppc / CMU,
    });
  };

  useEffect(() => {
    const timer = setTimeout(placeAll, 30);
    return () => clearTimeout(timer);
  }, [imageUrl, widthInCm]);

  useEffect(() => {
    const onResize = () => placeAll();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      const step = e.shiftKey ? 1 : 5;
      const deltaMap: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      const updater = activeTool === 'protractor' ? setProtoState : setRulerState;
      if (deltaMap[e.key]) {
        e.preventDefault();
        const [dx, dy] = deltaMap[e.key];
        updater((prev) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
      } else if (e.key === ',') {
        updater((prev) => ({ ...prev, rot: prev.rot - 1 }));
      } else if (e.key === '.') {
        updater((prev) => ({ ...prev, rot: prev.rot + 1 }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTool, onClose]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      const stage = stageRef.current;
      if (!drag || !stage) return;
      const r = stage.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;

      const updater = drag.tool === 'protractor' ? setProtoState : setRulerState;
      updater((prev) => {
        if (drag.mode === 'move') {
          return { ...prev, x: px - drag.dx, y: py - drag.dy };
        }
        const rot =
          (Math.atan2(py - prev.y, px - prev.x) * 180) / Math.PI +
          (drag.tool === 'protractor' ? 90 : 0);
        return { ...prev, rot };
      });
    };

    const onPointerUp = () => {
      dragRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  const startDrag = (
    e: React.PointerEvent,
    tool: 'protractor' | 'ruler',
    mode: 'move' | 'rotate',
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const r = stage.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const state = tool === 'protractor' ? protoState : rulerState;
    setActiveTool(tool);
    dragRef.current = {
      tool,
      mode,
      dx: px - state.x,
      dy: py - state.y,
    };
  };

  const L = rulerLenCm * CMU;
  const protoTicks: React.ReactNode[] = [];
  for (let d = 0; d <= 180; d++) {
    const len = d % 10 === 0 ? 18 : d % 5 === 0 ? 12 : 6;
    const [x1, y1] = polar(PR, d);
    const [x2, y2] = polar(PR - len, d);
    protoTicks.push(
      <line key={`t-${d}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#0F2942" strokeWidth={1} />,
    );
    if (d % 10 === 0) {
      const [tx, ty] = polar(PR - 31, d);
      const [ix, iy] = polar(PR - 53, d);
      protoTicks.push(
        <text
          key={`to-${d}`}
          transform={`translate(${tx} ${ty}) rotate(${90 - d})`}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#0F2942"
          fontSize="11"
          fontWeight="700"
        >
          {d}
        </text>,
        <text
          key={`ti-${d}`}
          transform={`translate(${ix} ${iy}) rotate(${90 - d})`}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#B45309"
          fontSize="9"
          fontWeight="700"
        >
          {180 - d}
        </text>,
      );
    }
  }

  const rulerTicks: React.ReactNode[] = [];
  for (let mm = 0; mm <= rulerLenCm * 10; mm++) {
    const x = mm * (CMU / 10);
    const len = mm % 10 === 0 ? 22 : mm % 5 === 0 ? 15 : 9;
    rulerTicks.push(
      <line key={`rt-${mm}`} x1={x} y1={0} x2={x} y2={len} stroke="#78350F" strokeWidth={1} />,
    );
    if (mm % 10 === 0) {
      rulerTicks.push(
        <text
          key={`rn-${mm}`}
          x={x}
          y={36}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#78350F"
          fontSize="12"
          fontWeight="700"
        >
          {mm / 10}
        </text>,
      );
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[#0F2942]/90 p-4 backdrop-blur-sm anti-cheat-protected"
      role="dialog"
      aria-modal="true"
      aria-label={ar ? 'أدوات القياس' : 'Measuring tools'}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            setShowProtractor((v) => !v);
            setActiveTool('protractor');
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
            showProtractor
              ? 'bg-amber-400 text-slate-900'
              : 'bg-white/10 text-white hover:bg-white/20'
          }`}
        >
          <TriangleRight className="h-4 w-4" />
          {ar ? 'منقلة' : 'Protractor'}
        </button>

        <button
          type="button"
          onClick={() => {
            setShowRuler((v) => !v);
            setActiveTool('ruler');
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
            showRuler
              ? 'bg-amber-400 text-slate-900'
              : 'bg-white/10 text-white hover:bg-white/20'
          }`}
        >
          <Ruler className="h-4 w-4" />
          {ar ? 'مسطرة' : 'Ruler'}
        </button>

        <button
          type="button"
          disabled={activeTool !== 'protractor'}
          onClick={() =>
            setProtoState((p) => ({ ...p, scale: Math.max(0.3, p.scale / 1.12) }))
          }
          className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/20 disabled:opacity-40"
        >
          <ZoomOut className="h-4 w-4" />
          {ar ? 'تصغير' : 'Smaller'}
        </button>

        <button
          type="button"
          disabled={activeTool !== 'protractor'}
          onClick={() =>
            setProtoState((p) => ({ ...p, scale: Math.min(2.5, p.scale * 1.12) }))
          }
          className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/20 disabled:opacity-40"
        >
          <ZoomIn className="h-4 w-4" />
          {ar ? 'تكبير' : 'Bigger'}
        </button>

        <button
          type="button"
          onClick={() => {
            const updater = activeTool === 'protractor' ? setProtoState : setRulerState;
            updater((p) => ({ ...p, rot: p.rot + 90 }));
          }}
          className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/20"
        >
          <RotateCw className="h-4 w-4" />
          {ar ? 'تدوير 90°' : 'Turn 90°'}
        </button>

        <button
          type="button"
          onClick={placeAll}
          className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/20"
        >
          <RotateCcw className="h-4 w-4" />
          {ar ? 'إعادة ضبط' : 'Reset'}
        </button>

        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3.5 py-2 text-sm font-bold text-white hover:bg-amber-600"
        >
          <X className="h-4 w-4" />
          {ar ? 'إغلاق' : 'Close'}
        </button>
      </div>

      <div
        ref={stageRef}
        className="relative touch-none select-none overflow-visible rounded-xl bg-white shadow-2xl"
      >
        {imageUrl ? (
          <img
            ref={imgRef}
            src={imageUrl}
            alt={ar ? 'شكل سؤال الرياضيات' : 'Math question diagram'}
            draggable={false}
            onLoad={placeAll}
            referrerPolicy="no-referrer"
            className="pointer-events-none block max-h-[62vh] max-w-[90vw] rounded-xl object-contain"
          />
        ) : (
          <div
            className="pointer-events-none flex h-[420px] w-[min(680px,90vw)] flex-col items-center justify-center rounded-xl border border-slate-200 math-grid-bg p-6 text-center"
          >
            <p className="rounded-lg bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-600 shadow-xs border border-slate-200">
              {ar
                ? 'مساحة قياس الزوايا والأطوال — ارفع صورة شكل هندسي أو قس الزوايا هنا مباشرة'
                : 'Angle & Length Workspace — upload a diagram image anytime or measure angles directly here'}
            </p>
          </div>
        )}
        <svg
          viewBox={`0 0 ${stageSize.width} ${stageSize.height}`}
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          {showProtractor && (
            <g
              transform={`translate(${protoState.x} ${protoState.y}) rotate(${protoState.rot}) scale(${protoState.scale})`}
            >
              <path
                d={`M ${-PR} 0 A ${PR} ${PR} 0 0 1 ${PR} 0 L ${PR} 26 L ${-PR} 26 Z`}
                fill="rgba(147,197,253,0.3)"
                stroke="#0F2942"
                strokeWidth={1.5}
                className="pointer-events-auto cursor-move"
                onPointerDown={(e) => startDrag(e, 'protractor', 'move')}
              />
              <line x1={-PR} y1={0} x2={PR} y2={0} stroke="#0F2942" strokeWidth={1.2} />
              {protoTicks}
              <line
                x1={0}
                y1={0}
                x2={0}
                y2={-80}
                stroke="#DC2626"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <line x1={-12} y1={0} x2={12} y2={0} stroke="#DC2626" strokeWidth={1.5} />
              <line x1={0} y1={-12} x2={0} y2={12} stroke="#DC2626" strokeWidth={1.5} />
              <circle cx={0} cy={0} r={4} fill="none" stroke="#DC2626" strokeWidth={1.5} />
              <g
                className="pointer-events-auto cursor-grab"
                onPointerDown={(e) => startDrag(e, 'protractor', 'rotate')}
              >
                <line x1={0} y1={-PR} x2={0} y2={-PR - 15} stroke="#0F2942" />
                <circle cx={0} cy={-PR - 29} r={14} fill="#F59E0B" stroke="#0F2942" strokeWidth={1.5} />
                <text
                  x={0}
                  y={-PR - 29}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#0F2942"
                  fontSize="16"
                  fontWeight="800"
                >
                  ↻
                </text>
              </g>
            </g>
          )}

          {showRuler && (
            <g
              transform={`translate(${rulerState.x} ${rulerState.y}) rotate(${rulerState.rot}) scale(${rulerState.scale})`}
            >
              <rect
                x={0}
                y={0}
                width={L}
                height={60}
                rx={4}
                fill="rgba(253,230,138,0.68)"
                stroke="#92400E"
                strokeWidth={1.5}
                className="pointer-events-auto cursor-move"
                onPointerDown={(e) => startDrag(e, 'ruler', 'move')}
              />
              {rulerTicks}
              <text
                x={L - 8}
                y={52}
                textAnchor="end"
                fill="#78350F"
                fontSize="12"
                fontWeight="800"
              >
                {ar ? 'سم' : 'cm'}
              </text>
              <circle cx={0} cy={0} r={4} fill="none" stroke="#DC2626" strokeWidth={1.5} />
              <g
                className="pointer-events-auto cursor-grab"
                onPointerDown={(e) => startDrag(e, 'ruler', 'rotate')}
              >
                <line x1={L} y1={0} x2={L + 10} y2={0} stroke="#0F2942" />
                <circle cx={L + 24} cy={0} r={14} fill="#F59E0B" stroke="#0F2942" strokeWidth={1.5} />
                <text
                  x={L + 24}
                  y={0}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#0F2942"
                  fontSize="16"
                  fontWeight="800"
                >
                  ↻
                </text>
              </g>
            </g>
          )}
        </svg>
      </div>

      <p className="max-w-2xl text-center text-xs leading-relaxed text-blue-100">
        {ar
          ? `اسحب الأداة لتحريكها واسحب المقبض الأصفر ↻ لتدويرها. الأسهم للتحريك الدقيق، والفاصلة/النقطة للتدوير 1°. ${
              widthInCm
                ? `تمت معايرة المسطرة على عرض الصورة (${widthInCm} سم).`
                : 'تعرض المسطرة السنتيمترات القياسية للشاشة كمرجع.'
            }`
          : `Drag a tool to move it and drag the yellow ↻ handle to rotate. Keys: Arrow keys nudge, comma/period rotate 1°. ${
              widthInCm
                ? `Ruler calibrated to picture width (${widthInCm} cm).`
                : 'Ruler displays standard screen centimetres as a guide.'
            }`}
      </p>
    </div>
  );
};
