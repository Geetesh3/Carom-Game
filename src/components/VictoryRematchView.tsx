import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatModeLabel,
  STITCH_AVATAR_URL,
  type CheerType,
  type PlayerColor,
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

const SCREEN_CONFETTI = [
  { left: '6%', colorClass: 'bg-warning', shape: 'w-2.5 h-1.5 rounded-sm', dur: '4.1s', delay: '0s', drift: '16px', spin: '320deg' },
  { left: '14%', colorClass: 'bg-light-primary', shape: 'w-2 h-2 rounded-full', dur: '4.7s', delay: '0.6s', drift: '-14px', spin: '280deg' },
  { left: '21%', colorClass: 'bg-queen-crimson', shape: 'w-2.5 h-1.5 rounded-sm', dur: '3.9s', delay: '1.1s', drift: '20px', spin: '360deg' },
  { left: '29%', colorClass: 'bg-light-secondary', shape: 'w-2 h-2 rounded-sm', dur: '4.5s', delay: '0.3s', drift: '-18px', spin: '300deg' },
  { left: '37%', colorClass: 'bg-warning', shape: 'w-2 h-2 rounded-full', dur: '4.2s', delay: '1.4s', drift: '14px', spin: '260deg' },
  { left: '45%', colorClass: 'bg-light-primary', shape: 'w-2.5 h-1.5 rounded-sm', dur: '3.8s', delay: '0.8s', drift: '-12px', spin: '380deg' },
  { left: '53%', colorClass: 'bg-queen-crimson', shape: 'w-2 h-2 rounded-full', dur: '4.6s', delay: '0.2s', drift: '22px', spin: '310deg' },
  { left: '61%', colorClass: 'bg-warning', shape: 'w-2.5 h-1.5 rounded-sm', dur: '4.0s', delay: '1.6s', drift: '-20px', spin: '350deg' },
  { left: '69%', colorClass: 'bg-light-secondary', shape: 'w-2 h-2 rounded-sm', dur: '4.4s', delay: '0.5s', drift: '16px', spin: '290deg' },
  { left: '77%', colorClass: 'bg-light-primary', shape: 'w-2 h-2 rounded-full', dur: '3.9s', delay: '1.2s', drift: '-16px', spin: '340deg' },
  { left: '85%', colorClass: 'bg-warning', shape: 'w-2.5 h-1.5 rounded-sm', dur: '4.5s', delay: '0.4s', drift: '12px', spin: '300deg' },
  { left: '93%', colorClass: 'bg-queen-crimson', shape: 'w-2 h-2 rounded-sm', dur: '4.1s', delay: '0.9s', drift: '-18px', spin: '330deg' },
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
  const cleanupTimersRef = useRef<number[]>([]);

  const winnerRole: PlayerRole = room.winnerRole === 'guest' ? 'guest' : 'host';
  const winnerName = winnerRole === 'host' ? room.hostName : room.guestName;
  const winnerPhoto =
    winnerRole === 'host'
      ? room.hostPhoto || STITCH_AVATAR_URL
      : room.guestPhoto || STITCH_AVATAR_URL;
  const opponentName = myRole === 'host' ? room.guestName : room.hostName;

  const hostColor: PlayerColor = room.hostColor === 'black' ? 'black' : 'white';
  const guestColor: PlayerColor = hostColor === 'white' ? 'black' : 'white';
  const winnerColor: PlayerColor = winnerRole === 'host' ? hostColor : guestColor;
  const isFreestyle = room.mode === 'freestyle';

  const myReady = myRole === 'host' ? room.rematchHostReady : room.rematchGuestReady;
  const otherReady = myRole === 'host' ? room.rematchGuestReady : room.rematchHostReady;

  const spawnGlitterBurst = useCallback(() => {
    const base = Date.now() + Math.random() * 1000;
    const next: BurstPiece[] = Array.from({ length: 14 }, (_, i) => ({
      id: base + i,
      left: `${6 + Math.random() * 88}%`,
      colorClass: BURST_COLORS[i % BURST_COLORS.length],
      dur: `${1.7 + Math.random() * 1.4}s`,
      delay: `${Math.random() * 0.25}s`,
    }));
    setBurstPieces((prev) => [...prev.slice(-28), ...next]);
    const t = window.setTimeout(() => {
      setBurstPieces((prev) => prev.filter((p) => !next.some((n) => n.id === p.id)));
    }, 3400);
    cleanupTimersRef.current.push(t);
  }, []);

  useEffect(() => {
    return () => {
      cleanupTimersRef.current.forEach((t) => window.clearTimeout(t));
      cleanupTimersRef.current = [];
    };
  }, []);

  // Play victory fanfare & launch multi-wave confetti bursts on match finish
  useEffect(() => {
    if (isHistoryPreview) return;
    soundFX.playVictory();
    spawnGlitterBurst();
    const wave2 = window.setTimeout(() => spawnGlitterBurst(), 420);
    const wave3 = window.setTimeout(() => spawnGlitterBurst(), 900);
    return () => {
      window.clearTimeout(wave2);
      window.clearTimeout(wave3);
    };
  }, [isHistoryPreview, room.roomCode, room.turnCount, spawnGlitterBurst]);

  // Trigger burst & chime when a new remote cheer arrives
  useEffect(() => {
    if (cheers.length === 0) return;
    const latest = cheers[0];
    setCheerStatus(`${latest.senderName}: "${latest.message}"`);
    spawnGlitterBurst();
    soundFX.playCheer();
    const timer = setTimeout(() => setCheerStatus(''), 2600);
    return () => clearTimeout(timer);
  }, [cheers, spawnGlitterBurst]);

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
    <div className="relative min-h-screen stitch-shell px-page-margin py-gutter-lg flex flex-col justify-between gap-gutter-md overflow-x-hidden">
      {/* Full-Screen Victory Confetti Cascade */}
      {!isHistoryPreview && (
        <div
          className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
          aria-hidden="true"
        >
          {SCREEN_CONFETTI.map((item, idx) => (
            <span
              key={idx}
              className={`celebration-confetti opacity-0 ${item.shape} ${item.colorClass}`}
              style={{
                left: item.left,
                ['--dur' as string]: item.dur,
                ['--delay' as string]: item.delay,
                ['--drift' as string]: item.drift,
                ['--spin' as string]: item.spin,
              }}
            />
          ))}
        </div>
      )}

      {/* Top Room & Voice / Offline Status */}
      <header className="relative z-10 flex items-center justify-between gap-gutter-sm">
        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low font-mono text-label-md text-light-on-surface dark:text-dark-on-surface tabular-nums whitespace-nowrap shrink-0">
          {isLocalMatch ? '2P OFFLINE' : room.roomCode} · {formatModeLabel(room.mode)}
        </span>
        {isLocalMatch ? (
          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-label-sm whitespace-nowrap shrink-0">
            <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
              phonelink_ring
            </span>
            <span>Pass &amp; Play · Same Phone</span>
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

      <main className="relative z-10 flex-1 flex flex-col justify-center gap-gutter-md">
        {/* Winner Celebration Card */}
        <section
          id="winner-banner"
          className="relative overflow-hidden rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-[clamp(1.1rem,0.9rem+0.9vw,1.65rem)] shadow-md border border-warning/35 dark:border-warning/30 flex flex-col items-center text-center gap-[clamp(0.7rem,0.55rem+0.55vw,1rem)]"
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

          {/* Champion Trophy & Flag Ribbon */}
          <div className="relative z-10 inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-warning/18 text-light-secondary dark:text-warning font-label text-label-sm whitespace-nowrap">
            <span
              className="material-symbols-outlined text-body-md text-warning"
              style={{ fontVariationSettings: "'FILL' 1" }}
              aria-hidden="true"
            >
              emoji_events
            </span>
            <span>
              {isLocalMatch ? 'Offline Champion · 1st Place' : 'Champion Flag · 1st Place'}
            </span>
            <span
              className="winner-flag-wave material-symbols-outlined text-body-md text-light-secondary dark:text-dark-secondary"
              style={{ fontVariationSettings: "'FILL' 1" }}
              aria-hidden="true"
            >
              flag
            </span>
          </div>

          {/* Winner Avatar & Trophy Emblem */}
          <div className="relative z-10 celebration-pop mt-1">
            <PlayerAvatar
              src={winnerPhoto}
              name={winnerName}
              sizeClass="w-[clamp(4.5rem,4rem+1.8vw,5.75rem)] h-[clamp(4.5rem,4rem+1.8vw,5.75rem)]"
              fallbackToStitch
              className="ring-4 ring-warning shadow-md"
            />
            <span className="absolute -top-1.5 -right-1.5 w-[clamp(1.85rem,1.6rem+0.7vw,2.35rem)] h-[clamp(1.85rem,1.6rem+0.7vw,2.35rem)] rounded-full bg-warning text-light-on-surface flex items-center justify-center shadow-sm ring-2 ring-light-surface-container-lowest dark:ring-dark-surface-container">
              <span
                className="material-symbols-outlined text-body-md"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                emoji_events
              </span>
            </span>
            <span className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-light-primary text-light-on-primary dark:bg-dark-primary dark:text-dark-on-primary font-label text-label-sm shadow-sm whitespace-nowrap">
              {isLocalMatch ? (winnerRole === 'host' ? 'P1 Winner' : 'P2 Winner') : 'Winner'}
            </span>
          </div>

          <div className="relative z-10 flex flex-col items-center gap-1.5 pt-2">
            <h1 className="font-display text-display-lg-mobile text-light-on-surface dark:text-dark-on-surface text-balance">
              {winnerName} Wins!
            </h1>
            {!isFreestyle && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                <span
                  className={`w-2.5 h-2.5 rounded-full border ${
                    winnerColor === 'white'
                      ? 'bg-[#FDFBF5] border-[#B7A68B]'
                      : 'bg-[#2B2E33] border-[#666A73]'
                  }`}
                  aria-hidden="true"
                />
                <span>{winnerColor === 'white' ? 'White Discs' : 'Black Discs'}</span>
              </span>
            )}
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-balance">
              {room.winReason || 'Cleared all pieces and clinched the Carrom board.'}
            </p>
          </div>

          {/* Interactive Cheer & Glitter Burst Bar */}
          <div className="relative z-10 w-full flex flex-wrap items-center justify-center gap-1.5">
            <button
              type="button"
              onClick={() => handleCheerClick('gg', 'GG! Well played')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm transition-colors whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-body-sm text-light-primary dark:text-dark-primary" aria-hidden="true">
                thumb_up
              </span>
              <span>GG!</span>
            </button>
            <button
              type="button"
              onClick={() => handleCheerClick('queen', 'Queen Cover!')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm transition-colors whitespace-nowrap"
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
              onClick={() => handleCheerClick('glitter', 'Celebration Burst!')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm transition-colors whitespace-nowrap"
            >
              <span
                className="material-symbols-outlined text-body-sm text-warning"
                style={{ fontVariationSettings: "'FILL' 1" }}
                aria-hidden="true"
              >
                celebration
              </span>
              <span>Celebrate</span>
            </button>
            <button
              type="button"
              onClick={() => handleCheerClick('rematch', 'One More!')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm transition-colors whitespace-nowrap"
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
            <div
              className={`rounded-lg p-3 flex flex-col items-center gap-1 transition-colors ${
                winnerRole === 'host'
                  ? 'bg-warning/10 dark:bg-warning/10 ring-1 ring-warning/50'
                  : 'bg-light-surface-container-low dark:bg-dark-surface-container-low'
              }`}
            >
              <div className="flex items-center justify-center gap-1.5 max-w-full">
                {!isFreestyle && (
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 border ${
                      hostColor === 'white'
                        ? 'bg-[#FDFBF5] border-[#B7A68B]'
                        : 'bg-[#2B2E33] border-[#666A73]'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span className="font-label text-label-sm text-light-primary dark:text-dark-primary truncate">
                  {room.hostName}{' '}
                  {isLocalMatch ? '(P1)' : myRole === 'host' && !isHistoryPreview ? '(You)' : ''}
                </span>
                <span
                  className={`shrink-0 px-1.5 py-0.5 rounded-full font-label text-[0.65rem] whitespace-nowrap ${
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

            <div
              className={`rounded-lg p-3 flex flex-col items-center gap-1 transition-colors ${
                winnerRole === 'guest'
                  ? 'bg-warning/10 dark:bg-warning/10 ring-1 ring-warning/50'
                  : 'bg-light-surface-container-low dark:bg-dark-surface-container-low'
              }`}
            >
              <div className="flex items-center justify-center gap-1.5 max-w-full">
                {!isFreestyle && (
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 border ${
                      guestColor === 'white'
                        ? 'bg-[#FDFBF5] border-[#B7A68B]'
                        : 'bg-[#2B2E33] border-[#666A73]'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span className="font-label text-label-sm text-light-secondary dark:text-dark-secondary truncate">
                  {room.guestName}{' '}
                  {isLocalMatch ? '(P2)' : myRole === 'guest' && !isHistoryPreview ? '(You)' : ''}
                </span>
                <span
                  className={`shrink-0 px-1.5 py-0.5 rounded-full font-label text-[0.65rem] whitespace-nowrap ${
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
      <footer className="relative z-10 flex flex-col gap-gutter-sm pb-gutter-sm">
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
