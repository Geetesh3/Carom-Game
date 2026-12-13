import { useState } from 'react';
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

type MatchFilter = 'all' | 'won' | 'lost';

function formatMatchDate(createdAt: unknown): string {
  const seconds = (createdAt as { seconds?: number })?.seconds;
  if (!seconds) return 'Recent';
  const date = new Date(seconds * 1000);
  const diffMs = Date.now() - date.getTime();
  const diffDays = Math.floor(diffMs / 86400000);
  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (diffDays <= 0) return `Today, ${timeStr}`;
  if (diffDays === 1) return `Yesterday, ${timeStr}`;
  return `${diffDays}d ago · ${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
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
  const [filter, setFilter] = useState<MatchFilter>('all');

  const displayName = myStats?.displayName || user.displayName || 'Vikram Rao';
  const wins = myStats?.wins ?? 0;
  const matchesPlayed = myStats?.matchesPlayed ?? 0;
  const losses = myStats?.losses ?? Math.max(0, matchesPlayed - wins);
  const queens = myStats?.queensCovered ?? 0;
  const winRate =
    matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0;

  const filteredMatches = recentMatches.filter((m) => {
    if (filter === 'all') return true;
    const iAmHost = m.opponentType === 'local' ? true : m.hostUid === user.uid;
    const iWon =
      (iAmHost && m.winnerRole === 'host') ||
      (!iAmHost && m.winnerRole === 'guest');
    return filter === 'won' ? iWon : !iWon;
  });

  return (
    <div className="min-h-screen stitch-shell bg-light-surface dark:bg-dark-surface flex flex-col justify-between">
      <StitchTopHeader
        displayName={displayName}
        photoURL={myStats?.photoURL || user.photoURL || undefined}
        onOpenSettings={onOpenSettings}
      />

      <main className="flex-1 px-page-margin py-gutter-sm flex flex-col gap-gutter-lg pb-gutter-lg">
        {/* Season Stats Summary */}
        <section className="grid grid-cols-4 gap-gutter-xs sm:gap-gutter-sm">
          <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-2.5 sm:p-3 shadow-sm flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Wins
            </span>
            <span className="font-headline text-headline-md sm:text-headline-lg text-light-primary dark:text-dark-primary tabular-nums">
              {wins}
            </span>
          </div>
          <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-2.5 sm:p-3 shadow-sm flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Lost
            </span>
            <span className="font-headline text-headline-md sm:text-headline-lg text-light-secondary dark:text-dark-secondary tabular-nums">
              {losses}
            </span>
          </div>
          <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-2.5 sm:p-3 shadow-sm flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Queens
            </span>
            <span className="font-headline text-headline-md sm:text-headline-lg text-queen-crimson tabular-nums">
              {queens}
            </span>
          </div>
          <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-2.5 sm:p-3 shadow-sm flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Win %
            </span>
            <span className="font-headline text-headline-md sm:text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
              {winRate}%
            </span>
          </div>
        </section>

        {/* Recent Matches */}
        <section className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm">
            <h1 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              Match Details &amp; History
            </h1>
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
              {filteredMatches.length} saved
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low">
            {(
              [
                { id: 'all', label: `All (${recentMatches.length})` },
                { id: 'won', label: 'Won' },
                { id: 'lost', label: 'Lost' },
              ] as { id: MatchFilter; label: string }[]
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`py-1.5 px-2 rounded-full font-label text-label-sm text-center transition-colors ${
                    active
                      ? 'bg-light-primary text-light-on-primary shadow-xs'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {filteredMatches.length === 0 ? (
            <div className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-gutter-md text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {recentMatches.length === 0
                ? 'Complete a Carrom match to record wins, losses, scores, Queen covers, and opponent stats here.'
                : `No ${filter} matches recorded yet.`}
            </div>
          ) : (
            <div className="flex flex-col gap-gutter-sm">
              {filteredMatches.map((m, idx) => {
                const isLocal = m.opponentType === 'local';
                const iAmHost = isLocal ? true : m.hostUid === user.uid;
                const myName = iAmHost ? m.hostName : m.guestName;
                const myPhoto = iAmHost ? m.hostPhoto : m.guestPhoto;
                const oppName = iAmHost ? m.guestName : m.hostName;
                const oppPhoto = iAmHost ? m.guestPhoto : m.hostPhoto;

                const iWon =
                  (iAmHost && m.winnerRole === 'host') ||
                  (!iAmHost && m.winnerRole === 'guest');
                const myScore = iAmHost ? m.hostScore : m.guestScore;
                const oppScore = iAmHost ? m.guestScore : m.hostScore;
                const myPocketed = iAmHost ? m.hostPocketed : m.guestPocketed;
                const oppPocketed = iAmHost ? m.guestPocketed : m.hostPocketed;

                const myQueen =
                  (iAmHost && m.queenStatus === 'covered_host') ||
                  (!iAmHost && m.queenStatus === 'covered_guest');
                const oppQueen =
                  (iAmHost && m.queenStatus === 'covered_guest') ||
                  (!iAmHost && m.queenStatus === 'covered_host');
                const isForfeit =
                  m.finishType === 'forfeit' ||
                  m.winReason.toLowerCase().includes('default') ||
                  m.winReason.toLowerCase().includes('exited');

                return (
                  <article
                    key={m.id || `${m.roomCode}_${idx}`}
                    className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex flex-col gap-gutter-sm border border-light-outline-variant/25 dark:border-dark-outline-variant/30"
                  >
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <button
                        type="button"
                        onClick={() => onInspectVictory(m)}
                        className="flex items-center gap-gutter-sm text-left min-w-0 flex-1"
                      >
                        <PlayerAvatar
                          src={oppPhoto}
                          name={oppName}
                          sizeClass="stitch-avatar-md"
                          fallbackToStitch
                        />
                        <div className="flex flex-col min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                              {isLocal ? `${myName} vs ${oppName}` : `vs ${oppName}`}
                            </span>
                            {isLocal ? (
                              <span className="shrink-0 px-2 py-0.5 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-label-sm">
                                Same Phone
                              </span>
                            ) : (
                              <span
                                className={`shrink-0 px-2 py-0.5 rounded-full font-label text-label-sm ${
                                  iWon
                                    ? 'bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary'
                                    : 'bg-light-error-container/70 dark:bg-dark-error-container/70 text-light-on-error-container dark:text-dark-on-error-container'
                                }`}
                              >
                                {iWon ? 'Won' : 'Lost'}
                              </span>
                            )}
                            {isForfeit && (
                              <span className="shrink-0 px-2 py-0.5 rounded-full bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-[0.65rem]">
                                Forfeit
                              </span>
                            )}
                          </div>
                          <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                            {formatModeLabel(m.mode)} · {isLocal ? 'Offline 2P' : m.roomCode} ·{' '}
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
                    </div>

                    {/* Detailed Mine & Opponent Breakdown */}
                    <button
                      type="button"
                      onClick={() => onInspectVictory(m)}
                      className="w-full text-left grid grid-cols-2 gap-gutter-xs rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low p-2.5 hover:bg-light-surface-container-high/60 dark:hover:bg-dark-surface-container-high/60 transition-colors"
                    >
                      <div className="flex flex-col gap-0.5 min-w-0 pr-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <PlayerAvatar
                            src={myPhoto}
                            name={myName}
                            sizeClass="w-5 h-5"
                            fallbackToStitch
                          />
                          <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface truncate">
                            {isLocal ? `${myName} (P1)` : 'You'}
                          </span>
                          <span
                            className={`ml-auto shrink-0 font-label text-[0.65rem] px-1.5 py-0.5 rounded-full ${
                              iWon
                                ? 'bg-light-primary/15 text-light-primary dark:text-dark-primary'
                                : 'bg-light-error-container/70 text-light-on-error-container dark:bg-dark-error-container/70 dark:text-dark-on-error-container'
                            }`}
                          >
                            {iWon ? 'Won' : 'Lost'}
                          </span>
                        </div>
                        <span className="font-mono text-label-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                          {myScore} pts · {myPocketed} discs{myQueen ? ' · 👑' : ''}
                        </span>
                      </div>

                      <div className="flex flex-col gap-0.5 min-w-0 pl-2 border-l border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <PlayerAvatar
                            src={oppPhoto}
                            name={oppName}
                            sizeClass="w-5 h-5"
                            fallbackToStitch
                          />
                          <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface truncate">
                            {oppName}
                          </span>
                          <span
                            className={`ml-auto shrink-0 font-label text-[0.65rem] px-1.5 py-0.5 rounded-full ${
                              !iWon
                                ? 'bg-light-primary/15 text-light-primary dark:text-dark-primary'
                                : 'bg-light-error-container/70 text-light-on-error-container dark:bg-dark-error-container/70 dark:text-dark-on-error-container'
                            }`}
                          >
                            {!iWon ? 'Won' : 'Lost'}
                          </span>
                        </div>
                        <span className="font-mono text-label-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">
                          {oppScore} pts · {oppPocketed} discs{oppQueen ? ' · 👑' : ''}
                        </span>
                      </div>
                    </button>

                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant px-0.5">
                      {m.winReason}
                    </p>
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
