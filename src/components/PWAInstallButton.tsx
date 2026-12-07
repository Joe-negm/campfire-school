import React, { useState } from 'react';
import { Download, ExternalLink, Monitor, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../lib/usePWAInstall';

interface PWAInstallButtonProps {
  compactOnMobile?: boolean;
  fullWidth?: boolean;
  variant?: 'primary' | 'subtle';
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compactOnMobile = false,
  fullWidth = false,
  variant = 'primary',
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, isMacSafari, isInIframe, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) return;
      return;
    }
    setShowGuide(true);
  };

  const buttonClasses =
    variant === 'primary'
      ? 'bg-teal-600 text-white border border-teal-700 hover:bg-teal-700 shadow-xs'
      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50';

  const currentHref = typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Install Campfire App"
        aria-label="Install Campfire App"
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
          fullWidth ? 'w-full py-2.5' : ''
        } ${buttonClasses} ${className}`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span className={compactOnMobile ? 'hidden sm:inline' : ''}>Install App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Campfire app icon"
                  className="h-12 w-12 rounded-xl border border-slate-200 shadow-xs shrink-0"
                />
                <div>
                  <h3
                    id="pwa-install-guide-title"
                    className="text-base font-extrabold text-slate-900 font-['Outfit']"
                  >
                    Install Campfire App
                  </h3>
                  <p className="text-xs text-slate-600">
                    Add Campfire to your home screen, dock, or desktop with its app icon.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="Close install guide"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isInIframe && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <p className="font-semibold">Open in a direct browser tab first</p>
                <p className="mt-1 text-amber-800">
                  Browser security blocks app installation inside embedded previews. Open Campfire directly in your browser to install it with one tap.
                </p>
                <a
                  href={currentHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  Open in Browser Tab
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}

            <div className="mt-4 space-y-2.5 text-xs text-slate-700">
              {isIOS && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5">
                  <p className="font-bold text-teal-950 flex items-center gap-1.5">
                    <Share className="h-3.5 w-3.5 text-teal-700" />
                    iPhone &amp; iPad (Safari)
                  </p>
                  <ol className="mt-1.5 list-decimal list-inside space-y-1 text-teal-900">
                    <li>
                      Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                    </li>
                    <li>
                      Scroll down and tap <strong>Add to Home Screen</strong>.
                    </li>
                    <li>
                      Tap <strong>Add</strong> to place the Campfire icon on your Home Screen.
                    </li>
                  </ol>
                </div>
              )}

              {isMacSafari && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5">
                  <p className="font-bold text-teal-950 flex items-center gap-1.5">
                    <Monitor className="h-3.5 w-3.5 text-teal-700" />
                    Mac (Safari)
                  </p>
                  <p className="mt-1 text-teal-900">
                    In Safari&apos;s menu bar, click <strong>File</strong> →{' '}
                    <strong>Add to Dock</strong> (or use the Share button →{' '}
                    <strong>Add to Dock</strong>).
                  </p>
                </div>
              )}

              {isAndroid && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5">
                  <p className="font-bold text-teal-950 flex items-center gap-1.5">
                    <Smartphone className="h-3.5 w-3.5 text-teal-700" />
                    Android (Chrome / Edge / Samsung Internet)
                  </p>
                  <p className="mt-1 text-teal-900">
                    Tap the browser menu (<strong>⋮</strong>) and choose{' '}
                    <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </p>
                </div>
              )}

              {!isIOS && !isAndroid && !isMacSafari && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Monitor className="h-3.5 w-3.5 text-teal-700" />
                    Windows, Mac &amp; Chromebook (Chrome / Edge)
                  </p>
                  <p className="mt-1 text-slate-700">
                    Click the <strong>Install Campfire</strong> icon in the right side of the browser address bar, or open the browser menu (<strong>⋮</strong>) →{' '}
                    <strong>Cast, save, and share</strong> → <strong>Install page as app</strong>.
                  </p>
                </div>
              )}

              {(isIOS || isAndroid || isMacSafari) && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="font-semibold text-slate-800">Other Devices</p>
                  <p className="mt-0.5 text-slate-600">
                    On Windows, Mac, or Android Chrome/Edge, open the browser menu or click the Install icon in the address bar to install Campfire as a standalone app.
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl border border-amber-600 bg-amber-500 px-3 py-2 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>Offline Mode — Cached app shell active</span>
    </div>
  );
};
