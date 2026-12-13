import type { User } from 'firebase/auth';
import {
  formatModeLabel,
  type MatchRecord,
  type OpponentType,
  type PlayerPublicStats,
} from '../types/carrom';
import { PlayerAvatar } from './PlayerAvatar';
import { StitchBottomNav, StitchTopHeader, type AppNavTab } from './StitchHeaderAndNav';

interface MatchHistoryViewProps {
  user: User;
  myStats: PlayerPublicStats | null;
  recentMatches: MatchRecord[];
  onRematchFromHistory: (opponentType: OpponentType, mode: MatchRecord['mode']) => Promise<void>;
  onInspectVictory: (match: MatchRecord) => void;
  onOpenSettings: () => void;
  onSelectNavTab: (tab: AppNavTab) => void;
}

function formatMatchDate(createdAt: unknown): string {
  const seconds = (createdAt as { seconds?: number })?.seconds;
  if (!seconds) return 'Recent';
  const diffMs = Date.now() - seconds * 1000;
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return `${diffDays}d ago`;
}

export function MatchHistoryView({
  user,
  myStats,
  recentMatches,
  onRematchFromHistory,
  onInspectVictory,
  onOpenSettings,
  onSelectNavTab,
}: MatchHistoryViewProps) {
  const displayName = myStats?.displayName || user.displayName || 'Vikram Rao';
  const wins = myStats?.wins ?? 0;
  const queens = myStats?.queensCovered ?? 0;
  const matchesPlayed = myStats?.matchesPlayed ?? 0;
  const winRate =
    matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0;

  return (
    <div className="min-h-screen stitch-shell bg-light-surface dark:bg-dark-surface flex flex-col justify-between">
      <StitchTopHeader
        displayName={displayName}
        photoURL={myStats?.photoURL || user.photoURL || undefined}
        onOpenSettings={onOpenSettings}
      />

      <main className="flex-1 px-page-margin py-gutter-sm flex flex-col gap-gutter-lg pb-gutter-lg">
        {/* Season Stats Summary */}
        <section className="grid grid-cols-3 gap-gutter-sm">
          <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-3 shadow-sm flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Wins
            </span>
            <span className="font-headline text-headline-lg text-light-primary dark:text-dark-primary tabular-nums">
              {wins}
            </span>
          </div>
          <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-3 shadow-sm flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Queens
            </span>
            <span className="font-headline text-headline-lg text-queen-crimson tabular-nums">
              {queens}
            </span>
          </div>
          <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-3 shadow-sm flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Win Rate
            </span>
            <span className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
              {winRate}%
            </span>
          </div>
        </section>

        {/* Recent Matches */}
        <section className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between">
            <h1 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              Recent Private Matches
            </h1>
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {recentMatches.length} saved
            </span>
          </div>

          {recentMatches.length === 0 ? (
            <div className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-gutter-md text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Complete a Carrom match to record your scores, Queen covers, and rematches here.
            </div>
          ) : (
            <div className="flex flex-col gap-gutter-sm">
              {recentMatches.map((m, idx) => {
                const iAmHost = m.hostUid === user.uid;
                const oppName = iAmHost ? m.guestName : m.hostName;
                const oppPhoto = iAmHost ? m.guestPhoto : m.hostPhoto;
                const iWon =
                  (iAmHost && m.winnerRole === 'host') ||
                  (!iAmHost && m.winnerRole === 'guest');
                const myScore = iAmHost ? m.hostScore : m.guestScore;
                const oppScore = iAmHost ? m.guestScore : m.hostScore;

                return (
                  <article
                    key={m.id || `${m.roomCode}_${idx}`}
                    className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex items-center justify-between gap-gutter-sm"
                  >
                    <button
                      type="button"
                      onClick={() => onInspectVictory(m)}
                      className="flex items-center gap-gutter-sm text-left min-w-0 flex-1"
                    >
                      <PlayerAvatar
                        src={oppPhoto}
                        name={oppName}
                        sizeClass="stitch-avatar-md"
                      />
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-gutter-xs">
                          <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                            vs {oppName}
                          </span>
                          <span
                            className={`shrink-0 px-2 py-0.5 rounded-full font-label text-label-sm ${
                              iWon
                                ? 'bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary'
                                : 'bg-light-secondary/10 dark:bg-dark-secondary/15 text-light-secondary dark:text-dark-secondary'
                            }`}
                          >
                            {iWon ? 'Won' : 'Lost'}
                          </span>
                        </div>
                        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                          {formatModeLabel(m.mode)} · {myScore} – {oppScore} ·{' '}
                          {formatMatchDate(m.createdAt)}
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onRematchFromHistory(m.opponentType, m.mode)}
                      className="shrink-0 px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition-colors"
                    >
                      <span>Rematch</span>
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <StitchBottomNav activeTab="matches" onSelectTab={onSelectNavTab} />
    </div>
  );
}
