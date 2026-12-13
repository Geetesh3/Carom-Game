interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

export function RulesModal({ open, onClose }: RulesModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
    >
      <div className="w-full max-w-[clamp(20rem,92vw,35rem)] rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface shadow-lg border border-light-outline-variant/40 dark:border-dark-outline-variant/40 overflow-hidden">
        <div className="flex items-center justify-between px-gutter-lg py-gutter-md border-b border-light-outline-variant/30 dark:border-dark-outline-variant/40">
          <div className="flex items-center gap-gutter-sm min-w-0">
            <span className="material-symbols-outlined text-light-primary dark:text-dark-primary shrink-0">
              menu_book
            </span>
            <h2 id="rules-modal-title" className="font-display text-headline-md truncate">
              Official BoardRoom Carrom Rules
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="stitch-icon-btn rounded-full flex items-center justify-center hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors shrink-0"
            aria-label="Close rules"
          >
            <span className="material-symbols-outlined text-title-md">close</span>
          </button>
        </div>

        <div className="p-gutter-lg flex flex-col gap-gutter-md max-h-[75vh] overflow-y-auto text-body-md leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <div>
            <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface mb-1">
              1. Three Carrom Modes
            </h3>
            <p>
              <strong>Classic Carrom:</strong> Host plays <strong>White</strong> (9 discs) and
              Guest plays <strong>Black</strong> (9 discs) plus the <strong>Red Queen</strong> (+5
              bonus).{' '}
              <strong>Disc Pool:</strong> Fast 2-player race with 9+9 discs and no Queen — first to
              clear all own discs wins.{' '}
              <strong>Freestyle:</strong> Sink any disc for points (White = 20, Black = 10, covered
              Queen = 50); first to <strong>120 pts</strong> wins.
            </p>
          </div>

          <div>
            <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface mb-1">
              2. Striker Placement &amp; Shooting
            </h3>
            <p>
              Use the <strong>Slide</strong> rail to position your Striker along your baseline where
              no piece blocks the line. Pull back on the board from the Striker to aim and set
              power, then release to shoot.
            </p>
          </div>

          <div>
            <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface mb-1">
              3. Keeping Your Turn
            </h3>
            <p>
              Sinking one or more valid discs without pocketing the Striker keeps your turn. Each
              turn has a 15-second shot clock.
            </p>
          </div>

          <div>
            <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface mb-1">
              4. The Red Queen Cover Rule
            </h3>
            <p>
              In Classic and Freestyle, pocketing the crimson Queen puts it in{' '}
              <strong>Pending Cover</strong>. Sink a valid disc on the same shot or the very next
              shot without fouling to cover it; otherwise, the Queen returns to the center.
            </p>
          </div>

          <div>
            <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface mb-1">
              5. Striker Foul Penalty
            </h3>
            <p>
              Pocketing the Striker ends your turn and returns 1 pocketed disc to the center (and
              deducts 10 pts in Freestyle).
            </p>
          </div>
        </div>

        <div className="px-gutter-lg py-gutter-md bg-light-surface-container-low dark:bg-dark-surface-container-low flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container transition-colors"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
}
