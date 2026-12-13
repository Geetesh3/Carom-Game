import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  showUnavailableHint?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  showUnavailableHint = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showBrowserGuide, setShowBrowserGuide] = useState(false);

  if (isInstalled) {
    if (!showUnavailableHint) return null;
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-label-sm">
        <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
          install_mobile
        </span>
        <span>Installed App</span>
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          compact
            ? 'shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm shadow-sm hover:bg-light-primary-container active:scale-95 transition-transform'
            : 'inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-light-primary text-light-on-primary font-label text-label-md shadow-sm hover:bg-light-primary-container active:scale-95 transition-transform'
        }
      >
        <span className="material-symbols-outlined text-body-md" aria-hidden="true">
          download
        </span>
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-primary dark:text-dark-primary font-label text-label-sm hover:bg-light-surface-variant'
              : 'inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-primary dark:text-dark-primary font-label text-label-md hover:bg-light-surface-variant'
          }
        >
          <span className="material-symbols-outlined text-body-md" aria-hidden="true">
            ios_share
          </span>
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-lg shadow-lg border border-light-outline-variant/40 dark:border-dark-outline-variant/40 flex flex-col gap-gutter-md">
              <h3
                id="ios-install-title"
                className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface"
              >
                Install Carrom Strike on iPhone / iPad
              </h3>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-md"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (showUnavailableHint) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowBrowserGuide(true)}
          className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-primary dark:text-dark-primary font-label text-label-sm hover:bg-light-surface-variant"
        >
          <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
            install_desktop
          </span>
          <span>Install App</span>
        </button>

        {showBrowserGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="browser-install-title"
          >
            <div className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-lg shadow-lg border border-light-outline-variant/40 dark:border-dark-outline-variant/40 flex flex-col gap-gutter-md">
              <h3
                id="browser-install-title"
                className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface"
              >
                Install Carrom Strike
              </h3>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                Open your browser menu and select <strong>Install Carrom Strike</strong> or{' '}
                <strong>Add to Home Screen</strong> to launch in standalone app mode.
              </p>
              <button
                type="button"
                onClick={() => setShowBrowserGuide(false)}
                className="w-full py-2.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-md"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
