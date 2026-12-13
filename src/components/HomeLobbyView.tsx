import { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  formatModeLabel,
  STITCH_TARA_AVATAR_URL,
  type FriendEntry,
  type GameMode,
  type OpponentType,
  type PlayerPublicStats,
  type RoomDocument,
} from '../types/carrom';
import { PlayerAvatar } from './PlayerAvatar';
import { PWAInstallButton } from './PWAInstallButton';
import { StitchBottomNav, StitchTopHeader, type AppNavTab } from './StitchHeaderAndNav';

interface HomeLobbyViewProps {
  user: User;
  myStats: PlayerPublicStats | null;
  selectedMode: GameMode;
  friends: FriendEntry[];
  openRooms: RoomDocument[];
  actionError: string;
  onSelectMode: (mode: GameMode) => void;
  onCreateRoom: (opponentType: OpponentType) => Promise<void>;
  onInviteFriend: (friend: FriendEntry) => Promise<void>;
  onOpenJoinRoom: () => void;
  onJoinOpenRoom: (roomCode: string) => Promise<void>;
  onOpenSettings: () => void;
  onSelectNavTab: (tab: AppNavTab) => void;
}

export function HomeLobbyView({
  user,
  myStats,
  selectedMode,
  friends,
  openRooms,
  actionError,
  onSelectMode,
  onCreateRoom,
  onInviteFriend,
  onOpenJoinRoom,
  onJoinOpenRoom,
  onOpenSettings,
  onSelectNavTab,
}: HomeLobbyViewProps) {
  const [creating, setCreating] = useState(false);
  const [invitedId, setInvitedId] = useState<string | null>(null);

  const displayName = myStats?.displayName || user.displayName || 'Vikram Rao';
  const friendCode = myStats?.friendCode || 'BR-8492';

  const handleCreateClick = async (opponentType: OpponentType) => {
    if (creating) return;
    setCreating(true);
    try {
      await onCreateRoom(opponentType);
    } finally {
      setCreating(false);
    }
  };

  const handleInviteFriend = async (id: string, opponentType: OpponentType, friend?: FriendEntry) => {
    if (creating) return;
    setInvitedId(id);
    setCreating(true);
    try {
      if (friend) {
        await onInviteFriend(friend);
      } else {
        await onCreateRoom(opponentType);
      }
    } finally {
      setCreating(false);
      setTimeout(() => setInvitedId(null), 1500);
    }
  };

  const modeCards: {
    id: GameMode;
    title: string;
    subtitle: string;
    icon: string;
    badge?: string;
    iconBgClass: string;
    iconColorClass: string;
  }[] = [
    {
      id: 'classic',
      title: 'Classic Carrom',
      subtitle: '9 pieces each + Red Queen cover',
      icon: 'stars',
      iconBgClass: 'bg-light-surface-variant dark:bg-dark-surface-variant',
      iconColorClass: 'text-queen-crimson',
    },
    {
      id: 'disc-pool',
      title: 'Disc Pool',
      subtitle: 'Fast 2-player race, no Queen',
      icon: 'bolt',
      badge: 'Fast',
      iconBgClass: 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest',
      iconColorClass: 'text-light-primary dark:text-dark-primary',
    },
    {
      id: 'freestyle',
      title: 'Freestyle',
      subtitle: 'Point-based scoring, first to 120',
      icon: 'scoreboard',
      badge: 'Points',
      iconBgClass: 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest',
      iconColorClass: 'text-light-secondary dark:text-dark-secondary',
    },
  ];

  return (
    <div className="min-h-screen stitch-shell bg-light-surface dark:bg-dark-surface flex flex-col justify-between">
      <StitchTopHeader
        displayName={displayName}
        photoURL={myStats?.photoURL || user.photoURL || undefined}
        friendCode={friendCode}
        showUidPill
        onOpenSettings={onOpenSettings}
      />

      <main className="flex-1 px-page-margin py-gutter-sm flex flex-col gap-gutter-lg">
        {actionError && (
          <div
            role="alert"
            className="rounded-lg bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container px-3 py-2 text-body-sm font-medium"
          >
            {actionError}
          </div>
        )}

        {/* Private Room Primary Card */}
        <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex flex-col gap-gutter-md">
          <div className="flex items-start justify-between gap-gutter-sm">
            <div className="flex flex-col gap-gutter-xs">
              <span className="inline-flex items-center gap-1 text-light-primary dark:text-dark-primary font-label text-label-sm">
                <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                  lock
                </span>
                <span>2-Player Private Match</span>
              </span>
              <h1 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                Play with your circle
              </h1>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
              <PWAInstallButton compact />
              <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm">
                <span
                  className="material-symbols-outlined text-body-sm text-light-primary dark:text-dark-primary"
                  aria-hidden="true"
                >
                  mic
                </span>
                <span>Voice Ready</span>
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-gutter-sm">
            <button
              type="button"
              disabled={creating}
              onClick={() => handleCreateClick('pvp')}
              className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-3 rounded-md bg-light-primary text-light-on-primary font-label text-label-lg shadow-sm hover:bg-light-primary-container active:scale-95 disabled:opacity-60 transition-transform duration-state-change ease-state-change"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                add_circle
              </span>
              <span>{creating ? 'Creating...' : 'Create Room'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenJoinRoom}
              className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-3 rounded-md bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface font-label text-label-lg hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant active:scale-95 transition-transform duration-state-change ease-state-change"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                key
              </span>
              <span>Join Code</span>
            </button>
          </div>

          <button
            type="button"
            disabled={creating}
            onClick={() => handleCreateClick('local')}
            className="w-full inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-2.5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40 text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant active:scale-[0.98] disabled:opacity-60 transition-all whitespace-nowrap"
          >
            <span
              className="material-symbols-outlined text-title-md text-light-secondary dark:text-dark-secondary"
              aria-hidden="true"
            >
              smartphone
            </span>
            <span>Offline 2P · Pass &amp; Play (Same Phone)</span>
          </button>
        </section>

        {/* Game Modes Section */}
        <section className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              Choose Carrom Mode
            </h2>
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              3 modes
            </span>
          </div>

          <div className="flex flex-col gap-gutter-sm">
            {modeCards.map((card) => {
              const active = selectedMode === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectMode(card.id)}
                  className={`w-full text-left rounded-xl p-gutter-md flex items-center justify-between gap-gutter-sm transition-colors duration-state-change ease-state-change ${
                    active
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container shadow-sm ring-2 ring-light-primary dark:ring-dark-primary'
                      : 'bg-light-surface-container-low dark:bg-dark-surface-container-low hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                  }`}
                >
                  <div className="flex items-center gap-gutter-sm min-w-0">
                    <div
                      className={`stitch-logo-box rounded-lg flex items-center justify-center shrink-0 ${card.iconBgClass}`}
                    >
                      <span
                        className={`material-symbols-outlined text-headline-md ${card.iconColorClass}`}
                        style={
                          card.id === 'classic' ? { fontVariationSettings: "'FILL' 1" } : undefined
                        }
                        aria-hidden="true"
                      >
                        {card.icon}
                      </span>
                    </div>
                    <div className="flex flex-col">
                      <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
                        {card.title}
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {card.subtitle}
                      </span>
                    </div>
                  </div>
                  {active ? (
                    <span
                      className="material-symbols-outlined text-light-primary dark:text-dark-primary"
                      style={{ fontVariationSettings: "'FILL' 1" }}
                      aria-hidden="true"
                    >
                      check_circle
                    </span>
                  ) : (
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {card.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Friend Circle Online */}
        <section className="flex flex-col gap-gutter-sm pb-gutter-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              Friend Circle
            </h2>
            <button
              type="button"
              onClick={() => onSelectNavTab('circle')}
              className="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline"
            >
              {friends.length + 1} available
            </button>
          </div>

          <div className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-gutter-sm flex flex-col gap-gutter-xs">
            {/* Tara AI Quick Practice Partner */}
            <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container p-3 flex items-center justify-between gap-gutter-sm">
              <div className="flex items-center gap-gutter-sm min-w-0">
                <div className="relative shrink-0">
                  <img
                    src={STITCH_TARA_AVATAR_URL}
                    alt="Tara"
                    className="stitch-avatar-md rounded-full object-cover"
                  />
                  <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-success ring-2 ring-light-surface-container-lowest dark:ring-dark-surface-container" />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface truncate">
                    Tara (Club AI)
                  </span>
                  <span className="font-body text-body-sm text-light-primary dark:text-dark-primary truncate">
                    Online · Ready to play
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={creating}
                onClick={() => handleInviteFriend('tara', 'bot')}
                className="shrink-0 px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition-colors duration-state-change ease-state-change"
              >
                <span>{invitedId === 'tara' ? 'Opening...' : 'Play Now'}</span>
              </button>
            </div>

            {/* Real Friends added via Unique UID */}
            {friends.map((f) => (
              <div
                key={f.uid}
                className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container p-3 flex items-center justify-between gap-gutter-sm"
              >
                <div className="flex items-center gap-gutter-sm min-w-0">
                  <div className="relative shrink-0">
                    <PlayerAvatar
                      src={f.photoURL}
                      name={f.displayName}
                      sizeClass="stitch-avatar-md"
                    />
                    <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-success ring-2 ring-light-surface-container-lowest dark:ring-dark-surface-container" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface truncate">
                      {f.displayName}
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                      {f.friendCode} · Private 2P
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => handleInviteFriend(f.uid, 'pvp', f)}
                  className="shrink-0 px-3 py-1.5 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant transition-colors duration-state-change ease-state-change"
                >
                  <span>{invitedId === f.uid ? 'Invited!' : 'Invite'}</span>
                </button>
              </div>
            ))}

            {/* Open Waiting Public Tables if available */}
            {openRooms.slice(0, 2).map((r) => (
              <div
                key={r.roomCode}
                className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container p-3 flex items-center justify-between gap-gutter-sm"
              >
                <div className="flex items-center gap-gutter-sm min-w-0">
                  <PlayerAvatar
                    src={r.hostPhoto}
                    name={r.hostName}
                    sizeClass="stitch-avatar-md"
                  />
                  <div className="flex flex-col min-w-0">
                    <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface truncate">
                      {r.hostName}&apos;s Room
                    </span>
                    <span className="font-mono text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                      {r.roomCode} · {formatModeLabel(r.mode)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onJoinOpenRoom(r.roomCode)}
                  className="shrink-0 px-3 py-1.5 rounded-full bg-light-secondary text-light-on-secondary font-label text-label-md hover:opacity-90 transition-opacity"
                >
                  <span>{r.hostUid === user.uid ? 'Rejoin' : 'Join'}</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      </main>

      <StitchBottomNav activeTab="lobby" onSelectTab={onSelectNavTab} />
    </div>
  );
}
