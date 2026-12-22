import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import { resolveSafeUploadImageUrl, resolveSchoolTheme } from './schoolPwa';
import type { UserProfile, WeeklyCertificate } from '../types';

export interface RankedStudent extends UserProfile {
  rank: number;
  tied: boolean;
}

export function assignPlaces<T extends { score: number; questions_solved: number }>(
  list: T[],
): Array<T & { rank: number; tied: boolean }> {
  const sorted = [...list].sort(
    (a, b) => (b.score || 0) - (a.score || 0) || (b.questions_solved || 0) - (a.questions_solved || 0),
  );
  let place = 0;
  let prevScore: number | undefined;
  let prevSolved: number | undefined;

  const out = sorted.map((s) => {
    if (s.score !== prevScore || s.questions_solved !== prevSolved) {
      place += 1;
      prevScore = s.score;
      prevSolved = s.questions_solved;
    }
    return { ...s, rank: place };
  });

  const counts: Record<number, number> = {};
  out.forEach((s) => {
    counts[s.rank] = (counts[s.rank] || 0) + 1;
  });

  return out.map((s) => ({ ...s, tied: counts[s.rank] > 1 }));
}

export function placeWord(n: number): string {
  if (n <= 3) return ['First', 'Second', 'Third'][n - 1];
  const v = n % 100;
  const suf = ['th', 'st', 'nd', 'rd'];
  return `${n}${suf[(v - 20) % 10] || suf[v] || suf[0]}`;
}

export function formatRankPlaceLabel(rank: number, lang: 'en' | 'ar' = 'en', tied = false): string {
  const safeRank = rank > 0 ? Math.floor(rank) : 1;
  if (lang === 'ar') {
    const ordinals: Record<number, string> = {
      1: 'المركز الأول',
      2: 'المركز الثاني',
      3: 'المركز الثالث',
    };
    const base = ordinals[safeRank] || `المركز ${safeRank}`;
    return tied ? `${base} (مشترك) · #${safeRank}` : `${base} · #${safeRank}`;
  }
  return `${tied ? 'Shared ' : ''}#${safeRank} · ${placeWord(safeRank)} Place`;
}

export interface DrawCertificateOptions {
  lang?: 'en' | 'ar';
  platformUrl?: string;
}

function containsArabicText(text?: string | null): boolean {
  return Boolean(text && /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(text));
}

async function loadImageElementSafe(url: string): Promise<HTMLImageElement | null> {
  if (!url) return null;
  try {
    const res = await fetch(url);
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

async function loadQrCodeElement(url: string, darkColor = '#0F2942'): Promise<HTMLImageElement | null> {
  try {
    const dataUrl = await QRCode.toDataURL(url, {
      width: 340,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: darkColor,
        light: '#FFFFFF',
      },
    });
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('QR load failed'));
      el.src = dataUrl;
    });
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
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fitCenteredText(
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
    size -= 2;
  }
  ctx.font = `${weight} ${minSize}px ${family}`;
  let trimmed = clean;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return { text: trimmed === clean ? clean : `${trimmed}…`, font: ctx.font };
}

function wrapCenteredLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        let clipped = rest;
        while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        lines.push(clipped === rest ? rest : `${clipped}…`);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

export async function drawCertificatePDF(
  cert: WeeklyCertificate,
  allCerts: WeeklyCertificate[],
  options: DrawCertificateOptions = {},
): Promise<void> {
  const W = 2339; // 200 DPI A4 Landscape width
  const H = 1654; // 200 DPI A4 Landscape height
  const isCustom = cert.certificate_type === 'custom';
  const effectiveRank = typeof cert.rank === 'number' && cert.rank > 0 ? Math.floor(cert.rank) : 1;
  const tied =
    !isCustom &&
    allCerts.some(
      (x) =>
        x.id !== cert.id &&
        x.week_start === cert.week_start &&
        x.rank === effectiveRank &&
        (x.year_group || '') === (cert.year_group || ''),
    );

  const theme = resolveSchoolTheme({
    theme_primary: cert.school_theme_primary,
    theme_secondary: cert.school_theme_secondary,
    theme_accent: cert.school_theme_accent,
  });
  const schoolBgUrl = resolveSafeUploadImageUrl(cert.school_background_url);

  const lang: 'en' | 'ar' =
    options.lang ||
    (containsArabicText(cert.student_name) ||
    containsArabicText(cert.title) ||
    containsArabicText(cert.reason) ||
    containsArabicText(cert.school_name)
      ? 'ar'
      : 'en');
  const platformUrl =
    (options.platformUrl || (typeof window !== 'undefined' ? window.location.origin : '')).trim() ||
    'https://campfire.education';
  const compactUrl = platformUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed even if FontFaceSet check fails
    }
  }

  const [schoolLogo, schoolBgImg, qrImg] = await Promise.all([
    cert.school_logo_url ? loadImageElementSafe(cert.school_logo_url) : Promise.resolve(null),
    schoolBgUrl ? loadImageElementSafe(schoolBgUrl) : Promise.resolve(null),
    loadQrCodeElement(platformUrl, theme.primary),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available.');
  }

  const displayFont = "'Outfit', 'Cairo', 'Noto Sans Arabic', system-ui, sans-serif";
  const sansFont = "'Plus Jakarta Sans', 'Cairo', 'Noto Sans Arabic', system-ui, sans-serif";
  const monoFont = "'JetBrains Mono', ui-monospace, monospace";

  // 1. Soft themed outer margin & subtle grid
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = `${theme.primary}0B`;
  ctx.lineWidth = 1.5;
  for (let gx = 0; gx <= W; gx += 40) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, H);
    ctx.stroke();
  }
  for (let gy = 0; gy <= H; gy += 40) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
  }

  // White inner certificate sheet (with optional translucent school background image)
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, 38, 38, W - 76, H - 76, 28);
  ctx.fill();

  if (schoolBgImg) {
    ctx.save();
    drawRoundedRect(ctx, 38, 38, W - 76, H - 76, 28);
    ctx.clip();
    ctx.globalAlpha = 0.13;
    const scale = Math.max((W - 76) / schoolBgImg.width, (H - 76) / schoolBgImg.height);
    const dw = schoolBgImg.width * scale;
    const dh = schoolBgImg.height * scale;
    ctx.drawImage(schoolBgImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillRect(38, 38, W - 76, H - 76);
    ctx.restore();
  }

  // Outer Primary frame + Inner Accent border
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 16;
  drawRoundedRect(ctx, 38, 38, W - 76, H - 76, 28);
  ctx.stroke();

  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 60, 60, W - 120, H - 120, 20);
  ctx.stroke();

  // 2. Top School App Theme Banner
  const bannerX = 82;
  const bannerY = 82;
  const bannerW = W - 164;
  const bannerH = 204;
  ctx.save();
  drawRoundedRect(ctx, bannerX, bannerY, bannerW, bannerH, 16);
  ctx.clip();
  const headerGrad = ctx.createLinearGradient(bannerX, bannerY, bannerX + bannerW, bannerY + bannerH);
  headerGrad.addColorStop(0, theme.primary);
  headerGrad.addColorStop(1, theme.secondary);
  ctx.fillStyle = headerGrad;
  ctx.fillRect(bannerX, bannerY, bannerW, bannerH);

  if (schoolBgImg) {
    ctx.globalAlpha = 0.18;
    const scale = Math.max(bannerW / schoolBgImg.width, bannerH / schoolBgImg.height);
    const dw = schoolBgImg.width * scale;
    const dh = schoolBgImg.height * scale;
    ctx.drawImage(schoolBgImg, bannerX + (bannerW - dw) / 2, bannerY + (bannerH - dh) / 2, dw, dh);
    ctx.globalAlpha = 1;
  }

  // Subtle decorative glow circle on banner
  const glow = ctx.createRadialGradient(W / 2, bannerY + bannerH / 2, 20, W / 2, bannerY + bannerH / 2, 520);
  glow.addColorStop(0, `${theme.accent}33`);
  glow.addColorStop(1, `${theme.accent}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(bannerX, bannerY, bannerW, bannerH);

  // Bottom accent bar on banner
  ctx.fillStyle = theme.accent;
  ctx.fillRect(bannerX, bannerY + bannerH - 10, bannerW, 10);
  ctx.restore();

  // Left: School Logo ONLY (never platform logo; clean school-initials crest if school has not uploaded a logo yet)
  const leftLogoSize = 132;
  const lx = bannerX + 42;
  const ly = bannerY + 32;
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, lx, ly, leftLogoSize, leftLogoSize, 26);
  ctx.fill();
  ctx.clip();
  if (schoolLogo) {
    const pad = 10;
    ctx.drawImage(schoolLogo, lx + pad, ly + pad, leftLogoSize - pad * 2, leftLogoSize - pad * 2);
  } else {
    const monoGrad = ctx.createLinearGradient(lx, ly, lx + leftLogoSize, ly + leftLogoSize);
    monoGrad.addColorStop(0, `${theme.primary}1F`);
    monoGrad.addColorStop(1, `${theme.secondary}2E`);
    ctx.fillStyle = monoGrad;
    ctx.fillRect(lx, ly, leftLogoSize, leftLogoSize);
    const words = (cert.school_name || '').trim().split(/\s+/).filter(Boolean);
    const monogram =
      words.length === 0 ? 'S' : words.length === 1 ? words[0].slice(0, 2).toUpperCase() : `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
    ctx.fillStyle = theme.primary;
    ctx.font = `800 46px ${displayFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = 'ltr';
    ctx.fillText(monogram, lx + leftLogoSize / 2, ly + leftLogoSize / 2 + 2);
  }
  ctx.restore();
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 3.5;
  drawRoundedRect(ctx, lx, ly, leftLogoSize, leftLogoSize, 26);
  ctx.stroke();

  // Right: Official Place / Rank Crest (#1, #2, ...)
  const crestSize = 132;
  const rx = bannerX + bannerW - crestSize - 42;
  const ry = bannerY + 32;
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  drawRoundedRect(ctx, rx, ry, crestSize, crestSize, 24);
  ctx.fill();
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FEF08A';
  ctx.font = `800 44px ${displayFont}`;
  ctx.fillText(`#${effectiveRank}`, rx + crestSize / 2, ry + crestSize / 2 - 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 18px ${sansFont}`;
  ctx.fillText(lang === 'ar' ? 'المركز' : 'PLACE', rx + crestSize / 2, ry + crestSize / 2 + 30);
  ctx.restore();

  // Banner Center Title (School Name prominent + Official School App subtitle)
  const bannerCenterMaxW = bannerW - 460;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const schoolLabel = (cert.school_name || (lang === 'ar' ? 'بوابة المدرسة' : 'School Portal')).trim();
  ctx.direction = containsArabicText(schoolLabel) ? 'rtl' : 'ltr';
  const schoolFit = fitCenteredText(ctx, schoolLabel, bannerCenterMaxW, 800, 44, 24, displayFont);
  ctx.font = schoolFit.font;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(schoolFit.text, W / 2, bannerY + 96);

  ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
  ctx.fillStyle = '#FEF08A';
  ctx.font = `700 22px ${sansFont}`;
  ctx.fillText(
    lang === 'ar' ? 'تطبيق المدرسة الرسمي · شهادة تميّز وتفوق' : 'OFFICIAL SCHOOL APP · CERTIFICATE OF EXCELLENCE',
    W / 2,
    bannerY + 146,
  );
  ctx.restore();

  // 3. Year Group & Student Place Ribbon Badges
  let cursorY = 362;
  const placeBadgeText = formatRankPlaceLabel(effectiveRank, lang, tied);
  const ygText = cert.year_group ? cert.year_group.trim() : '';

  ctx.save();
  ctx.font = `800 25px ${sansFont}`;
  const placePillW = Math.min(540, Math.max(260, ctx.measureText(placeBadgeText).width + 72));
  const ygPillW = ygText ? Math.min(540, Math.max(220, ctx.measureText(ygText).width + 64)) : 0;
  const gap = ygText ? 24 : 0;
  const totalRowW = placePillW + ygPillW + gap;
  let pillX = W / 2 - totalRowW / 2;

  // Draw Place / Rank Badge
  ctx.fillStyle = `${theme.accent}26`;
  drawRoundedRect(ctx, pillX, cursorY - 38, placePillW, 56, 14);
  ctx.fill();
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = containsArabicText(placeBadgeText) ? 'rtl' : 'ltr';
  ctx.fillStyle = theme.primary;
  ctx.fillText(placeBadgeText, pillX + placePillW / 2, cursorY - 9);

  // Draw Year Group Badge beside it if available
  if (ygText) {
    pillX += placePillW + gap;
    ctx.fillStyle = `${theme.secondary}18`;
    drawRoundedRect(ctx, pillX, cursorY - 38, ygPillW, 56, 14);
    ctx.fill();
    ctx.strokeStyle = theme.secondary;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.direction = containsArabicText(ygText) ? 'rtl' : 'ltr';
    ctx.fillStyle = theme.primary;
    ctx.font = `700 24px ${sansFont}`;
    ctx.fillText(ygText, pillX + ygPillW / 2, cursorY - 9);
  }
  ctx.restore();

  cursorY += 92;

  const certHeading = isCustom
    ? cert.title || (lang === 'ar' ? 'شهادة تقدير وتفوق' : 'Certificate of Achievement')
    : lang === 'ar'
      ? 'شهادة التفوق الأسبوعي'
      : 'Certificate of Achievement';

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.direction = containsArabicText(certHeading) ? 'rtl' : 'ltr';
  const titleFit = fitCenteredText(ctx, certHeading, W - 320, 800, 68, 36, displayFont);
  ctx.font = titleFit.font;
  ctx.fillStyle = theme.primary;
  ctx.fillText(titleFit.text, W / 2, cursorY);
  ctx.restore();

  cursorY += 72;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
  ctx.fillStyle = '#475569';
  ctx.font = `600 27px ${sansFont}`;
  ctx.fillText(
    lang === 'ar' ? 'تُمنح هذه الشهادة بكل فخر واعتزاز إلى الطالب / الطالبة' : 'THIS CERTIFICATE IS PROUDLY PRESENTED TO',
    W / 2,
    cursorY,
  );
  ctx.restore();

  // 4. Student Name (prominent in school secondary theme + accent underline)
  cursorY += 108;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.direction = containsArabicText(cert.student_name) ? 'rtl' : 'ltr';
  const nameFit = fitCenteredText(ctx, cert.student_name, W - 320, 800, 82, 42, displayFont);
  ctx.font = nameFit.font;
  ctx.fillStyle = theme.secondary;
  ctx.fillText(nameFit.text, W / 2, cursorY);

  const nameLineW = Math.min(920, Math.max(420, ctx.measureText(nameFit.text).width + 80));
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(W / 2 - nameLineW / 2, cursorY + 24);
  ctx.lineTo(W / 2 + nameLineW / 2, cursorY + 24);
  ctx.stroke();
  ctx.restore();

  // 5. Achievement Reason & Rank Standing
  cursorY += 94;
  ctx.save();
  ctx.textAlign = 'center';
  if (isCustom) {
    const reasonText =
      cert.reason?.trim() ||
      (lang === 'ar'
        ? 'تقديراً للالتزام والاجتهاد والتقدم الأكاديمي المتميز.'
        : 'For outstanding dedication, effort, and academic progress.');
    ctx.direction = containsArabicText(reasonText) ? 'rtl' : 'ltr';
    ctx.font = `600 31px ${sansFont}`;
    ctx.fillStyle = '#1E293B';
    const lines = wrapCenteredLines(ctx, reasonText, W - 440, 2);
    lines.forEach((line, idx) => {
      ctx.fillText(line, W / 2, cursorY + idx * 44);
    });

    const standingPhrase =
      lang === 'ar'
        ? `${formatRankPlaceLabel(effectiveRank, 'ar', tied)} · ${cert.questions_solved} أسئلة محلولة${typeof cert.score === 'number' ? ` · ${cert.score} نقطة` : ''}`
        : `${formatRankPlaceLabel(effectiveRank, 'en', tied)}  ·  ${cert.questions_solved} solved${typeof cert.score === 'number' ? `  ·  ${cert.score} pts` : ''}`;
    ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
    ctx.font = `800 30px ${displayFont}`;
    ctx.fillStyle = theme.primary;
    ctx.fillText(standingPhrase, W / 2, cursorY + Math.max(1, lines.length) * 44 + 26);
  } else {
    const rankPhrase =
      lang === 'ar'
        ? `لحصوله على ${formatRankPlaceLabel(effectiveRank, 'ar', tied)} في التحدي الأسبوعي${cert.year_group ? ` (${cert.year_group})` : ''}`
        : `For earning ${tied ? 'shared ' : ''}${placeWord(effectiveRank)} place (#${effectiveRank}) in the weekly challenge${cert.year_group ? ` (${cert.year_group})` : ''}`;
    ctx.direction = containsArabicText(rankPhrase) ? 'rtl' : 'ltr';
    ctx.font = `600 31px ${sansFont}`;
    ctx.fillStyle = '#1E293B';
    ctx.fillText(rankPhrase, W / 2, cursorY);

    const statsPhrase =
      lang === 'ar'
        ? `إجمالي الأسئلة المحلولة: ${cert.questions_solved}${typeof cert.score === 'number' ? `  ·  ${cert.score} نقطة` : ''}`
        : `${cert.questions_solved} questions solved${typeof cert.score === 'number' ? `  ·  ${cert.score} pts` : ''}`;
    ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
    ctx.font = `800 38px ${displayFont}`;
    ctx.fillStyle = theme.primary;
    ctx.fillText(statsPhrase, W / 2, cursorY + 62);
  }
  ctx.restore();

  // 6. Bottom Ceremonial Footer: QR Code (left), Date & School Seal (center), Signature (right)
  const footerY = 1230;

  // Bottom-Left: School App QR Code Card
  const qrSize = 216;
  const qrX = 120;
  const qrY = footerY + 26;
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, qrX, qrY, qrSize, qrSize, 18);
  ctx.fill();
  ctx.strokeStyle = theme.secondary;
  ctx.lineWidth = 4;
  ctx.stroke();

  if (qrImg) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrImg, qrX + 14, qrY + 14, qrSize - 28, qrSize - 28);
  }
  ctx.restore();

  ctx.save();
  const qrTextX = qrX + qrSize + 24;
  ctx.textAlign = 'left';
  ctx.direction = 'ltr';
  ctx.fillStyle = theme.primary;
  ctx.font = `800 22px ${displayFont}`;
  ctx.fillText(lang === 'ar' ? 'امسح الكود لتطبيق المدرسة' : 'Scan for School App', qrTextX, qrY + 72);

  ctx.fillStyle = theme.secondary;
  ctx.font = `600 18px ${sansFont}`;
  ctx.fillText(
    lang === 'ar' ? 'متابعة ولي الأمر والشهادات' : 'Verify & Follow Student Progress',
    qrTextX,
    qrY + 106,
  );

  const urlFit = fitCenteredText(ctx, compactUrl, 440, 600, 16, 12, monoFont);
  ctx.font = urlFit.font;
  ctx.fillStyle = '#475569';
  ctx.fillText(urlFit.text, qrTextX, qrY + 142);
  ctx.restore();

  // Bottom-Center: Date, School Name & Campfire badge
  ctx.save();
  ctx.textAlign = 'center';
  ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
  const dateLabel = isCustom
    ? lang === 'ar'
      ? `تاريخ المنح: ${new Date(cert.week_start).toLocaleDateString()}`
      : `Awarded on ${new Date(cert.week_start).toLocaleDateString()}`
    : lang === 'ar'
      ? `أسبوع ${new Date(cert.week_start).toLocaleDateString()} – ${new Date(cert.week_end).toLocaleDateString()}`
      : `Week of ${new Date(cert.week_start).toLocaleDateString()} – ${new Date(cert.week_end).toLocaleDateString()}`;
  ctx.fillStyle = '#334155';
  ctx.font = `700 22px ${sansFont}`;
  ctx.fillText(dateLabel, W / 2 + 80, qrY + 128);

  ctx.fillStyle = theme.secondary;
  ctx.font = `700 18px ${sansFont}`;
  const verifiedFit = fitCenteredText(
    ctx,
    `${(cert.school_name || 'SCHOOL').toUpperCase()} · VERIFIED`,
    440,
    700,
    18,
    13,
    sansFont,
  );
  ctx.font = verifiedFit.font;
  ctx.fillText(verifiedFit.text, W / 2 + 80, qrY + 168);
  ctx.restore();

  // Bottom-Right: Signature Line & Awarded By
  const sigCenterX = W - 340;
  const sigLineY = qrY + 116;
  ctx.save();
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(sigCenterX - 210, sigLineY);
  ctx.lineTo(sigCenterX + 210, sigLineY);
  ctx.stroke();

  ctx.textAlign = 'center';
  const signerName = cert.awarded_by_name || 'School Principal / Owner';
  ctx.direction = containsArabicText(signerName) ? 'rtl' : 'ltr';
  const sigFit = fitCenteredText(ctx, signerName, 410, 700, 26, 18, displayFont);
  ctx.font = sigFit.font;
  ctx.fillStyle = theme.primary;
  ctx.fillText(sigFit.text, sigCenterX, sigLineY + 42);

  ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
  ctx.fillStyle = '#475569';
  ctx.font = `600 19px ${sansFont}`;
  ctx.fillText(
    `${lang === 'ar' ? 'مُعتمد من' : 'Authorized Signature'} · ${new Date(cert.generated_at).toLocaleDateString()}`,
    sigCenterX,
    sigLineY + 76,
  );
  ctx.restore();

  // 7. Embed high-DPI A4 landscape image in jsPDF and download
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageDataUrl = canvas.toDataURL('image/jpeg', 0.94);
  doc.addImage(pageDataUrl, 'JPEG', 0, 0, 297, 210);

  const safe =
    cert.student_name.replace(/[^a-zA-Z0-9\u0600-\u06FF]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') ||
    'student';
  doc.save(`certificate-${safe}-place${effectiveRank}-${cert.week_start}.pdf`);
}

export function exportClassDashboardExcel(students: UserProfile[], schoolName?: string): void {
  const ranked = assignPlaces(students);
  const rows = ranked.map((s) => ({
    Rank: s.rank,
    Student: s.full_name,
    Username: s.username || '',
    School: s.school_name || '',
    'Questions Solved': s.questions_solved,
    Score: s.score,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [{ wch: 6 }, { wch: 26 }, { wch: 18 }, { wch: 28 }, { wch: 16 }, { wch: 10 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Class Dashboard');
  XLSX.writeFile(wb, `class-dashboard-${schoolName || 'class'}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportClassDashboardPDF(students: UserProfile[], teacherName: string, schoolName?: string): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 41, 66);
  doc.text('Class Dashboard', 14, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(`Teacher: ${teacherName}`, 14, 28);
  doc.text(`School: ${schoolName || '—'}`, 14, 33);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 38);

  const ranked = assignPlaces(students);
  const body = ranked.map((s) => [s.rank, s.full_name, s.username || '', s.school_name || '', s.questions_solved, s.score]);
  autoTable(doc, {
    startY: 46,
    head: [['Rank', 'Student', 'Username', 'School', 'Solved', 'Score']],
    body,
    theme: 'grid',
    headStyles: { fillColor: [15, 41, 66], textColor: 255, fontStyle: 'bold' },
    styles: { fontSize: 9, cellPadding: 2 },
  });
  doc.save(`class-dashboard-${schoolName || 'class'}-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportJsonToExcel(rows: Record<string, unknown>[], sheetName: string, fileName: string): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), sheetName);
  XLSX.writeFile(wb, fileName);
}
