import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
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

async function loadQrCodeElement(url: string): Promise<HTMLImageElement | null> {
  try {
    const dataUrl = await QRCode.toDataURL(url, {
      width: 340,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F2942',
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
  const isCustom = cert.certificate_type === 'custom' || cert.rank <= 0;
  const tied =
    !isCustom &&
    allCerts.some(
      (x) =>
        x.id !== cert.id &&
        x.week_start === cert.week_start &&
        x.rank === cert.rank &&
        (x.year_group || '') === (cert.year_group || ''),
    );

  const lang: 'en' | 'ar' =
    options.lang ||
    (containsArabicText(cert.student_name) || containsArabicText(cert.title) || containsArabicText(cert.reason)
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

  const [platformLogo, schoolLogo, qrImg] = await Promise.all([
    loadImageElementSafe('/icon.svg').then((img) => img || loadImageElementSafe('/pwa-192x192.png')),
    cert.school_logo_url ? loadImageElementSafe(cert.school_logo_url) : Promise.resolve(null),
    loadQrCodeElement(platformUrl),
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

  // 1. Soft Campfire paper & subtle math-grid background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(29, 78, 216, 0.035)';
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

  // White inner certificate sheet
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, 38, 38, W - 76, H - 76, 28);
  ctx.fill();

  // Outer Navy frame + Inner Amber Gold border
  ctx.strokeStyle = '#0F2942';
  ctx.lineWidth = 16;
  drawRoundedRect(ctx, 38, 38, W - 76, H - 76, 28);
  ctx.stroke();

  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 60, 60, W - 120, H - 120, 20);
  ctx.stroke();

  // 2. Top Theme Banner (Campfire Navy -> Teal gradient + Amber stripe)
  const bannerX = 82;
  const bannerY = 82;
  const bannerW = W - 164;
  const bannerH = 196;
  ctx.save();
  drawRoundedRect(ctx, bannerX, bannerY, bannerW, bannerH, 16);
  ctx.clip();
  const headerGrad = ctx.createLinearGradient(bannerX, bannerY, bannerX + bannerW, bannerY + bannerH);
  headerGrad.addColorStop(0, '#0F2942');
  headerGrad.addColorStop(0.55, '#0F5257');
  headerGrad.addColorStop(1, '#0D9488');
  ctx.fillStyle = headerGrad;
  ctx.fillRect(bannerX, bannerY, bannerW, bannerH);

  // Subtle decorative glow circle on banner
  const glow = ctx.createRadialGradient(W / 2, bannerY + bannerH / 2, 20, W / 2, bannerY + bannerH / 2, 520);
  glow.addColorStop(0, 'rgba(245, 158, 11, 0.18)');
  glow.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(bannerX, bannerY, bannerW, bannerH);

  // Bottom amber accent bar on banner
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(bannerX, bannerY + bannerH - 8, bannerW, 8);
  ctx.restore();

  // Left: Campfire Platform Logo (/icon.svg)
  if (platformLogo) {
    const lSize = 128;
    const lx = bannerX + 42;
    const ly = bannerY + 30;
    ctx.save();
    drawRoundedRect(ctx, lx, ly, lSize, lSize, 26);
    ctx.clip();
    ctx.drawImage(platformLogo, lx, ly, lSize, lSize);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, lx, ly, lSize, lSize, 26);
    ctx.stroke();
  }

  // Right: School Logo badge OR Campfire Gold Crest
  const rightLogoSize = 124;
  const rx = bannerX + bannerW - rightLogoSize - 42;
  const ry = bannerY + 32;
  if (schoolLogo) {
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, rx, ry, rightLogoSize, rightLogoSize, 22);
    ctx.fill();
    ctx.clip();
    ctx.drawImage(schoolLogo, rx + 10, ry + 10, rightLogoSize - 20, rightLogoSize - 20);
    ctx.restore();
  } else {
    // Symmetric Campfire Honor Crest on right
    ctx.save();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.2)';
    drawRoundedRect(ctx, rx, ry, rightLogoSize, rightLogoSize, 24);
    ctx.fill();
    ctx.strokeStyle = '#FDE047';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FEF08A';
    ctx.font = `800 ${isCustom ? 36 : 44}px ${displayFont}`;
    ctx.fillText(isCustom ? '★' : `#${cert.rank}`, rx + rightLogoSize / 2, ry + rightLogoSize / 2 + 2);
    ctx.restore();
  }

  // Banner Center Title (Brand + School Name)
  const bannerCenterMaxW = bannerW - 440;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.direction = 'ltr';
  ctx.fillStyle = '#FDE047';
  ctx.font = `800 26px ${displayFont}`;
  ctx.fillText('CAMPFIRE LEARNING ARENA', W / 2, bannerY + 76);

  const schoolLabel = (cert.school_name || 'Campfire School Portal').toUpperCase();
  ctx.direction = containsArabicText(schoolLabel) ? 'rtl' : 'ltr';
  const schoolFit = fitCenteredText(ctx, schoolLabel, bannerCenterMaxW, 800, 38, 22, displayFont);
  ctx.font = schoolFit.font;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(schoolFit.text, W / 2, bannerY + 132);
  ctx.restore();

  // 3. Certificate Title & Year Group Badge
  let cursorY = 368;
  if (cert.year_group) {
    const ygText = cert.year_group.trim();
    ctx.save();
    ctx.font = `700 24px ${sansFont}`;
    const ygWidth = Math.min(720, Math.max(260, ctx.measureText(ygText).width + 72));
    const ygX = W / 2 - ygWidth / 2;
    ctx.fillStyle = '#F0FDFA';
    drawRoundedRect(ctx, ygX, cursorY - 38, ygWidth, 54, 14);
    ctx.fill();
    ctx.strokeStyle = '#5EEAD4';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = containsArabicText(ygText) ? 'rtl' : 'ltr';
    ctx.fillStyle = '#0F5257';
    ctx.fillText(ygText, W / 2, cursorY - 10);
    ctx.restore();
    cursorY += 86;
  } else {
    cursorY += 20;
  }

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
  ctx.fillStyle = '#0F2942';
  ctx.fillText(titleFit.text, W / 2, cursorY);
  ctx.restore();

  cursorY += 74;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
  ctx.fillStyle = '#64748B';
  ctx.font = `600 27px ${sansFont}`;
  ctx.fillText(
    lang === 'ar' ? 'تُمنح هذه الشهادة بكل فخر واعتزاز إلى الطالب / الطالبة' : 'THIS CERTIFICATE IS PROUDLY PRESENTED TO',
    W / 2,
    cursorY,
  );
  ctx.restore();

  // 4. Student Name (prominent + amber underline accent)
  cursorY += 108;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.direction = containsArabicText(cert.student_name) ? 'rtl' : 'ltr';
  const nameFit = fitCenteredText(ctx, cert.student_name, W - 320, 800, 82, 42, displayFont);
  ctx.font = nameFit.font;
  ctx.fillStyle = '#0D9488';
  ctx.fillText(nameFit.text, W / 2, cursorY);

  const nameLineW = Math.min(920, Math.max(420, ctx.measureText(nameFit.text).width + 80));
  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(W / 2 - nameLineW / 2, cursorY + 24);
  ctx.lineTo(W / 2 + nameLineW / 2, cursorY + 24);
  ctx.stroke();
  ctx.restore();

  // 5. Reason / Achievement Details
  cursorY += 96;
  ctx.save();
  ctx.textAlign = 'center';
  if (isCustom) {
    const reasonText =
      cert.reason?.trim() ||
      (lang === 'ar'
        ? 'تقديراً للالتزام والاجتهاد والتقدم الأكاديمي المتميز.'
        : 'For outstanding dedication, effort, and academic progress.');
    ctx.direction = containsArabicText(reasonText) ? 'rtl' : 'ltr';
    ctx.font = `600 32px ${sansFont}`;
    ctx.fillStyle = '#1E293B';
    const lines = wrapCenteredLines(ctx, reasonText, W - 440, 3);
    lines.forEach((line, idx) => {
      ctx.fillText(line, W / 2, cursorY + idx * 46);
    });
  } else {
    const rankPhrase =
      lang === 'ar'
        ? `لحصوله على المركز ${tied ? 'المشترك ' : ''}رقم #${cert.rank} في التحدي الأسبوعي${cert.year_group ? ` (${cert.year_group})` : ''}`
        : `For earning ${tied ? 'shared ' : ''}${placeWord(cert.rank)} place in the weekly challenge${cert.year_group ? ` (${cert.year_group})` : ''}`;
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
    ctx.fillStyle = '#D97706';
    ctx.fillText(statsPhrase, W / 2, cursorY + 62);
  }
  ctx.restore();

  // 6. Bottom Ceremonial Footer: QR Code (left), Date Seal (center), Signature (right)
  const footerY = 1230;

  // Bottom-Left: Platform QR Code Card
  const qrSize = 216;
  const qrX = 120;
  const qrY = footerY + 26;
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, qrX, qrY, qrSize, qrSize, 18);
  ctx.fill();
  ctx.strokeStyle = '#0D9488';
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
  ctx.fillStyle = '#0F2942';
  ctx.font = `800 22px ${displayFont}`;
  ctx.fillText(lang === 'ar' ? 'امسح الكود للدخول للمنصة' : 'Scan for Campfire Portal', qrTextX, qrY + 72);

  ctx.fillStyle = '#0F766E';
  ctx.font = `600 18px ${sansFont}`;
  ctx.fillText(
    lang === 'ar' ? 'متابعة ولي الأمر والشهادات' : 'Verify & Follow Student Progress',
    qrTextX,
    qrY + 106,
  );

  const urlFit = fitCenteredText(ctx, compactUrl, 440, 600, 16, 12, monoFont);
  ctx.font = urlFit.font;
  ctx.fillStyle = '#64748B';
  ctx.fillText(urlFit.text, qrTextX, qrY + 142);
  ctx.restore();

  // Bottom-Center: Date & Award Period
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
  ctx.fillStyle = '#475569';
  ctx.font = `700 22px ${sansFont}`;
  ctx.fillText(dateLabel, W / 2 + 80, qrY + 136);
  ctx.fillStyle = '#0D9488';
  ctx.font = `600 18px ${sansFont}`;
  ctx.fillText('CAMPFIRE VERIFIED', W / 2 + 80, qrY + 172);
  ctx.restore();

  // Bottom-Right: Signature Line & Awarded By
  const sigCenterX = W - 340;
  const sigLineY = qrY + 116;
  ctx.save();
  ctx.strokeStyle = '#0F2942';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(sigCenterX - 210, sigLineY);
  ctx.lineTo(sigCenterX + 210, sigLineY);
  ctx.stroke();

  ctx.textAlign = 'center';
  const signerName = cert.awarded_by_name || 'Platform Owner';
  ctx.direction = containsArabicText(signerName) ? 'rtl' : 'ltr';
  const sigFit = fitCenteredText(ctx, signerName, 410, 700, 26, 18, displayFont);
  ctx.font = sigFit.font;
  ctx.fillStyle = '#0F2942';
  ctx.fillText(sigFit.text, sigCenterX, sigLineY + 42);

  ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
  ctx.fillStyle = '#64748B';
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
  doc.save(
    isCustom
      ? `certificate-${safe}-${cert.week_start}.pdf`
      : `certificate-${safe}-rank${cert.rank}-${cert.week_start}.pdf`,
  );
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
