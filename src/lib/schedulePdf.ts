import { jsPDF } from 'jspdf';
import type { DayOfWeek, ScheduleEntry } from '../types';

export interface TimetablePdfPageSpec {
  title: string;
  subtitle?: string;
  mode: 'class' | 'teacher';
  entries: ScheduleEntry[];
}

export interface ExportTimetablePdfOptions {
  pages: TimetablePdfPageSpec[];
  schoolName?: string | null;
  schoolLogoUrl?: string | null;
  lang?: 'en' | 'ar';
  filename?: string;
}

const LANDSCAPE_W = 2339; // 200 DPI A4 landscape width
const LANDSCAPE_H = 1654; // 200 DPI A4 landscape height

const DAY_LABELS_AR: Record<DayOfWeek, string> = {
  Sunday: 'الأحد',
  Monday: 'الإثنين',
  Tuesday: 'الثلاثاء',
  Wednesday: 'الأربعاء',
  Thursday: 'الخميس',
  Friday: 'الجمعة',
  Saturday: 'السبت',
};

function containsArabic(text?: string | null): boolean {
  return Boolean(text && /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(text));
}

async function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  if (!src) return null;
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    try {
      return await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image load failed'));
        el.src = objectUrl;
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  weight: number,
  startSize: number,
  minSize: number,
  family: string,
): { text: string; font: string } {
  const clean = text.trim() || '—';
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(clean).width <= maxWidth) {
      return { text: clean, font: ctx.font };
    }
    size -= 1;
  }
  ctx.font = `${weight} ${minSize}px ${family}`;
  let truncated = clean;
  while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return {
    text: truncated === clean ? clean : `${truncated}…`,
    font: ctx.font,
  };
}

export function resolveOrderedScheduleDays(entries: ScheduleEntry[]): DayOfWeek[] {
  const present = new Set(entries.map((e) => e.day_of_week));
  const usesSunday = present.has('Sunday');
  const usesFriday = present.has('Friday');
  const usesSaturday = present.has('Saturday');

  if (usesSunday && !usesFriday && !usesSaturday) {
    return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
  }
  if (usesSunday || usesSaturday) {
    const base: DayOfWeek[] = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
    if (usesFriday) base.push('Friday');
    if (usesSaturday) base.push('Saturday');
    return base;
  }
  const monFri: DayOfWeek[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  if (usesSaturday) monFri.push('Saturday');
  return monFri;
}

async function renderTimetablePageCanvas(
  page: TimetablePdfPageSpec,
  opts: {
    schoolName?: string | null;
    schoolLogoImg: HTMLImageElement | null;
    campfireLogoImg: HTMLImageElement | null;
    lang: 'en' | 'ar';
  },
): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = LANDSCAPE_W;
  canvas.height = LANDSCAPE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const isAr = opts.lang === 'ar';
  const fontFamily = isAr
    ? '"Cairo", "Tajawal", "Noto Sans Arabic", "Segoe UI", system-ui, sans-serif'
    : '"Plus Jakarta Sans", "Inter", "Segoe UI", system-ui, sans-serif';

  // Background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, LANDSCAPE_W, LANDSCAPE_H);

  // Header Banner
  const headerH = 220;
  const grad = ctx.createLinearGradient(0, 0, LANDSCAPE_W, headerH);
  grad.addColorStop(0, '#0F2942');
  grad.addColorStop(0.65, '#0F5257');
  grad.addColorStop(1, '#0D9488');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, LANDSCAPE_W, headerH);

  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(0, headerH - 8, LANDSCAPE_W, 8);

  // Logos
  const marginX = 72;
  if (opts.campfireLogoImg) {
    drawRoundedRect(ctx, marginX, 38, 128, 128, 24);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    ctx.drawImage(opts.campfireLogoImg, marginX + 10, 48, 108, 108);
  }
  if (opts.schoolLogoImg) {
    drawRoundedRect(ctx, LANDSCAPE_W - marginX - 134, 38, 134, 134, 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.drawImage(opts.schoolLogoImg, LANDSCAPE_W - marginX - 122, 50, 110, 110);
  }

  const textStartX = opts.campfireLogoImg ? marginX + 160 : marginX;
  const textMaxW =
    LANDSCAPE_W - textStartX - (opts.schoolLogoImg ? marginX + 160 : marginX);

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.direction = containsArabic(page.title) || isAr ? 'rtl' : 'ltr';
  const titleX = ctx.direction === 'rtl' ? textStartX + textMaxW : textStartX;
  if (ctx.direction === 'rtl') ctx.textAlign = 'right';

  const fittedTitle = fitText(ctx, page.title, textMaxW, 800, 52, 28, fontFamily);
  ctx.font = fittedTitle.font;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(fittedTitle.text, titleX, 82);

  const subParts = [
    page.subtitle || '',
    opts.schoolName || '',
    page.mode === 'teacher'
      ? isAr
        ? 'جدول المعلم الأسبوعي (جميع الفصول)'
        : 'Teacher Weekly Schedule (All Classes)'
      : isAr
        ? 'الجدول الدراسي الأسبوعي'
        : 'Weekly Class Timetable',
  ].filter(Boolean);
  const subText = subParts.join('  •  ');
  const fittedSub = fitText(ctx, subText, textMaxW, 600, 28, 18, fontFamily);
  ctx.font = fittedSub.font;
  ctx.fillStyle = '#CCFBF1';
  ctx.fillText(fittedSub.text, titleX, 146);

  // Build ordered days & unique sorted time slots
  const days = resolveOrderedScheduleDays(page.entries);
  const orderedDays = isAr ? [...days].reverse() : days;

  const timePairs = new Map<string, { start_time: string; end_time: string }>();
  for (const e of page.entries) {
    const key = `${e.start_time}-${e.end_time}`;
    if (!timePairs.has(key)) {
      timePairs.set(key, { start_time: e.start_time, end_time: e.end_time });
    }
  }
  const timeRows = Array.from(timePairs.values()).sort(
    (a, b) => a.start_time.localeCompare(b.start_time) || a.end_time.localeCompare(b.end_time),
  );

  const tableTop = 264;
  const tableLeft = 72;
  const tableW = LANDSCAPE_W - 144;
  const tableBottom = LANDSCAPE_H - 96;
  const availH = tableBottom - tableTop;

  if (timeRows.length === 0) {
    drawRoundedRect(ctx, tableLeft, tableTop, tableW, 320, 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.direction = isAr ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.font = `600 32px ${fontFamily}`;
    ctx.fillStyle = '#64748B';
    ctx.fillText(
      isAr ? 'لا توجد حصص مجدولة حتى الآن.' : 'No scheduled lessons found yet.',
      LANDSCAPE_W / 2,
      tableTop + 160,
    );
  } else {
    const timeColW = 240;
    const dayColW = (tableW - timeColW) / orderedDays.length;
    const headerRowH = 74;
    const rowH = Math.min(200, Math.max(92, Math.floor((availH - headerRowH) / timeRows.length)));

    // Outer border card
    const totalH = headerRowH + rowH * timeRows.length;
    drawRoundedRect(ctx, tableLeft, tableTop, tableW, totalH, 20);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Header row background
    drawRoundedRect(ctx, tableLeft, tableTop, tableW, headerRowH, 20);
    ctx.fillStyle = '#0F2942';
    ctx.fill();
    ctx.fillRect(tableLeft, tableTop + 20, tableW, headerRowH - 20);

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.direction = isAr ? 'rtl' : 'ltr';
    ctx.font = `700 26px ${fontFamily}`;
    ctx.fillStyle = '#FCD34D';
    ctx.fillText(isAr ? 'الوقت' : 'Time', tableLeft + timeColW / 2, tableTop + headerRowH / 2);

    orderedDays.forEach((day, idx) => {
      const colX = tableLeft + timeColW + idx * dayColW;
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(colX, tableTop);
      ctx.lineTo(colX, tableTop + headerRowH);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 26px ${fontFamily}`;
      ctx.fillText(isAr ? DAY_LABELS_AR[day] : day, colX + dayColW / 2, tableTop + headerRowH / 2);
    });

    // Body rows
    timeRows.forEach((tr, rIdx) => {
      const y = tableTop + headerRowH + rIdx * rowH;
      if (rIdx % 2 === 1) {
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(tableLeft + 2, y, tableW - 4, rowH);
      }

      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tableLeft, y);
      ctx.lineTo(tableLeft + tableW, y);
      ctx.stroke();

      // Time cell
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.font = `700 23px ${fontFamily}`;
      ctx.fillStyle = '#0F2942';
      ctx.fillText(`${tr.start_time} – ${tr.end_time}`, tableLeft + timeColW / 2, y + rowH / 2);

      // Day cells
      orderedDays.forEach((day, dIdx) => {
        const colX = tableLeft + timeColW + dIdx * dayColW;
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(colX, y);
        ctx.lineTo(colX, y + rowH);
        ctx.stroke();

        const cellSlots = page.entries.filter(
          (e) =>
            e.day_of_week === day &&
            e.start_time === tr.start_time &&
            e.end_time === tr.end_time,
        );
        if (cellSlots.length === 0) return;

        const slot = cellSlots[0];
        const isDuty = slot.entry_type === 'duty';
        const pad = 10;
        drawRoundedRect(ctx, colX + pad, y + pad, dayColW - pad * 2, rowH - pad * 2, 12);
        ctx.fillStyle = isDuty ? '#FEF3C7' : '#F0FDFA';
        ctx.fill();
        ctx.strokeStyle = isDuty ? '#F59E0B' : '#99F6E4';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const primaryLabel = isDuty
          ? slot.notes || slot.room || (isAr ? 'مناوبة' : 'Duty')
          : slot.subject_name || slot.subject_label || 'General';
        const secondaryLabel =
          page.mode === 'teacher'
            ? slot.class_name || (isDuty ? (isAr ? 'مناوبة' : 'Duty') : 'Class')
            : slot.teacher_name && slot.teacher_name !== 'TBA'
              ? slot.teacher_name
              : '';
        const extraLabel = [
          slot.room || '',
          cellSlots.length > 1 ? `+${cellSlots.length - 1}` : '',
        ]
          .filter(Boolean)
          .join(' · ');

        const innerW = dayColW - pad * 2 - 18;
        const centerX = colX + dayColW / 2;
        ctx.textAlign = 'center';
        ctx.direction = containsArabic(primaryLabel) || isAr ? 'rtl' : 'ltr';
        const f1 = fitText(ctx, primaryLabel, innerW, 700, 23, 15, fontFamily);
        ctx.font = f1.font;
        ctx.fillStyle = isDuty ? '#92400E' : '#0F2942';
        ctx.fillText(f1.text, centerX, y + rowH * (secondaryLabel ? 0.34 : 0.48));

        if (secondaryLabel) {
          ctx.direction = containsArabic(secondaryLabel) || isAr ? 'rtl' : 'ltr';
          const f2 = fitText(ctx, secondaryLabel, innerW, 600, 19, 13, fontFamily);
          ctx.font = f2.font;
          ctx.fillStyle = '#0F766E';
          ctx.fillText(f2.text, centerX, y + rowH * (extraLabel ? 0.6 : 0.68));
        }

        if (extraLabel) {
          ctx.direction = containsArabic(extraLabel) || isAr ? 'rtl' : 'ltr';
          const f3 = fitText(ctx, extraLabel, innerW, 500, 16, 12, fontFamily);
          ctx.font = f3.font;
          ctx.fillStyle = '#64748B';
          ctx.fillText(f3.text, centerX, y + rowH * 0.82);
        }
      });
    });
  }

  // Footer
  ctx.direction = isAr ? 'rtl' : 'ltr';
  ctx.textAlign = 'center';
  ctx.font = `500 20px ${fontFamily}`;
  ctx.fillStyle = '#64748B';
  ctx.fillText(
    isAr
      ? 'منصة كامب فاير التعليمية — جدول الحصص الأسبوعي'
      : 'Campfire School & AI Hub — Weekly Timetable',
    LANDSCAPE_W / 2,
    LANDSCAPE_H - 42,
  );

  return canvas.toDataURL('image/png');
}

export async function exportTimetablePdf(opts: ExportTimetablePdfOptions): Promise<void> {
  if (opts.pages.length === 0) return;
  const lang = opts.lang === 'ar' ? 'ar' : 'en';
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const [campfireLogoImg, schoolLogoImg] = await Promise.all([
    loadImageElement('/campfire-logo.svg'),
    opts.schoolLogoUrl ? loadImageElement(opts.schoolLogoUrl) : Promise.resolve(null),
  ]);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  for (let i = 0; i < opts.pages.length; i++) {
    if (i > 0) doc.addPage('a4', 'landscape');
    const dataUrl = await renderTimetablePageCanvas(opts.pages[i], {
      schoolName: opts.schoolName,
      schoolLogoImg,
      campfireLogoImg,
      lang,
    });
    doc.addImage(dataUrl, 'PNG', 0, 0, pageW, pageH, undefined, 'FAST');
  }

  doc.save(opts.filename || 'campfire-timetable.pdf');
}
