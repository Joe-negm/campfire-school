import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';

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

async function loadQrImageElement(url: string): Promise<HTMLImageElement | null> {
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

  const normalizedUrl = (platformUrl || window.location.origin).trim() || window.location.origin;
  const [platformLogo, schoolLogo, qrImg] = await Promise.all([
    loadImageElement('/icon.svg').then((img) => img || loadImageElement('/pwa-192x192.png')),
    schoolLogoUrl ? loadImageElement(schoolLogoUrl) : Promise.resolve(null),
    loadQrImageElement(normalizedUrl),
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

      // Subtle card body with Campfire faint math-grid background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y, cardW, cardH);

      ctx.strokeStyle = 'rgba(29, 78, 216, 0.04)';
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

      // Header Banner (Campfire Navy -> Teal gradient matching /icon.svg)
      const headerH = 104;
      const grad = ctx.createLinearGradient(x, y, x + cardW, y + headerH);
      grad.addColorStop(0, '#0F2942');
      grad.addColorStop(0.55, '#0F5257');
      grad.addColorStop(1, '#0D9488');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, cardW, headerH);

      // Amber accent line at bottom of header
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(x, y + headerH, cardW, 4);

      // Platform Logo & Optional School Logo
      let textStartX = x + 24;
      if (platformLogo) {
        const logoSize = 64;
        const lx = x + 22;
        const ly = y + 20;
        ctx.save();
        drawRoundedRectPath(ctx, lx, ly, logoSize, logoSize, 14);
        ctx.clip();
        ctx.drawImage(platformLogo, lx, ly, logoSize, logoSize);
        ctx.restore();
        textStartX = lx + logoSize + 14;
      }

      if (schoolLogo) {
        const sSize = 60;
        const sx = textStartX;
        const sy = y + 22;
        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        drawRoundedRectPath(ctx, sx, sy, sSize, sSize, 12);
        ctx.fill();
        ctx.clip();
        ctx.drawImage(schoolLogo, sx + 4, sy + 4, sSize - 8, sSize - 8);
        ctx.restore();
        textStartX = sx + sSize + 14;
      }

      // Header Badge (top right)
      const badgeW = 136;
      const badgeH = 30;
      const badgeX = x + cardW - badgeW - 20;
      const badgeY = y + 18;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.2)';
      drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#FEF08A';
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

      // Brand + School subtitle in Header
      const titleMaxW = badgeX - textStartX - 12;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      const brandFitted = fitTextWithinWidth(
        ctx,
        'Campfire Learning Arena',
        titleMaxW,
        800,
        22,
        15,
        displayFont,
      );
      ctx.font = brandFitted.font;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(brandFitted.text, textStartX, y + 48);

      const subtitleText =
        (schoolName && schoolName.trim()) ||
        (isTeacherCard
          ? lang === 'ar'
            ? 'حساب المعلم وبوابة المدرسة'
            : 'Teacher & Staff Portal Card'
          : lang === 'ar'
            ? 'حساب الطالب ومتابعة ولي الأمر'
            : 'Student & Parent Portal Card');
      drawAlignedText(
        ctx,
        subtitleText,
        textStartX,
        badgeX - 12,
        y + 76,
        titleMaxW,
        600,
        14,
        11,
        sansFont,
        '#CCFBF1',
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
      ctx.fillStyle = '#F8FAFC';
      drawRoundedRectPath(ctx, leftX, boxY, halfW, boxH, 12);
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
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
        '#0F2942',
      );

      // Right box
      const classBoxX = leftX + halfW + boxGap;
      ctx.fillStyle = '#F8FAFC';
      drawRoundedRectPath(ctx, classBoxX, boxY, halfW, boxH, 12);
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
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
        '#0F2942',
      );

      // 3) Credentials Panel (Username/Email & Password)
      const credY = y + 286;
      const credH = 214;
      ctx.fillStyle = '#F0FDFA';
      drawRoundedRectPath(ctx, leftX, credY, infoW, credH, 14);
      ctx.fill();
      ctx.strokeStyle = '#99F6E4';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Username / Email row
      ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
      ctx.textAlign = lang === 'ar' ? 'right' : 'left';
      ctx.fillStyle = '#0F766E';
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
        card.username?.trim() ? '#0F2942' : '#B45309',
        Boolean(card.username?.trim()),
      );

      // Divider
      ctx.strokeStyle = '#CCFBF1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(leftX + 14, credY + 96);
      ctx.lineTo(infoRightX - 14, credY + 96);
      ctx.stroke();

      // Password row
      ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
      ctx.textAlign = lang === 'ar' ? 'right' : 'left';
      ctx.fillStyle = '#0F766E';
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
        hasPlainPw ? '#0F2942' : '#64748B',
        hasPlainPw,
      );

      // Tiny bottom helper inside credentials panel
      ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
      ctx.textAlign = lang === 'ar' ? 'right' : 'left';
      ctx.fillStyle = '#0F766E';
      ctx.font = `600 11px ${sansFont}`;
      ctx.fillText(
        isTeacherCard
          ? lang === 'ar'
            ? 'سجّل الدخول من تبويب المعلم / الإدارة باستخدام البريد وكلمة المرور'
            : 'Sign in via Staff / Parent tab using this email and password'
          : lang === 'ar'
            ? 'يدخل ولي الأمر عبر رابط المنصة باستخدام اسم مستخدم الطالب'
            : 'Parents can link this username on the platform to follow progress',
        lang === 'ar' ? infoRightX - 16 : leftX + 16,
        credY + 198,
      );

      // BODY RIGHT ZONE: QR Code Card for Platform Link
      const qrBoxSize = 204;
      const qrZoneCenterX = x + leftX - x + infoW + 24 + (cardW - (24 + infoW + 24) - 20) / 2;
      const qrBoxX = Math.round(qrZoneCenterX - qrBoxSize / 2);
      const qrBoxY = y + 148;

      ctx.fillStyle = '#FFFFFF';
      drawRoundedRectPath(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 16);
      ctx.fill();
      ctx.strokeStyle = '#0D9488';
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
      ctx.fillStyle = '#0F2942';
      ctx.font = `800 14px ${sansFont}`;
      ctx.fillText(
        lang === 'ar' ? 'امسح الكود لفتح المنصة' : 'Scan to Open Platform',
        qrZoneCenterX,
        qrBoxY + qrBoxSize + 30,
      );

      ctx.fillStyle = '#0F766E';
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

      // Card outer border
      ctx.save();
      drawRoundedRectPath(ctx, x, y, cardW, cardH, 22);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    });

    // Footer instruction per page
    ctx.save();
    ctx.fillStyle = '#64748B';
    ctx.font = `600 14px ${sansFont}`;
    ctx.textAlign = 'center';
    ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
    const footerText =
      lang === 'ar'
        ? `منصة Campfire التعليمية · قص عند الخطوط المتقطعة · صفحة ${pageIdx + 1} من ${totalPages}`
        : `Campfire Learning Arena · Cut along dashed lines · Page ${pageIdx + 1} of ${totalPages}`;
    ctx.fillText(footerText, A4_PX_WIDTH / 2, A4_PX_HEIGHT - 24);
    ctx.restore();

    const pageDataUrl = canvas.toDataURL('image/jpeg', 0.94);
    doc.addImage(pageDataUrl, 'JPEG', 0, 0, 210, 297);
  }

  const safeDate = new Date().toISOString().slice(0, 10);
  const defaultPrefix = cardRole === 'teacher' ? 'teacher-login-cards' : 'student-login-cards';
  doc.save(filename || `${defaultPrefix}-${safeDate}.pdf`);
}
