import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { resolveSafeUploadImageUrl, resolveSchoolTheme } from './schoolPwa';

export interface StudentLoginCardItem {
  full_name: string;
  role?: 'student' | 'teacher' | 'staff' | 'admin';
  year_group?: string | null;
  class_name?: string | null;
  staff_title?: string | null;
  subjects_label?: string | null;
  username?: string | null;
  password?: string | null;
}

export interface GenerateStudentCardsPdfOptions {
  cards: StudentLoginCardItem[];
  platformUrl: string;
  schoolName?: string | null;
  schoolLogoUrl?: string | null;
  schoolBackgroundUrl?: string | null;
  schoolThemePrimary?: string | null;
  schoolThemeSecondary?: string | null;
  schoolThemeAccent?: string | null;
  cardRole?: 'student' | 'teacher';
  lang?: 'en' | 'ar';
  filename?: string;
}

const A4_PX_WIDTH = 1654; // 200 DPI A4 width
const A4_PX_HEIGHT = 2339; // 200 DPI A4 height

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
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image load failed'));
        el.src = objectUrl;
      });
      return img;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(15, 41, 66, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(15, 41, 66, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getSchoolMonogram(name?: string | null): string {
  const words = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'S';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
}

async function loadQrImageElement(url: string, darkColor = '#0F2942'): Promise<HTMLImageElement | null> {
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
      el.onerror = () => reject(new Error('QR image load failed'));
      el.src = dataUrl;
    });
  } catch {
    return null;
  }
}

function drawRoundedRectPath(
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

function fitTextWithinWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontWeight: number,
  startSize: number,
  minSize: number,
  fontFamily: string,
): { text: string; font: string } {
  const clean = text.trim() || '—';
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
    if (ctx.measureText(clean).width <= maxWidth) {
      return { text: clean, font: ctx.font };
    }
    size -= 1;
  }
  ctx.font = `${fontWeight} ${minSize}px ${fontFamily}`;
  let truncated = clean;
  while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return {
    text: truncated === clean ? clean : `${truncated}…`,
    font: ctx.font,
  };
}

function drawAlignedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  leftX: number,
  rightX: number,
  y: number,
  maxWidth: number,
  fontWeight: number,
  startSize: number,
  minSize: number,
  fontFamily: string,
  color: string,
  forceLtr = false,
): void {
  const isRtl = !forceLtr && containsArabic(text);
  const fitted = fitTextWithinWidth(ctx, text, maxWidth, fontWeight, startSize, minSize, fontFamily);
  ctx.save();
  ctx.font = fitted.font;
  ctx.fillStyle = color;
  ctx.textBaseline = 'alphabetic';
  if (isRtl) {
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillText(fitted.text, rightX, y);
  } else {
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillText(fitted.text, leftX, y);
  }
  ctx.restore();
}

export async function generateStudentCardsPdf(options: GenerateStudentCardsPdfOptions): Promise<void> {
  const {
    cards,
    platformUrl,
    schoolName,
    schoolLogoUrl,
    schoolBackgroundUrl,
    schoolThemePrimary,
    schoolThemeSecondary,
    schoolThemeAccent,
    cardRole = 'student',
    lang = 'en',
    filename,
  } = options;

  if (!cards || cards.length === 0) {
    throw new Error(
      lang === 'ar'
        ? cardRole === 'teacher'
          ? 'لا يوجد معلمون لإنشاء البطاقات.'
          : 'لا يوجد طلاب لإنشاء البطاقات.'
        : cardRole === 'teacher'
          ? 'No teachers selected for cards.'
          : 'No students selected for cards.',
    );
  }

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed cleanly even if FontFaceSet check fails
    }
  }

  const theme = resolveSchoolTheme({
    theme_primary: schoolThemePrimary,
    theme_secondary: schoolThemeSecondary,
    theme_accent: schoolThemeAccent,
  });
  const safeBgUrl = resolveSafeUploadImageUrl(schoolBackgroundUrl);
  const safeLogoUrl = resolveSafeUploadImageUrl(schoolLogoUrl) || (schoolLogoUrl?.trim() || null);
  const resolvedSchoolTitle =
    (schoolName && schoolName.trim()) ||
    (lang === 'ar' ? 'بوابة المدرسة الرسمية' : 'Official School Portal');

  const normalizedUrl = (platformUrl || window.location.origin).trim() || window.location.origin;
  const [schoolLogo, schoolBgImg, qrImg] = await Promise.all([
    safeLogoUrl ? loadImageElement(safeLogoUrl) : Promise.resolve(null),
    safeBgUrl ? loadImageElement(safeBgUrl) : Promise.resolve(null),
    loadQrImageElement(normalizedUrl, theme.primary),
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const cardsPerPage = 8; // 2 columns x 4 rows
  const cols = 2;
  const rows = 4;
  const marginX = 56;
  const marginY = 64;
  const gapX = 36;
  const gapY = 32;
  const cardW = Math.floor((A4_PX_WIDTH - marginX * 2 - gapX) / cols); // ~753
  const cardH = Math.floor((A4_PX_HEIGHT - marginY * 2 - gapY * (rows - 1)) / rows); // ~528

  const sansFont = "'Plus Jakarta Sans', 'Cairo', 'Noto Sans Arabic', system-ui, sans-serif";
  const displayFont = "'Outfit', 'Cairo', 'Noto Sans Arabic', system-ui, sans-serif";
  const monoFont = "'JetBrains Mono', ui-monospace, monospace";
  const compactUrlLabel = normalizedUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');

  const totalPages = Math.ceil(cards.length / cardsPerPage);
  const canvas = document.createElement('canvas');
  canvas.width = A4_PX_WIDTH;
  canvas.height = A4_PX_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available.');
  }

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
    if (pageIdx > 0) {
      doc.addPage('a4', 'portrait');
    }

    // White A4 sheet background
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, A4_PX_WIDTH, A4_PX_HEIGHT);

    // Subtle cut guides between cards
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 8]);
    const centerX = marginX + cardW + gapX / 2;
    ctx.beginPath();
    ctx.moveTo(centerX, marginY - 18);
    ctx.lineTo(centerX, A4_PX_HEIGHT - marginY + 18);
    ctx.stroke();

    for (let r = 1; r < rows; r += 1) {
      const cutY = marginY + r * cardH + (r - 0.5) * gapY;
      ctx.beginPath();
      ctx.moveTo(marginX - 18, cutY);
      ctx.lineTo(A4_PX_WIDTH - marginX + 18, cutY);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    const slice = cards.slice(pageIdx * cardsPerPage, (pageIdx + 1) * cardsPerPage);

    slice.forEach((card, slotIdx) => {
      const isTeacherCard =
        cardRole === 'teacher' || card.role === 'teacher' || card.role === 'staff' || card.role === 'admin';
      const col = slotIdx % cols;
      const row = Math.floor(slotIdx / cols);
      const x = marginX + col * (cardW + gapX);
      const y = marginY + row * (cardH + gapY);

      ctx.save();
      drawRoundedRectPath(ctx, x, y, cardW, cardH, 22);
      ctx.clip();

      // Card body with subtle school-themed grid and optional translucent school background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y, cardW, cardH);

      if (schoolBgImg) {
        ctx.save();
        ctx.globalAlpha = 0.1;
        const scale = Math.max(cardW / schoolBgImg.width, cardH / schoolBgImg.height);
        const dw = schoolBgImg.width * scale;
        const dh = schoolBgImg.height * scale;
        ctx.drawImage(schoolBgImg, x + (cardW - dw) / 2, y + (cardH - dh) / 2, dw, dh);
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.fillRect(x, y, cardW, cardH);
        ctx.restore();
      }

      ctx.strokeStyle = hexToRgba(theme.primary, 0.05);
      ctx.lineWidth = 1;
      for (let gx = x; gx <= x + cardW; gx += 28) {
        ctx.beginPath();
        ctx.moveTo(gx, y);
        ctx.lineTo(gx, y + cardH);
        ctx.stroke();
      }
      for (let gy = y; gy <= y + cardH; gy += 28) {
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.lineTo(x + cardW, gy);
        ctx.stroke();
      }

      // Header Banner (School theme primary -> secondary gradient)
      const headerH = 104;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cardW, headerH);
      ctx.clip();
      const grad = ctx.createLinearGradient(x, y, x + cardW, y + headerH);
      grad.addColorStop(0, theme.primary);
      grad.addColorStop(1, theme.secondary);
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, cardW, headerH);

      if (schoolBgImg) {
        ctx.globalAlpha = 0.18;
        const scale = Math.max(cardW / schoolBgImg.width, headerH / schoolBgImg.height);
        const dw = schoolBgImg.width * scale;
        const dh = schoolBgImg.height * scale;
        ctx.drawImage(schoolBgImg, x + (cardW - dw) / 2, y + (headerH - dh) / 2, dw, dh);
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // School theme accent line at bottom of header
      ctx.fillStyle = theme.accent;
      ctx.fillRect(x, y + headerH, cardW, 5);

      // School Logo ONLY (no platform logo) — clean school-initials monogram if no logo uploaded
      const logoSize = 66;
      const lx = x + 22;
      const ly = y + 19;
      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRectPath(ctx, lx, ly, logoSize, logoSize, 14);
      ctx.fill();
      ctx.clip();
      if (schoolLogo) {
        const pad = 5;
        ctx.drawImage(schoolLogo, lx + pad, ly + pad, logoSize - pad * 2, logoSize - pad * 2);
      } else {
        const monoGrad = ctx.createLinearGradient(lx, ly, lx + logoSize, ly + logoSize);
        monoGrad.addColorStop(0, hexToRgba(theme.primary, 0.12));
        monoGrad.addColorStop(1, hexToRgba(theme.secondary, 0.18));
        ctx.fillStyle = monoGrad;
        ctx.fillRect(lx, ly, logoSize, logoSize);
        ctx.fillStyle = theme.primary;
        ctx.font = `800 24px ${displayFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.direction = 'ltr';
        ctx.fillText(getSchoolMonogram(schoolName), lx + logoSize / 2, ly + logoSize / 2 + 1);
      }
      ctx.restore();
      ctx.strokeStyle = hexToRgba(theme.accent, 0.85);
      ctx.lineWidth = 2;
      drawRoundedRectPath(ctx, lx, ly, logoSize, logoSize, 14);
      ctx.stroke();

      const textStartX = lx + logoSize + 16;

      // Header Badge (top right)
      const badgeW = 142;
      const badgeH = 30;
      const badgeX = x + cardW - badgeW - 20;
      const badgeY = y + 18;
      ctx.fillStyle = hexToRgba(theme.accent, 0.24);
      drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 8);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(theme.accent, 0.9);
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 12px ${sansFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
      ctx.fillText(
        isTeacherCard
          ? lang === 'ar'
            ? 'بطاقة دخول المعلم'
            : 'TEACHER ACCESS'
          : lang === 'ar'
            ? 'بطاقة دخول الطالب'
            : 'STUDENT ACCESS',
        badgeX + badgeW / 2,
        badgeY + badgeH / 2 + 1,
      );

      // School Name prominent + Portal subtitle in Header
      const titleMaxW = badgeX - textStartX - 12;
      drawAlignedText(
        ctx,
        resolvedSchoolTitle,
        textStartX,
        badgeX - 12,
        y + 49,
        titleMaxW,
        800,
        22,
        14,
        displayFont,
        '#FFFFFF',
      );

      const subtitleText = isTeacherCard
        ? lang === 'ar'
          ? 'بوابة المعلمين والكادر المدرسي'
          : 'Teacher & Staff Portal Card'
        : lang === 'ar'
          ? 'حساب الطالب ومتابعة ولي الأمر'
          : 'Student & Parent Portal Card';
      drawAlignedText(
        ctx,
        subtitleText,
        textStartX,
        badgeX - 12,
        y + 77,
        titleMaxW,
        600,
        14,
        11,
        sansFont,
        'rgba(255, 255, 255, 0.88)',
      );

      // BODY LEFT ZONE: Name, Year/Title, Class/Subjects, Username/Email, Password
      const leftX = x + 24;
      const infoW = 446;
      const infoRightX = leftX + infoW;

      // 1) Student or Teacher Name
      ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
      ctx.textAlign = lang === 'ar' ? 'right' : 'left';
      ctx.fillStyle = '#64748B';
      ctx.font = `700 12px ${sansFont}`;
      ctx.fillText(
        isTeacherCard
          ? lang === 'ar'
            ? 'اسم المعلم'
            : 'TEACHER NAME'
          : lang === 'ar'
            ? 'اسم الطالب'
            : 'STUDENT NAME',
        lang === 'ar' ? infoRightX : leftX,
        y + 138,
      );

      drawAlignedText(
        ctx,
        card.full_name,
        leftX,
        infoRightX,
        y + 172,
        infoW,
        800,
        25,
        16,
        displayFont,
        '#0F172A',
      );

      // 2) Year Group / Title & Class / Subjects pills side by side
      const boxGap = 14;
      const halfW = (infoW - boxGap) / 2;
      const boxY = y + 194;
      const boxH = 74;

      // Left box
      ctx.fillStyle = hexToRgba(theme.primary, 0.03);
      drawRoundedRectPath(ctx, leftX, boxY, halfW, boxH, 12);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(theme.primary, 0.14);
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
      ctx.textAlign = lang === 'ar' ? 'right' : 'left';
      ctx.fillStyle = '#64748B';
      ctx.font = `700 11px ${sansFont}`;
      ctx.fillText(
        isTeacherCard
          ? lang === 'ar'
            ? 'الدور الوظيفي'
            : 'ROLE / TITLE'
          : lang === 'ar'
            ? 'الصف / المرحلة'
            : 'YEAR GROUP',
        lang === 'ar' ? leftX + halfW - 12 : leftX + 12,
        boxY + 22,
      );
      drawAlignedText(
        ctx,
        isTeacherCard
          ? card.staff_title?.trim() || (lang === 'ar' ? 'معلم مادة' : 'Subject Teacher')
          : card.year_group?.trim() || '—',
        leftX + 12,
        leftX + halfW - 12,
        boxY + 54,
        halfW - 24,
        700,
        16,
        11,
        sansFont,
        theme.primary,
      );

      // Right box
      const classBoxX = leftX + halfW + boxGap;
      ctx.fillStyle = hexToRgba(theme.primary, 0.03);
      drawRoundedRectPath(ctx, classBoxX, boxY, halfW, boxH, 12);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(theme.primary, 0.14);
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
      ctx.textAlign = lang === 'ar' ? 'right' : 'left';
      ctx.fillStyle = '#64748B';
      ctx.font = `700 11px ${sansFont}`;
      ctx.fillText(
        isTeacherCard
          ? lang === 'ar'
            ? 'المواد'
            : 'SUBJECTS'
          : lang === 'ar'
            ? 'الفصل'
            : 'CLASS',
        lang === 'ar' ? classBoxX + halfW - 12 : classBoxX + 12,
        boxY + 22,
      );
      drawAlignedText(
        ctx,
        isTeacherCard
          ? card.subjects_label?.trim() || (lang === 'ar' ? 'عام' : 'All Assigned')
          : card.class_name?.trim() || '—',
        classBoxX + 12,
        classBoxX + halfW - 12,
        boxY + 54,
        halfW - 24,
        700,
        16,
        11,
        sansFont,
        theme.primary,
      );

      // 3) Credentials Panel (Username/Email & Password) tinted with school theme
      const credY = y + 286;
      const credH = 214;
      ctx.fillStyle = hexToRgba(theme.secondary, 0.07);
      drawRoundedRectPath(ctx, leftX, credY, infoW, credH, 14);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(theme.secondary, 0.4);
      ctx.lineWidth = 2;
      ctx.stroke();

      // Username / Email row
      ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
      ctx.textAlign = lang === 'ar' ? 'right' : 'left';
      ctx.fillStyle = theme.secondary;
      ctx.font = `700 12px ${sansFont}`;
      ctx.fillText(
        isTeacherCard
          ? lang === 'ar'
            ? 'البريد / اسم المستخدم'
            : 'EMAIL / USERNAME'
          : lang === 'ar'
            ? 'اسم المستخدم (Username)'
            : 'USERNAME',
        lang === 'ar' ? infoRightX - 16 : leftX + 16,
        credY + 30,
      );
      const userVal = card.username?.trim() || (lang === 'ar' ? 'غير محدد بعد' : 'Not set yet');
      drawAlignedText(
        ctx,
        userVal,
        leftX + 16,
        infoRightX - 16,
        credY + 68,
        infoW - 32,
        700,
        21,
        12,
        card.username?.trim() ? monoFont : sansFont,
        card.username?.trim() ? theme.primary : '#B45309',
        Boolean(card.username?.trim()),
      );

      // Divider
      ctx.strokeStyle = hexToRgba(theme.secondary, 0.25);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(leftX + 14, credY + 96);
      ctx.lineTo(infoRightX - 14, credY + 96);
      ctx.stroke();

      // Password row
      ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
      ctx.textAlign = lang === 'ar' ? 'right' : 'left';
      ctx.fillStyle = theme.secondary;
      ctx.font = `700 12px ${sansFont}`;
      ctx.fillText(
        lang === 'ar' ? 'كلمة المرور (Password)' : 'PASSWORD',
        lang === 'ar' ? infoRightX - 16 : leftX + 16,
        credY + 126,
      );
      const hasPlainPw = Boolean(card.password && card.password.trim());
      const pwVal = hasPlainPw
        ? card.password!.trim()
        : lang === 'ar'
          ? 'كلمة المرور الحالية (أو أعد التعيين)'
          : 'Existing password (or reset login)';
      drawAlignedText(
        ctx,
        pwVal,
        leftX + 16,
        infoRightX - 16,
        credY + 166,
        infoW - 32,
        700,
        hasPlainPw ? 22 : 14,
        11,
        hasPlainPw ? monoFont : sansFont,
        hasPlainPw ? theme.primary : '#64748B',
        hasPlainPw,
      );

      // Tiny bottom helper inside credentials panel
      ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
      ctx.textAlign = lang === 'ar' ? 'right' : 'left';
      ctx.fillStyle = theme.secondary;
      ctx.font = `600 11px ${sansFont}`;
      ctx.fillText(
        isTeacherCard
          ? lang === 'ar'
            ? 'سجّل الدخول من تبويب المعلم / الإدارة باستخدام البريد وكلمة المرور'
            : 'Sign in via Staff / Parent tab using this email and password'
          : lang === 'ar'
            ? 'يدخل ولي الأمر عبر رابط المنصة باستخدام اسم مستخدم الطالب'
            : 'Parents can link this username on the school portal to follow progress',
        lang === 'ar' ? infoRightX - 16 : leftX + 16,
        credY + 198,
      );

      // BODY RIGHT ZONE: QR Code Card for School Portal Link
      const qrBoxSize = 204;
      const qrZoneCenterX = x + leftX - x + infoW + 24 + (cardW - (24 + infoW + 24) - 20) / 2;
      const qrBoxX = Math.round(qrZoneCenterX - qrBoxSize / 2);
      const qrBoxY = y + 148;

      ctx.fillStyle = '#FFFFFF';
      drawRoundedRectPath(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 16);
      ctx.fill();
      ctx.strokeStyle = theme.secondary;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      if (qrImg) {
        const pad = 12;
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(qrImg, qrBoxX + pad, qrBoxY + pad, qrBoxSize - pad * 2, qrBoxSize - pad * 2);
        ctx.restore();
      }

      // QR Caption centered below QR box
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
      ctx.fillStyle = theme.primary;
      ctx.font = `800 14px ${sansFont}`;
      ctx.fillText(
        lang === 'ar' ? 'امسح الكود لتطبيق المدرسة' : 'Scan for School Portal',
        qrZoneCenterX,
        qrBoxY + qrBoxSize + 30,
      );

      ctx.fillStyle = theme.secondary;
      ctx.font = `600 12px ${sansFont}`;
      ctx.fillText(
        isTeacherCard
          ? lang === 'ar'
            ? 'بوابة المعلمين والمدرسة'
            : 'Teacher & Staff Portal'
          : lang === 'ar'
            ? 'دخول الطالب ومتابعة ولي الأمر'
            : 'Parent & Student Portal',
        qrZoneCenterX,
        qrBoxY + qrBoxSize + 52,
      );

      ctx.direction = 'ltr';
      const urlFitted = fitTextWithinWidth(ctx, compactUrlLabel, 224, 600, 11, 9, monoFont);
      ctx.font = urlFitted.font;
      ctx.fillStyle = '#64748B';
      ctx.fillText(urlFitted.text, qrZoneCenterX, qrBoxY + qrBoxSize + 76);

      ctx.restore();

      // Card outer border tinted with school primary theme
      ctx.save();
      drawRoundedRectPath(ctx, x, y, cardW, cardH, 22);
      ctx.strokeStyle = hexToRgba(theme.primary, 0.35);
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    });

    // Footer instruction per page using school name (no Campfire branding)
    ctx.save();
    ctx.fillStyle = hexToRgba(theme.primary, 0.72);
    ctx.font = `600 14px ${sansFont}`;
    ctx.textAlign = 'center';
    ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
    const footerText =
      lang === 'ar'
        ? `${resolvedSchoolTitle} · قص عند الخطوط المتقطعة · صفحة ${pageIdx + 1} من ${totalPages}`
        : `${resolvedSchoolTitle} · Cut along dashed lines · Page ${pageIdx + 1} of ${totalPages}`;
    ctx.fillText(footerText, A4_PX_WIDTH / 2, A4_PX_HEIGHT - 24);
    ctx.restore();

    const pageDataUrl = canvas.toDataURL('image/jpeg', 0.94);
    doc.addImage(pageDataUrl, 'JPEG', 0, 0, 210, 297);
  }

  const safeDate = new Date().toISOString().slice(0, 10);
  const defaultPrefix = cardRole === 'teacher' ? 'teacher-login-cards' : 'student-login-cards';
  doc.save(filename || `${defaultPrefix}-${safeDate}.pdf`);
}
