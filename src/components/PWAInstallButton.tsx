import React, { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  Monitor,
  QrCode,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useI18n } from '../lib/i18n';
import {
  getRequestedSchoolIdFromLocation,
  getSchoolPortalPath,
  getSchoolPortalUrl,
  getSchoolPwaIconUrl,
  makeShortSchoolTitle,
} from '../lib/schoolPwa';
import { useOnlineStatus, usePWAInstall } from '../lib/usePWAInstall';
import type { School } from '../types';

interface PWAInstallButtonProps {
  compactOnMobile?: boolean;
  fullWidth?: boolean;
  variant?: 'primary' | 'subtle';
  className?: string;
  school?: School | null;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compactOnMobile = false,
  fullWidth = false,
  variant = 'primary',
  className = '',
  school = null,
}) => {
  const { lang } = useI18n();
  const isAr = lang === 'ar';
  const { isInstallable, isInstalled, isIOS, isAndroid, isMacSafari, isInIframe, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const activeLocationSchoolId = getRequestedSchoolIdFromLocation();
  const needsSchoolRouteSwitch = Boolean(
    school && activeLocationSchoolId !== school.id,
  );
  const schoolPortalPath = school ? getSchoolPortalPath(school.id) : '/';
  const schoolPortalUrl = school
    ? getSchoolPortalUrl(school.id)
    : typeof window !== 'undefined'
      ? window.location.origin
      : '/';
  const iconSrc = school ? getSchoolPwaIconUrl(school, '192') : '/pwa-192x192.png';
  const appDisplayName = school ? school.name : isAr ? 'كامب فاير' : 'Campfire';
  const shortAppName = school ? makeShortSchoolTitle(school.name) : isAr ? 'كامب فاير' : 'Campfire';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!school || needsSchoolRouteSwitch) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('install') === '1') {
      setShowGuide(true);
      params.delete('install');
      const nextSearch = params.toString();
      const cleanedUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanedUrl);
    }
  }, [school, needsSchoolRouteSwitch]);

  useEffect(() => {
    if (!showGuide || !school) return;
    let active = true;
    QRCode.toDataURL(schoolPortalUrl, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0F2942', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [school, schoolPortalUrl, showGuide]);

  if (isInstalled && !needsSchoolRouteSwitch) {
    return null;
  }

  const handleClick = async () => {
    if (school && needsSchoolRouteSwitch && !isInIframe && typeof window !== 'undefined') {
      window.location.assign(`${schoolPortalPath}?install=1`);
      return;
    }
    if (isInstallable && !needsSchoolRouteSwitch && !isInIframe) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  const buttonClasses =
    variant === 'primary'
      ? 'bg-teal-600 text-white border border-teal-700 hover:bg-teal-700 shadow-xs'
      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50';

  const currentHref =
    typeof window !== 'undefined'
      ? school && needsSchoolRouteSwitch
        ? `${schoolPortalUrl}?install=1`
        : window.location.href
      : schoolPortalPath;

  const buttonText = school
    ? isAr
      ? `تثبيت تطبيق ${shortAppName}`
      : `Install ${shortAppName}`
    : isAr
      ? 'تثبيت التطبيق'
      : 'Install App';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title={isAr ? `تثبيت تطبيق ${appDisplayName}` : `Install ${appDisplayName} App`}
        aria-label={isAr ? `تثبيت تطبيق ${appDisplayName}` : `Install ${appDisplayName} App`}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
          fullWidth ? 'w-full py-2.5' : ''
        } ${buttonClasses} ${className}`}
      >
        {school ? (
          <img
            src={iconSrc}
            alt=""
            className="h-4 w-4 rounded-sm object-cover shrink-0 bg-white"
          />
        ) : (
          <Download className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className={compactOnMobile ? 'hidden sm:inline' : ''}>{buttonText}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          dir={isAr ? 'rtl' : 'ltr'}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={iconSrc}
                  alt={`${appDisplayName} icon`}
                  className="h-14 w-14 rounded-2xl border border-slate-200 bg-white object-contain shadow-sm shrink-0"
                />
                <div className="min-w-0">
                  <h3
                    id="pwa-install-guide-title"
                    className="text-base font-extrabold text-slate-900 font-['Outfit'] truncate"
                  >
                    {isAr ? `تثبيت تطبيق ${appDisplayName}` : `Install ${appDisplayName}`}
                  </h3>
                  <p className="text-xs text-slate-600">
                    {school
                      ? isAr
                        ? 'يُضاف التطبيق على الشاشة الرئيسية بشعار المدرسة واسمها كتطبيق مستقل.'
                        : 'Installs on your home screen or desktop with your school logo & dedicated app name.'
                      : isAr
                        ? 'أضف المنصة إلى الشاشة الرئيسية أو سطح المكتب كتطبيق مستقل.'
                        : 'Add Campfire to your home screen, dock, or desktop with its app icon.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer shrink-0"
                aria-label="Close install guide"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {school && needsSchoolRouteSwitch && (
              <div className="mt-4 rounded-xl border border-teal-300 bg-teal-50 p-3.5 text-xs text-teal-950 space-y-2">
                <p className="font-bold">
                  {isAr
                    ? `افتح رابط تطبيق ${school.name} أولاً ليظهر شعار المدرسة`
                    : `Open ${school.name}'s Dedicated App Link to install with school logo`}
                </p>
                <p className="text-teal-900">
                  {isAr
                    ? 'لضمان ظهور شعار مدرستك على أيقونة التطبيق في أندرويد وآيفون وسطح المكتب، افتح رابط المدرسة المخصص أو امسح رمز QR أدناه ثم ثبّت التطبيق.'
                    : 'To ensure your school logo appears as the installed app icon on Android, iOS, and Desktop, open your school’s dedicated app URL or scan the QR code below before installing.'}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <a
                    href={`${schoolPortalPath}?install=1`}
                    target={isInIframe ? '_blank' : undefined}
                    rel={isInIframe ? 'noopener noreferrer' : undefined}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {isAr ? `فتح تطبيق ${shortAppName}` : `Open ${shortAppName} App Link`}
                  </a>
                </div>
              </div>
            )}

            {isInIframe && !(school && needsSchoolRouteSwitch) && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <p className="font-semibold">
                  {isAr ? 'افتح في متصفح الجهاز أولاً' : 'Open in a direct browser tab first'}
                </p>
                <p className="mt-1 text-amber-800">
                  {isAr
                    ? 'المتصفح يمنع التثبيت من داخل نافذة المعاينة المدمجة. افتح الرابط مباشرة في المتصفح للتثبيت.'
                    : 'Browser security blocks app installation inside embedded previews. Open this link directly in your browser to install it.'}
                </p>
                <a
                  href={currentHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  {isAr ? 'فتح في نافذة متصفح جديدة' : 'Open in Browser Tab'}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}

            {isInstallable && !needsSchoolRouteSwitch && !isInIframe && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await install();
                  if (ok) setShowGuide(false);
                }}
                className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-700 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                {isAr ? `تثبيت ${appDisplayName} الآن` : `Install ${appDisplayName} Now`}
              </button>
            )}

            <div className="mt-4 space-y-2.5 text-xs text-slate-700">
              {isIOS && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5">
                  <p className="font-bold text-teal-950 flex items-center gap-1.5">
                    <Share className="h-3.5 w-3.5 text-teal-700" />
                    {isAr ? 'آيفون وآيباد (Safari)' : 'iPhone & iPad (Safari)'}
                  </p>
                  <ol className="mt-1.5 list-decimal list-inside space-y-1 text-teal-900">
                    <li>
                      {isAr ? 'اضغط على زر المشاركة (Share) في شريط سفاري.' : 'Tap the Share button in Safari’s toolbar.'}
                    </li>
                    <li>
                      {isAr ? 'مرر للأسفل واختر "إضافة إلى الشاشة الرئيسية" (Add to Home Screen).' : 'Scroll down and tap Add to Home Screen.'}
                    </li>
                    <li>
                      {isAr ? `اضغط "إضافة" ليظهر تطبيق ${shortAppName} بشعار المدرسة.` : `Tap Add to place ${shortAppName} with its school icon on your Home Screen.`}
                    </li>
                  </ol>
                </div>
              )}

              {isMacSafari && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5">
                  <p className="font-bold text-teal-950 flex items-center gap-1.5">
                    <Monitor className="h-3.5 w-3.5 text-teal-700" />
                    {isAr ? 'ماك (Safari)' : 'Mac (Safari)'}
                  </p>
                  <p className="mt-1 text-teal-900">
                    {isAr
                      ? 'من شريط القوائم اختر File ← Add to Dock (أو زر المشاركة ← Add to Dock).'
                      : 'In Safari’s menu bar, click File → Add to Dock (or Share → Add to Dock).'}
                  </p>
                </div>
              )}

              {isAndroid && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5">
                  <p className="font-bold text-teal-950 flex items-center gap-1.5">
                    <Smartphone className="h-3.5 w-3.5 text-teal-700" />
                    {isAr ? 'أندرويد (Chrome / Edge)' : 'Android (Chrome / Edge / Samsung Internet)'}
                  </p>
                  <p className="mt-1 text-teal-900">
                    {isAr
                      ? 'افتح قائمة المتصفح (⋮) واختر "تثبيت التطبيق" أو "الإضافة إلى الشاشة الرئيسية".'
                      : 'Tap the browser menu (⋮) and choose Install app or Add to Home screen.'}
                  </p>
                </div>
              )}

              {!isIOS && !isAndroid && !isMacSafari && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Monitor className="h-3.5 w-3.5 text-teal-700" />
                    {isAr ? 'ويندوز وماك (Chrome / Edge)' : 'Windows, Mac & Chromebook (Chrome / Edge)'}
                  </p>
                  <p className="mt-1 text-slate-700">
                    {isAr
                      ? `اضغط على أيقونة التثبيت في شريط العنوان أو افتح قائمة المتصفح (⋮) ← تثبيت ${shortAppName}.`
                      : `Click the Install icon in the right side of the browser address bar, or open menu (⋮) → Install ${shortAppName}.`}
                  </p>
                </div>
              )}

              {school && qrDataUrl && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center gap-3">
                  <img
                    src={qrDataUrl}
                    alt={`${school.name} QR code`}
                    className="h-16 w-16 rounded-lg border border-slate-200 bg-white p-1 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-slate-900 flex items-center gap-1">
                      <QrCode className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      {isAr ? 'امسح للتثبيت على الهاتف' : 'Scan to install on phone'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-600 break-all" dir="ltr">
                      {schoolPortalUrl}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              {isAr ? 'حسناً' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { lang } = useI18n();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border border-amber-600 bg-amber-500 px-3 py-2 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>
        {lang === 'ar' ? 'وضع عدم الاتصال — تم تحميل النسخة المحفوظة' : 'Offline Mode — Cached app shell active'}
      </span>
    </div>
  );
};
