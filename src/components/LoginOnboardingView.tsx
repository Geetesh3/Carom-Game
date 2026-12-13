import {
  STITCH_AVATAR_URL,
  STITCH_HERO_BOARD_URL,
  STITCH_TARA_AVATAR_URL,
} from '../types/carrom';

interface LoginOnboardingViewProps {
  actionError: string;
  signingIn: boolean;
  onSignIn: () => Promise<void>;
  onPlayOffline2P: () => void;
}

export function LoginOnboardingView({
  actionError,
  signingIn,
  onSignIn,
  onPlayOffline2P,
}: LoginOnboardingViewProps) {
  return (
    <main className="min-h-screen stitch-shell bg-light-surface dark:bg-dark-surface px-page-margin py-gutter-lg flex flex-col justify-between gap-gutter-lg">
      {/* Top Brand Header */}
      <header className="flex items-center justify-between pt-gutter-sm gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <div className="stitch-logo-box shrink-0 rounded-md bg-light-primary flex items-center justify-center shadow-sm">
            <span
              className="material-symbols-outlined text-light-on-primary text-headline-md"
              aria-hidden="true"
            >
              adjust
            </span>
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
              Carrom Strike
            </span>
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
              Carrom Club
            </span>
          </div>
        </div>

        <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-gutter-xs px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm">
          <span
            className="material-symbols-outlined text-body-sm text-light-primary dark:text-dark-primary"
            aria-hidden="true"
          >
            lock
          </span>
          <span>Private 2P</span>
        </span>
      </header>

      {/* Hero Visual & Value Proposition */}
      <section className="flex flex-col gap-gutter-lg">
        <div className="relative rounded-xl overflow-hidden bg-light-surface-container-low dark:bg-dark-surface-container-low shadow-sm">
          <img
            src={STITCH_HERO_BOARD_URL}
            alt="Handcrafted wooden Carrom board with crimson Queen and discs"
            className="w-full aspect-[4/3] max-h-[34svh] sm:max-h-[38svh] object-cover"
          />
          <div className="absolute bottom-3 left-3 right-3 rounded-lg bg-light-surface-container-lowest/95 dark:bg-dark-surface-container/95 p-gutter-sm sm:p-3 shadow-sm flex items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm min-w-0">
              <div className="flex -space-x-2 shrink-0">
                <img
                  src={STITCH_AVATAR_URL}
                  alt="Vikram"
                  className="stitch-avatar-sm rounded-full object-cover ring-2 ring-light-surface-container-lowest dark:ring-dark-surface-container"
                />
                <img
                  src={STITCH_TARA_AVATAR_URL}
                  alt="Tara"
                  className="stitch-avatar-sm rounded-full object-cover ring-2 ring-light-surface-container-lowest dark:ring-dark-surface-container"
                />
              </div>
              <div className="flex flex-col">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  Vikram &amp; Tara
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Voice chat active
                </span>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-variant dark:bg-dark-surface-variant text-light-primary dark:text-dark-primary font-label text-label-sm">
              <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                graphic_eq
              </span>
              <span>Live</span>
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-gutter-sm">
          <h1 className="font-display text-display-lg-mobile text-light-on-surface dark:text-dark-on-surface text-balance">
            Carrom nights with your circle
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
            Create private 2-player rooms, talk live while you line up your shot, or pass one
            phone offline for instant 2-player matches.
          </p>
        </div>

        {/* Feature Highlights */}
        <div className="grid grid-cols-3 gap-gutter-sm">
          <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex flex-col gap-gutter-xs">
            <span
              className="material-symbols-outlined text-light-primary dark:text-dark-primary text-headline-md"
              aria-hidden="true"
            >
              mic
            </span>
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Live Voice
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Low-latency chat
            </span>
          </div>
          <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low p-2.5 flex flex-col gap-gutter-xs">
            <span
              className="material-symbols-outlined text-light-secondary dark:text-dark-secondary text-headline-md"
              aria-hidden="true"
            >
              smartphone
            </span>
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Same Phone
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Offline Pass &amp; Play
            </span>
          </div>
          <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex flex-col gap-gutter-xs">
            <span
              className="material-symbols-outlined text-light-primary dark:text-dark-primary text-headline-md"
              aria-hidden="true"
            >
              mood
            </span>
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Reactions
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Instant emojis
            </span>
          </div>
        </div>
      </section>

      {/* Google Sign-In & Offline Pass-and-Play Actions */}
      <footer className="flex flex-col gap-gutter-sm pb-gutter-sm">
        {actionError && (
          <div
            role="alert"
            className="rounded-lg bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container px-3 py-2 text-body-sm font-medium"
          >
            {actionError}
          </div>
        )}

        <button
          type="button"
          disabled={signingIn}
          onClick={onSignIn}
          className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-lg shadow-sm hover:bg-light-primary-container active:scale-95 disabled:opacity-60 transition-transform duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
        >
          <svg
            className="w-[clamp(1.1rem,1rem+0.45vw,1.35rem)] h-[clamp(1.1rem,1rem+0.45vw,1.35rem)] shrink-0"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              fill="#FFFFFF"
              d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
            />
          </svg>
          <span>{signingIn ? 'Connecting to Google...' : 'Continue with Google'}</span>
        </button>

        <button
          type="button"
          onClick={onPlayOffline2P}
          className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 rounded-md bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface font-label text-label-lg hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant active:scale-95 transition-transform duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary whitespace-nowrap"
        >
          <span className="material-symbols-outlined text-title-md text-light-secondary dark:text-dark-secondary" aria-hidden="true">
            smartphone
          </span>
          <span>Play Offline 2P (Same Phone)</span>
        </button>

        <p className="text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Google Sign-In syncs your circle online; Offline 2P plays right away on one device.
        </p>
      </footer>
    </main>
  );
}
