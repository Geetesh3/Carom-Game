import { useState } from 'react';
import { PlayerAvatar } from './PlayerAvatar';
import { STITCH_AVATAR_URL } from '../types/carrom';

export type AppNavTab = 'lobby' | 'circle' | 'matches';

interface StitchTopHeaderProps {
  displayName: string;
  photoURL?: string;
  friendCode?: string;
  showUidPill?: boolean;
  onOpenSettings: () => void;
}

export function StitchTopHeader({
  displayName,
  photoURL,
  friendCode,
  showUidPill = false,
  onOpenSettings,
}: StitchTopHeaderProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyUid = () => {
    if (!friendCode) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(friendCode).catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <header className="px-page-margin pt-gutter-lg pb-gutter-sm flex items-center justify-between gap-gutter-sm">
      <div className="flex items-center gap-gutter-sm min-w-0">
        <PlayerAvatar
          src={photoURL || STITCH_AVATAR_URL}
          name={displayName}
          sizeClass="stitch-avatar-md"
          fallbackToStitch
          className="ring-2 ring-light-primary dark:ring-dark-primary"
        />
        <div className="flex flex-col min-w-0">
          <span className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
            {displayName}
          </span>
          <span className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary dark:text-dark-primary">
            <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
              verified_user
            </span>
            <span className="truncate">Google Connected</span>
          </span>
        </div>
      </div>

      <div className="flex items-center gap-gutter-xs shrink-0">
        {showUidPill && friendCode && (
          <button
            type="button"
            onClick={handleCopyUid}
            aria-label={`Copy your unique UID ${friendCode}`}
            className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono text-label-sm hover:text-light-primary dark:hover:text-dark-primary hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change ease-state-change"
          >
            <span>{copied ? 'Copied!' : `UID: ${friendCode}`}</span>
            <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
              content_copy
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Audio and room settings"
          className="inline-flex items-center justify-center stitch-icon-btn rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change ease-state-change"
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            tune
          </span>
        </button>
      </div>
    </header>
  );
}

interface StitchBottomNavProps {
  activeTab: AppNavTab;
  onSelectTab: (tab: AppNavTab) => void;
}

export function StitchBottomNav({ activeTab, onSelectTab }: StitchBottomNavProps) {
  const items: { id: AppNavTab; label: string; icon: string }[] = [
    { id: 'lobby', label: 'Lobby', icon: 'home' },
    { id: 'circle', label: 'Circle', icon: 'group' },
    { id: 'matches', label: 'Matches', icon: 'history' },
  ];

  return (
    <nav
      aria-label="Primary"
      className="sticky bottom-0 z-20 px-page-margin py-gutter-sm bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 grid grid-cols-3 gap-gutter-sm"
    >
      {items.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            className={`flex flex-col items-center gap-1 py-1 transition-colors ${
              active
                ? 'text-light-primary dark:text-dark-primary'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            <span
              className="material-symbols-outlined"
              style={active ? { fontVariationSettings: "'FILL' 1" } : undefined}
              aria-hidden="true"
            >
              {item.icon}
            </span>
            <span className="font-label text-label-sm">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
