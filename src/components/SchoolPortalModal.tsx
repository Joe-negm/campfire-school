import React, { useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  QrCode,
  Smartphone,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import {
  getSchoolPortalUrl,
  getSchoolPwaIconUrl,
  resolveSafeUploadImageUrl,
  resolveSchoolTheme,
} from '../lib/schoolPwa';
import type { School } from '../types';

interface SchoolPortalModalProps {
  school: School | null;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

async function loadCanvasImg(src: string): Promise<HTMLImageElement | null> {
  if (!src) return null;
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
      return await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Image load error'));
        img.src = objUrl;
      });
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    return null;
  }
}

export async function exportSchoolAppPosterPdf(opts: {
  school: School;
  lang: 'en' | 'ar';
}): Promise<void> {
  const portalUrl = getSchoolPortalUrl(opts.school.id);
  const iconUrl = getSchoolPwaIconUrl(opts.school, '512');
  const isAr = opts.lang === 'ar';

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const theme = resolveSchoolTheme(opts.school);
  const bgUrl = resolveSafeUploadImageUrl(opts.school.background_url);

  const qrDataUrl = await QRCode.toDataURL(portalUrl, {
    width: 640,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: { dark: theme.primary, light: '#FFFFFF' },
  });

  const [schoolIconImg, campfireLogoImg, schoolBgImg, qrImg] = await Promise.all([
    loadCanvasImg(iconUrl),
    loadCanvasImg('/pwa-192x192.png'),
    bgUrl ? loadCanvasImg(bgUrl) : Promise.resolve(null),
    loadCanvasImg(qrDataUrl),
  ]);

  const W = 1654;
  const H = 2339;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const fontFamily = isAr
    ? '"Cairo", "Noto Sans Arabic", "Segoe UI", system-ui, sans-serif'
    : '"Plus Jakarta Sans", "Outfit", "Segoe UI", system-ui, sans-serif';

  // Background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, W, H);
  if (schoolBgImg) {
    ctx.save();
    ctx.globalAlpha = 0.08;
    const scale = Math.max(W / schoolBgImg.width, H / schoolBgImg.height);
    const dw = schoolBgImg.width * scale;
    const dh = schoolBgImg.height * scale;
    ctx.drawImage(schoolBgImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.restore();
  }

  // Header Banner
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, 520);
  ctx.clip();
  const grad = ctx.createLinearGradient(0, 0, W, 520);
  grad.addColorStop(0, theme.primary);
  grad.addColorStop(1, theme.secondary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 520);
  if (schoolBgImg) {
    ctx.globalAlpha = 0.16;
    const scale = Math.max(W / schoolBgImg.width, 520 / schoolBgImg.height);
    const dw = schoolBgImg.width * scale;
    const dh = schoolBgImg.height * scale;
    ctx.drawImage(schoolBgImg, (W - dw) / 2, (520 - dh) / 2, dw, dh);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  ctx.fillStyle = theme.accent;
  ctx.fillRect(0, 506, W, 14);

  // School Icon Badge centered in header
  const badgeSize = 240;
  const badgeX = (W - badgeSize) / 2;
  const badgeY = 92;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(badgeX, badgeY, badgeSize, badgeSize, 46);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = theme.accent;
  ctx.stroke();
  ctx.clip();
  if (schoolIconImg) {
    ctx.drawImage(schoolIconImg, badgeX + 10, badgeY + 10, badgeSize - 20, badgeSize - 20);
  } else if (campfireLogoImg) {
    ctx.drawImage(campfireLogoImg, badgeX + 16, badgeY + 16, badgeSize - 32, badgeSize - 32);
  }
  ctx.restore();

  // School Name
  ctx.direction = isAr ? 'rtl' : 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 64px ${fontFamily}`;
  ctx.fillText(opts.school.name, W / 2, 405, W - 180);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = `600 32px ${fontFamily}`;
  ctx.fillText(
    isAr ? 'البوابة والتطبيق الرسمي للمدرسة' : 'Official School App & Portal System',
    W / 2,
    466,
  );

  // Center QR Card
  const cardX = 180;
  const cardY = 620;
  const cardW = W - 360;
  const cardH = 1120;
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 40);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#CBD5E1';
  ctx.stroke();

  ctx.fillStyle = theme.primary;
  ctx.font = `800 44px ${fontFamily}`;
  ctx.fillText(
    isAr ? 'امسح الرمز لتثبيت تطبيق المدرسة' : 'Scan QR Code to Open & Install School App',
    W / 2,
    cardY + 110,
  );

  const qrSize = 680;
  const qrX = (W - qrSize) / 2;
  const qrY = cardY + 185;
  ctx.beginPath();
  ctx.roundRect(qrX - 20, qrY - 20, qrSize + 40, qrSize + 40, 28);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = theme.secondary;
  ctx.stroke();
  if (qrImg) {
    ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);
  }

  // Dedicated link box
  ctx.direction = 'ltr';
  ctx.fillStyle = theme.secondary;
  ctx.font = `700 28px "JetBrains Mono", monospace`;
  ctx.fillText(portalUrl, W / 2, qrY + qrSize + 95, cardW - 100);

  // Instructions Card
  ctx.direction = isAr ? 'rtl' : 'ltr';
  ctx.fillStyle = '#0F2942';
  ctx.font = `700 34px ${fontFamily}`;
  ctx.fillText(
    isAr
      ? 'تثبيت على الهاتف أو الكمبيوتر بشعار المدرسة:'
      : 'Install on Android, iPhone, iPad, Mac & Windows:',
    W / 2,
    1850,
  );

  ctx.fillStyle = '#334155';
  ctx.font = `500 28px ${fontFamily}`;
  const lines = isAr
    ? [
        '1. امسح رمز QR بكاميرا الهاتف أو افتح الرابط أعلاه.',
        '2. اضغط "تثبيت التطبيق" (أو مشاركة ← إضافة للشاشة الرئيسية في iOS).',
        '3. يظهر التطبيق على جهازك باسم المدرسة وشعارها الخاص.',
      ]
    : [
        '1. Scan the QR code with your phone camera or open the link above.',
        '2. Tap "Install" (or Share → Add to Home Screen on iPhone / iPad Safari).',
        '3. The app appears on your device with your school’s own logo and name.',
      ];
  lines.forEach((line, idx) => {
    ctx.fillText(line, W / 2, 1930 + idx * 62, W - 200);
  });

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = `600 24px ${fontFamily}`;
  ctx.fillText(
    isAr ? 'مدعوم بواسطة منصة كامب فاير التعليمية' : 'Powered by Campfire School & AI Hub',
    W / 2,
    H - 72,
  );

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  const safeSlug = opts.school.name
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/gi, '-')
    .replace(/^-|-$/g, '');
  doc.save(`${safeSlug || opts.school.id}-school-app-qr.pdf`);
}

export const SchoolPortalModal: React.FC<SchoolPortalModalProps> = ({
  school,
  onClose,
  onNotify,
}) => {
  const { lang } = useI18n();
  const isAr = lang === 'ar';
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const portalUrl = school ? getSchoolPortalUrl(school.id) : '';
  const icon192Url = school ? getSchoolPwaIconUrl(school, '192') : '';
  const schoolTheme = resolveSchoolTheme(school);

  useEffect(() => {
    if (!school || !portalUrl) return;
    let active = true;
    QRCode.toDataURL(portalUrl, {
      width: 420,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: schoolTheme.primary, light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [portalUrl, school, schoolTheme.primary]);

  if (!school) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(portalUrl);
      setCopied(true);
      onNotify(
        isAr ? `تم نسخ رابط تطبيق ${school.name}` : `Copied dedicated app link for ${school.name}`,
        'success',
      );
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify(isAr ? 'تعذر نسخ الرابط.' : 'Could not copy school link.', 'error');
    }
  };

  const handleDownloadQrPng = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `${school.id}-qr-code.png`;
    a.click();
  };

  const handleDownloadPosterPdf = async () => {
    setExportingPdf(true);
    try {
      await exportSchoolAppPosterPdf({ school, lang });
      onNotify(
        isAr ? 'تم تنزيل ملصق رمز QR للمدرسة بصيغة PDF.' : 'Downloaded School App QR Poster PDF.',
        'success',
      );
    } catch (err: any) {
      onNotify(err?.message || 'Could not generate School QR PDF.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      dir={isAr ? 'rtl' : 'ltr'}
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={icon192Url}
              alt={`${school.name} app icon`}
              className="h-14 w-14 rounded-2xl border border-slate-200 bg-white object-contain shadow-xs shrink-0"
            />
            <div className="min-w-0">
              <h3 className="text-lg font-extrabold text-slate-900 truncate font-['Outfit']">
                {school.name}
              </h3>
              <p className="text-xs text-slate-600">
                {isAr
                  ? 'رابط وتطبيق مستقل بشعار المدرسة ورمز QR الخاص بها'
                  : 'Dedicated School App Portal, Custom App Icon & QR Code'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center rounded-2xl border border-teal-200 bg-gradient-to-b from-teal-50/60 to-white p-5">
          {qrDataUrl ? (
            <div className="relative rounded-2xl border-2 border-teal-600 bg-white p-3 shadow-sm">
              <img
                src={qrDataUrl}
                alt={`${school.name} QR Code`}
                className="h-48 w-48 sm:h-56 sm:w-56"
              />
            </div>
          ) : (
            <div className="flex h-52 w-52 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-xs text-slate-500">
              <QrCode className="h-8 w-8 animate-pulse text-teal-600" />
            </div>
          )}

          <p className="mt-3 text-center text-xs font-semibold text-slate-700">
            {isAr
              ? `عند فتح هذا الرابط أو مسح الرمز، يظهر تطبيق "${school.name}" بشعار المدرسة عند التثبيت على أي جهاز.`
              : `Students & parents opening this link or scanning the QR code install "${school.name}" as a standalone app with your school logo.`}
          </p>

          {!school.logo_url && (
            <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-900 text-center">
              {isAr
                ? 'ملاحظة: ارفع شعار PNG للمدرسة ليظهر شعار المدرسة بدلاً من الشعار الافتراضي.'
                : 'Tip: Upload a PNG logo for this school so the installed app icon shows the school’s logo.'}
            </p>
          )}
        </div>

        {/* Dedicated School URL */}
        <div className="mt-4 space-y-2">
          <label className="block text-xs font-bold text-slate-700">
            {isAr ? 'الرابط المخصص للمدرسة:' : 'Dedicated School App Link:'}
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              dir="ltr"
              value={portalUrl}
              onClick={(e) => (e.currentTarget as HTMLInputElement).select()}
              className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-800 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer shrink-0"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ' : 'Copy'}
            </button>
          </div>
        </div>

        {/* Action buttons */}
        <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <a
            href={portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 py-2.5 text-xs font-bold text-teal-900 hover:bg-teal-100"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            {isAr ? 'فتح رابط المدرسة' : 'Open School App'}
          </a>
          <button
            type="button"
            onClick={handleDownloadQrPng}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-teal-700" />
            {isAr ? 'تنزيل QR (PNG)' : 'Download QR PNG'}
          </button>
          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => void handleDownloadPosterPdf()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
          >
            <FileDown className="h-3.5 w-3.5" />
            {exportingPdf
              ? isAr
                ? 'جاري الإنشاء…'
                : 'Building PDF…'
              : isAr
                ? 'تحميل ملصق PDF'
                : 'School QR Poster PDF'}
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-start gap-2.5 text-[11px] text-slate-600">
          <Smartphone className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
          <span>
            {isAr
              ? 'يعمل كل رابط مدرسة كتطبيق مستقل على أندرويد وآيفون وماك وويندوز ويعرض شعار المدرسة عند التثبيت.'
              : 'Each school link acts as its own separate app portal on Android, iOS, Mac, and Windows, displaying that school’s logo on the device home screen.'}
          </span>
        </div>
      </div>
    </div>
  );
};
