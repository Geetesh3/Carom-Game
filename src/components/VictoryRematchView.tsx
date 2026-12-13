import { useEffect, useState } from 'react';
import {
  formatModeLabel,
  STITCH_AVATAR_URL,
  type CheerType,
  type PlayerRole,
  type RoomCheer,
  type RoomDocument,
} from '../types/carrom';
import type { WebRTCVoiceState } from '../hooks/useWebRTCVoice';
import { PlayerAvatar } from './PlayerAvatar';
import { soundFX } from '../lib/sound';

interface BurstPiece {
  id: number;
  left: string;
  colorClass: string;
  dur: string;
  delay: string;
}

interface VictoryRematchViewProps {
  room: RoomDocument;
  myRole: PlayerRole;
  cheers: RoomCheer[];
  isHistoryPreview?: boolean;
  rematchPending: boolean;
  micActive?: boolean;
  voiceState?: WebRTCVoiceState;
  onSendCheer: (cheerType: CheerType, label: string) => Promise<void>;
  onToggleVoice: () => Promise<void>;
  onPlayRematch: () => Promise<void>;
  onBackToLobby: () => void;
}

const BURST_COLORS = [
  'bg-warning',
  'bg-light-primary',
  'bg-light-secondary',
  'bg-queen-crimson',
];

export function VictoryRematchView({
  room,
  myRole,
  cheers,
  isHistoryPreview = false,
  rematchPending,
  micActive,
  voiceState,
  onSendCheer,
  onToggleVoice,
  onPlayRematch,
  onBackToLobby,
}: VictoryRematchViewProps) {
  const effectiveMic = micActive ?? room.voiceLive;
  const isLocalMatch = room.opponentType === 'local';
  const [burstPieces, setBurstPieces] = useState<BurstPiece[]>([]);
  const [cheerStatus, setCheerStatus] = useState<string>('');
  const [sendingCheer, setSendingCheer] = useState(false);

  const winnerRole: PlayerRole = room.winnerRole === 'guest' ? 'guest' : 'host';
  const winnerName = winnerRole === 'host' ? room.hostName : room.guestName;
  const winnerPhoto =
    winnerRole === 'host'
      ? room.hostPhoto || STITCH_AVATAR_URL
      : room.guestPhoto || STITCH_AVATAR_URL;
  const opponentName = myRole === 'host' ? room.guestName : room.hostName;

  const myReady = myRole === 'host' ? room.rematchHostReady : room.rematchGuestReady;
  const otherReady = myRole === 'host' ? room.rematchGuestReady : room.rematchHostReady;

  const spawnGlitterBurst = () => {
    const base = Date.now() + Math.random() * 1000;
    const next: BurstPiece[] = Array.from({ length: 10 }, (_, i) => ({
      id: base + i,
      left: `${8 + Math.random() * 84}%`,
      colorClass: BURST_COLORS[i % BURST_COLORS.length],
      dur: `${1.8 + Math.random() * 1.4}s`,
      delay: `${Math.random() * 0.25}s`,
    }));
    setBurstPieces((prev) => [...prev.slice(-20), ...next]);
    setTimeout(() => {
      setBurstPieces((prev) => prev.filter((p) => !next.some((n) => n.id === p.id)));
    }, 3400);
  };

  // Play victory fanfare once when a live match finishes (if enabled in Audio Settings)
  useEffect(() => {
    if (isHistoryPreview) return;
    soundFX.playVictory();
  }, [isHistoryPreview, room.roomCode, room.turnCount]);

  // Trigger burst & chime when a new remote cheer arrives
  useEffect(() => {
    if (cheers.length === 0) return;
    const latest = cheers[0];
    setCheerStatus(`${latest.senderName}: "${latest.message}"`);
    spawnGlitterBurst();
    soundFX.playCheer();
    const timer = setTimeout(() => setCheerStatus(''), 2600);
    return () => clearTimeout(timer);
  }, [cheers[0]?.id, cheers[0]?.message]);

  const handleCheerClick = async (cheerType: CheerType, message: string) => {
    spawnGlitterBurst();
    soundFX.playCheer();
    const statusText = isLocalMatch
      ? `${message}!`
      : `Sent "${message}" to ${opponentName}`;
    setCheerStatus(statusText);
    if (!isHistoryPreview && !sendingCheer) {
      setSendingCheer(true);
      try {
        await onSendCheer(cheerType, message);
      } finally {
        setSendingCheer(false);
      }
    }
    setTimeout(() => {
      setCheerStatus((curr) => (curr === statusText ? '' : curr));
    }, 2200);
  };

  const hostDetail =
    room.queenStatus === 'covered_host'
      ? `${room.hostPocketed} discs + Queen`
      : `${room.hostPocketed} discs pocketed`;
  const guestDetail =
    room.queenStatus === 'covered_guest'
      ? `${room.guestPocketed} discs + Queen`
      : `${room.guestPocketed} discs pocketed`;

  let rematchLabel = 'Play Rematch';
  if (isHistoryPreview) {
    rematchLabel = 'New Match in Lobby';
  } else if (rematchPending) {
    rematchLabel = 'Starting Rematch...';
  } else if (myReady && room.opponentType === 'pvp') {
    rematchLabel = `Waiting for ${room.guestName === opponentName ? opponentName : room.hostName}...`;
  } else if (otherReady && room.opponentType === 'pvp') {
    rematchLabel = `Accept Rematch (${opponentName} Ready)`;
  }

  return (
    <div className="min-h-screen stitch-shell px-page-margin py-gutter-lg flex flex-col justify-between gap-gutter-md">
      {/* Top Room & Voice / Offline Status */}
      <header className="flex items-center justify-between gap-gutter-sm">
        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low font-mono text-label-md text-light-on-surface dark:text-dark-on-surface tabular-nums whitespace-nowrap shrink-0">
          {isLocalMatch ? '2P OFFLINE' : room.roomCode} · {formatModeLabel(room.mode)}
        </span>
        {isLocalMatch ? (
          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-label-sm whitespace-nowrap shrink-0">
            <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
              phonelink_ring
            </span>
            <span>Offline · Same Phone</span>
          </span>
        ) : (
          <button
            type="button"
            onClick={onToggleVoice}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full font-label text-label-sm transition-colors whitespace-nowrap shrink-0 ${
              effectiveMic
                ? 'bg-light-primary/10 text-light-primary dark:bg-dark-primary/15 dark:text-dark-primary'
                : 'bg-light-surface-container-high text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant'
            }`}
            title="Toggle microphone"
          >
            <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
              {effectiveMic
                ? voiceState?.isLocalSpeaking || voiceState?.isRemoteSpeaking
                  ? 'graphic_eq'
                  : 'mic'
                : 'mic_off'}
            </span>
            <span>
              {effectiveMic
                ? voiceState?.status === 'connected'
                  ? 'Voice Connected'
                  : 'Voice Still Live'
                : 'Mic Muted'}
            </span>
          </button>
        )}
      </header>

      <main className="flex-1 flex flex-col justify-center gap-gutter-md">
        {/* Winner Banner with Winner Flag & Glitter Animation */}
        <section
          id="winner-banner"
          className="relative overflow-hidden rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-[clamp(1rem,0.85rem+0.8vw,1.5rem)] shadow-sm border border-light-outline-variant/25 dark:border-dark-outline-variant/30 flex flex-col items-center text-center gap-[clamp(0.65rem,0.5rem+0.55vw,0.95rem)]"
        >
          {/* Animated Glitter & Sparkle Layer */}
          <div
            id="glitter-layer"
            className="absolute inset-0 pointer-events-none overflow-hidden"
            aria-hidden="true"
          >
            <span
              className="glitter-piece w-2.5 h-2.5 rounded-sm bg-warning/80"
              style={{ left: '10%', top: '-8px', ['--dur' as string]: '2.9s', ['--delay' as string]: '0s' }}
            />
            <span
              className="glitter-piece w-2 h-2 rounded-full bg-light-primary/70"
              style={{ left: '24%', top: '-10px', ['--dur' as string]: '3.4s', ['--delay' as string]: '0.4s' }}
            />
            <span
              className="glitter-piece w-2.5 h-1.5 rounded-sm bg-light-secondary/80"
              style={{ left: '42%', top: '-6px', ['--dur' as string]: '2.7s', ['--delay' as string]: '0.8s' }}
            />
            <span
              className="glitter-piece w-2 h-2 rounded-full bg-warning"
              style={{ left: '62%', top: '-10px', ['--dur' as string]: '3.1s', ['--delay' as string]: '0.2s' }}
            />
            <span
              className="glitter-piece w-2.5 h-2.5 rounded-sm bg-light-primary/80"
              style={{ left: '78%', top: '-8px', ['--dur' as string]: '3.5s', ['--delay' as string]: '0.6s' }}
            />
            <span
              className="glitter-piece w-2 h-1.5 rounded-sm bg-queen-crimson/80"
              style={{ left: '90%', top: '-10px', ['--dur' as string]: '2.8s', ['--delay' as string]: '1.1s' }}
            />

            {burstPieces.map((piece) => (
              <span
                key={piece.id}
                className={`glitter-piece w-2 h-2 rounded-sm ${piece.colorClass}`}
                style={{
                  left: piece.left,
                  top: '-8px',
                  ['--dur' as string]: piece.dur,
                  ['--delay' as string]: piece.delay,
                }}
              />
            ))}

            <span
              className="glitter-sparkle material-symbols-outlined absolute top-4 left-5 text-base text-warning"
              style={{ fontVariationSettings: "'FILL' 1", ['--delay' as string]: '0.1s' }}
            >
              auto_awesome
            </span>
            <span
              className="glitter-sparkle material-symbols-outlined absolute top-6 right-5 text-base text-light-secondary"
              style={{ fontVariationSettings: "'FILL' 1", ['--delay' as string]: '0.7s' }}
            >
              auto_awesome
            </span>
            <span
              className="glitter-sparkle material-symbols-outlined absolute top-20 left-8 text-xs text-light-primary"
              style={{ fontVariationSettings: "'FILL' 1", ['--delay' as string]: '0.4s' }}
            >
              spark
            </span>
            <span
              className="glitter-sparkle material-symbols-outlined absolute top-20 right-8 text-xs text-warning"
              style={{ fontVariationSettings: "'FILL' 1", ['--delay' as string]: '1s' }}
            >
              spark
            </span>
          </div>

          {/* Winner Flag Ribbon */}
          <div className="relative z-10 inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-warning/15 text-light-secondary dark:text-dark-secondary font-label text-label-sm">
            <span
              className="winner-flag-wave material-symbols-outlined text-body-md text-light-secondary dark:text-dark-secondary"
              style={{ fontVariationSettings: "'FILL' 1" }}
              aria-hidden="true"
            >
              flag
            </span>
            <span>Champion Flag · 1st Place</span>
          </div>

          {/* Winner Avatar & Flag Badge */}
          <div className="relative z-10">
            <PlayerAvatar
              src={winnerPhoto}
              name={winnerName}
              sizeClass="w-[clamp(4.25rem,3.8rem+1.8vw,5.5rem)] h-[clamp(4.25rem,3.8rem+1.8vw,5.5rem)]"
              fallbackToStitch
              className="ring-4 ring-light-primary dark:ring-dark-primary"
            />
            <span className="absolute -top-1 -right-1 w-[clamp(1.75rem,1.5rem+0.7vw,2.25rem)] h-[clamp(1.75rem,1.5rem+0.7vw,2.25rem)] rounded-full bg-warning text-light-on-surface flex items-center justify-center shadow-sm ring-2 ring-light-surface-container-lowest dark:ring-dark-surface-container">
              <span
                className="winner-flag-wave material-symbols-outlined text-body-md"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                tour
              </span>
            </span>
            <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-light-surface-variant dark:bg-dark-surface-variant text-light-primary dark:text-dark-primary font-label text-label-sm shadow-sm whitespace-nowrap">
              Winner
            </span>
          </div>

          <div className="relative z-10 flex flex-col gap-1 pt-1">
            <h1 className="font-display text-display-lg-mobile text-light-on-surface dark:text-dark-on-surface text-balance">
              {winnerName} Wins!
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {room.winReason || 'Cleared all white pieces and covered the Red Queen.'}
            </p>
          </div>

          {/* Interactive Cheer & Glitter Burst Bar */}
          <div className="relative z-10 w-full flex flex-wrap items-center justify-center gap-1.5">
            <button
              type="button"
              onClick={() => handleCheerClick('gg', 'GG! Well played')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm transition-colors"
            >
              <span className="material-symbols-outlined text-body-sm text-light-primary dark:text-dark-primary" aria-hidden="true">
                thumb_up
              </span>
              <span>GG!</span>
            </button>
            <button
              type="button"
              onClick={() => handleCheerClick('queen', 'Queen Cover!')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm transition-colors"
            >
              <span
                className="material-symbols-outlined text-body-sm text-queen-crimson"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                workspace_premium
              </span>
              <span>Queen!</span>
            </button>
            <button
              type="button"
              onClick={() => handleCheerClick('glitter', 'Sparkle Burst!')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm transition-colors"
            >
              <span
                className="material-symbols-outlined text-body-sm text-warning"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                auto_awesome
              </span>
              <span>Glitter</span>
            </button>
            <button
              type="button"
              onClick={() => handleCheerClick('rematch', 'One More!')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm transition-colors"
            >
              <span
                className="material-symbols-outlined text-body-sm text-light-secondary dark:text-dark-secondary"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                local_fire_department
              </span>
              <span>Rematch</span>
            </button>
          </div>

          <p
            className="relative z-10 font-label text-label-sm text-light-primary dark:text-dark-primary min-h-[16px]"
            aria-live="polite"
          >
            {cheerStatus}
          </p>

          {/* Score Comparison */}
          <div className="relative z-10 w-full grid grid-cols-2 gap-gutter-sm pt-2 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex flex-col items-center gap-1">
              <div className="flex items-center justify-center gap-1.5 max-w-full">
                <span className="font-label text-label-sm text-light-primary dark:text-dark-primary truncate">
                  {room.hostName}{' '}
                  {isLocalMatch ? '(P1)' : myRole === 'host' && !isHistoryPreview ? '(You)' : ''}
                </span>
                <span
                  className={`shrink-0 px-1.5 py-0.5 rounded-full font-label text-[0.65rem] ${
                    winnerRole === 'host'
                      ? 'bg-light-primary/15 text-light-primary dark:text-dark-primary'
                      : 'bg-light-error-container/75 text-light-on-error-container dark:bg-dark-error-container/75 dark:text-dark-on-error-container'
                  }`}
                >
                  {winnerRole === 'host' ? 'Won' : 'Lost'}
                </span>
              </div>
              <span className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {room.hostScore}{' '}
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  pts
                </span>
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {hostDetail}
              </span>
            </div>
            <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex flex-col items-center gap-1">
              <div className="flex items-center justify-center gap-1.5 max-w-full">
                <span className="font-label text-label-sm text-light-secondary dark:text-dark-secondary truncate">
                  {room.guestName}{' '}
                  {isLocalMatch ? '(P2)' : myRole === 'guest' && !isHistoryPreview ? '(You)' : ''}
                </span>
                <span
                  className={`shrink-0 px-1.5 py-0.5 rounded-full font-label text-[0.65rem] ${
                    winnerRole === 'guest'
                      ? 'bg-light-primary/15 text-light-primary dark:text-dark-primary'
                      : 'bg-light-error-container/75 text-light-on-error-container dark:bg-dark-error-container/75 dark:text-dark-on-error-container'
                  }`}
                >
                  {winnerRole === 'guest' ? 'Won' : 'Lost'}
                </span>
              </div>
              <span className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {room.guestScore}{' '}
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  pts
                </span>
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {guestDetail}
              </span>
            </div>
          </div>
        </section>
      </main>

      {/* Rematch & Lobby Actions */}
      <footer className="flex flex-col gap-gutter-sm pb-gutter-sm">
        {!isHistoryPreview && (
          <button
            type="button"
            disabled={rematchPending || (myReady && room.opponentType === 'pvp')}
            onClick={onPlayRematch}
            className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-lg shadow-sm hover:bg-light-primary-container active:scale-[0.98] disabled:opacity-65 transition-all whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              replay
            </span>
            <span>{rematchLabel}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onBackToLobby}
          className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 rounded-md bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface font-label text-label-lg hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant active:scale-[0.98] transition-all whitespace-nowrap"
        >
          <span className="material-symbols-outlined text-title-md" aria-hidden="true">
            home
          </span>
          <span>Back to Lobby</span>
        </button>
      </footer>
    </div>
  );
}
