import { useEffect, useRef, useState } from 'react';
import type { WebRTCVoiceState } from '../hooks/useWebRTCVoice';
import { soundFX } from '../lib/sound';
import {
  formatBoardStyleLabel,
  formatDiscStyleLabel,
  formatModeLabel,
  STITCH_AVATAR_URL,
  STITCH_TARA_AVATAR_URL,
  type BoardStyle,
  type DiscStyle,
  type FriendEntry,
  type GameMode,
  type OpponentType,
  type PlayerRole,
  type RoomDocument,
} from '../types/carrom';
import { PlayerAvatar } from './PlayerAvatar';

interface PrivateRoomSetupViewProps {
  room: RoomDocument;
  myRole: PlayerRole;
  friends?: FriendEntry[];
  micActive?: boolean;
  voiceState?: WebRTCVoiceState;
  onUpdateSetup: (updates: {
    mode?: GameMode;
    boardStyle?: BoardStyle;
    discStyle?: DiscStyle;
    isPrivate?: boolean;
    styleFinalized?: boolean;
    opponentType?: OpponentType;
    hostName?: string;
    guestName?: string;
    status?: 'setup' | 'waiting' | 'playing';
  }) => Promise<void>;
  onToggleVoice: () => Promise<void>;
  onInviteFriendToRoom?: (friend: FriendEntry) => Promise<void>;
  onBack: () => Promise<void>;
}

const PREVIEW_DISCS = [
  { type: 'queen' as const, x: 170, y: 170 },
  { type: 'white' as const, x: 170, y: 149 },
  { type: 'white' as const, x: 188, y: 160 },
  { type: 'white' as const, x: 188, y: 180 },
  { type: 'white' as const, x: 152, y: 180 },
  { type: 'white' as const, x: 152, y: 160 },
  { type: 'white' as const, x: 170, y: 191 },
  { type: 'white' as const, x: 205, y: 146 },
  { type: 'white' as const, x: 130, y: 152 },
  { type: 'white' as const, x: 196, y: 208 },
  { type: 'black' as const, x: 170, y: 128 },
  { type: 'black' as const, x: 206, y: 170 },
  { type: 'black' as const, x: 134, y: 170 },
  { type: 'black' as const, x: 150, y: 136 },
  { type: 'black' as const, x: 190, y: 136 },
  { type: 'black' as const, x: 150, y: 204 },
  { type: 'black' as const, x: 190, y: 204 },
  { type: 'black' as const, x: 118, y: 194 },
  { type: 'black' as const, x: 222, y: 186 },
];

const BOARD_CONFIGS: Record<
  BoardStyle,
  { label: string; woodUrl: string; frame: string; stroke: string; dotFill: string }
> = {
  classic: {
    label: 'Maple',
    woodUrl: 'url(#pre-wood-classic)',
    frame: '#4A2C1D',
    stroke: '#7A4426',
    dotFill: '#C42B3B',
  },
  emerald: {
    label: 'Emerald',
    woodUrl: 'url(#pre-wood-emerald)',
    frame: '#005235',
    stroke: '#1A6B4A',
    dotFill: '#1A6B4A',
  },
  royal: {
    label: 'Royal',
    woodUrl: 'url(#pre-wood-royal)',
    frame: '#432859',
    stroke: '#5E3A78',
    dotFill: '#D4892A',
  },
};

export function PrivateRoomSetupView({
  room,
  myRole,
  friends = [],
  micActive,
  voiceState,
  onUpdateSetup,
  onToggleVoice,
  onInviteFriendToRoom,
  onBack,
}: PrivateRoomSetupViewProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [starting, setStarting] = useState(false);
  const [invitedFriendUids, setInvitedFriendUids] = useState<Record<string, boolean>>({});
  const [joinedAlertName, setJoinedAlertName] = useState('');
  const [p1Name, setP1Name] = useState(room.hostName || 'Player 1');
  const [p2Name, setP2Name] = useState(room.guestName || 'Player 2');
  const prevGuestUidRef = useRef<string>(room.guestUid);

  const isLocalMatch = room.opponentType === 'local';
  const isHost = isLocalMatch || myRole === 'host';
  const hasSecondPlayer =
    isLocalMatch || room.opponentType === 'bot' || Boolean(room.guestUid);
  const boardStyle: BoardStyle = room.boardStyle || 'classic';
  const discStyle: DiscStyle = room.discStyle || 'wood';
  const boardCfg = BOARD_CONFIGS[boardStyle] || BOARD_CONFIGS.classic;
  const effectiveMicOn = micActive ?? room.voiceLive;

  useEffect(() => {
    setP1Name(room.hostName || 'Player 1');
  }, [room.hostName]);

  useEffect(() => {
    setP2Name(room.guestName || 'Player 2');
  }, [room.guestName]);

  useEffect(() => {
    const prev = prevGuestUidRef.current;
    prevGuestUidRef.current = room.guestUid;
    if (!prev && room.guestUid && room.opponentType === 'pvp') {
      soundFX.playCheer();
      setJoinedAlertName(room.guestName || 'Friend');
      const timer = window.setTimeout(() => setJoinedAlertName(''), 3500);
      return () => clearTimeout(timer);
    }
  }, [room.guestUid, room.guestName, room.opponentType]);

  const visiblePreviewDiscs =
    room.mode === 'disc-pool'
      ? PREVIEW_DISCS.filter((d) => d.type !== 'queen')
      : PREVIEW_DISCS;

  const styleLabel = `${formatBoardStyleLabel(boardStyle)} · ${formatDiscStyleLabel(
    discStyle
  )}`;

  const handleCopyCode = () => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(room.roomCode).catch(() => {});
    }
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1500);
  };

  const handleShareLink = () => {
    const joinUrl = `${window.location.origin}?room=${encodeURIComponent(room.roomCode)}`;
    const shareText = `Join my Carrom Strike match! Room Code: ${room.roomCode} — ${joinUrl}`;
    if (navigator.share) {
      navigator
        .share({
          title: 'Join my Carrom Strike match',
          text: `Room Code: ${room.roomCode}`,
          url: joinUrl,
        })
        .catch(() => {});
    } else if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(shareText).catch(() => {});
    }
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleNotifyFriend = async (friend: FriendEntry) => {
    if (!onInviteFriendToRoom) return;
    setInvitedFriendUids((prev) => ({ ...prev, [friend.uid]: true }));
    await onInviteFriendToRoom(friend).catch(() => {});
  };

  const handleStartMatch = async () => {
    if (starting) return;
    setStarting(true);
    try {
      if (isLocalMatch) {
        await onUpdateSetup({
          hostName: p1Name.trim() || 'Player 1',
          guestName: p2Name.trim() || 'Player 2',
          status: 'playing',
        });
      } else if (!hasSecondPlayer && isHost) {
        // If starting solo without a friend joined yet, switch seamlessly to Tara AI
        await onUpdateSetup({ opponentType: 'bot', status: 'playing' });
      } else {
        await onUpdateSetup({ status: 'playing' });
      }
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="min-h-screen stitch-shell bg-light-surface dark:bg-dark-surface px-page-margin py-gutter-lg flex flex-col justify-between gap-gutter-lg">
      {/* Contextual Task Header */}
      <header className="flex items-center justify-between gap-gutter-sm">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to lobby"
          className="inline-flex items-center justify-center stitch-icon-btn rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors duration-state-change ease-state-change"
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
        </button>

        <h1 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
          {isLocalMatch ? 'Pass & Play' : 'Private Room'}
        </h1>

        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-label-sm">
          <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
            {isLocalMatch ? 'phonelink_ring' : room.isPrivate ? 'lock' : 'public'}
          </span>
          <span>
            {isLocalMatch ? 'Offline · Same Phone' : room.isPrivate ? 'Private' : 'Open'}
          </span>
        </span>
      </header>

      <main className="flex-1 flex flex-col gap-gutter-lg">
        {isLocalMatch ? (
          /* Offline Same-Phone Player Names Card */
          <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between gap-gutter-sm">
              <div className="flex flex-col">
                <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                  Players on This Phone
                </h2>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  No internet needed — flip turns automatically or lock tabletop view
                </span>
              </div>
              <span className="material-symbols-outlined text-title-lg text-light-primary dark:text-dark-primary shrink-0" aria-hidden="true">
                wifi_off
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-primary dark:text-dark-primary">
                  Player 1 Name
                </span>
                <input
                  type="text"
                  maxLength={24}
                  value={p1Name}
                  onChange={(e) => setP1Name(e.target.value)}
                  onBlur={() =>
                    onUpdateSetup({ hostName: p1Name.trim() || 'Player 1' })
                  }
                  placeholder="Player 1"
                  className="w-full px-3 py-2 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-secondary dark:text-dark-secondary">
                  Player 2 Name
                </span>
                <input
                  type="text"
                  maxLength={24}
                  value={p2Name}
                  onChange={(e) => setP2Name(e.target.value)}
                  onBlur={() =>
                    onUpdateSetup({ guestName: p2Name.trim() || 'Player 2' })
                  }
                  placeholder="Player 2"
                  className="w-full px-3 py-2 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:ring-2 focus:ring-light-secondary"
                />
              </label>
            </div>
          </section>
        ) : (
        /* Room Code & Invite Card */
        <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Room Invite Code
              </span>
              <span className="font-mono text-mono-code text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {room.roomCode}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-gutter-xs px-3.5 py-2 rounded-md bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant transition-colors"
            >
              <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                content_copy
              </span>
              <span>{copiedCode ? 'Copied!' : 'Copy'}</span>
            </button>
          </div>

          {/* Privacy Toggle Row */}
          <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm">
              <span
                className="material-symbols-outlined text-light-primary dark:text-dark-primary"
                aria-hidden="true"
              >
                shield_lock
              </span>
              <div className="flex flex-col">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  Make Room Private
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Only friends with code can join
                </span>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={room.isPrivate}
              aria-label="Toggle private room"
              onClick={() => onUpdateSetup({ isPrivate: !room.isPrivate })}
              className={`w-12 h-7 rounded-full p-1 flex items-center transition-colors duration-state-change ease-state-change ${
                room.isPrivate
                  ? 'bg-light-primary justify-end'
                  : 'bg-light-outline justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-light-on-primary shadow-sm" />
            </button>
          </div>

          {joinedAlertName && (
            <div
              role="status"
              className="rounded-lg bg-light-primary/15 dark:bg-dark-primary/20 px-3 py-2 flex items-center gap-2 text-light-primary dark:text-dark-primary font-label text-label-md"
            >
              <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                notifications_active
              </span>
              <span>{joinedAlertName} joined your table!</span>
            </div>
          )}

          {isHost &&
            room.opponentType === 'pvp' &&
            !room.guestUid &&
            friends.length > 0 &&
            onInviteFriendToRoom && (
              <div className="flex flex-col gap-1.5 pt-1 border-t border-light-outline-variant/30 dark:border-dark-outline-variant/30">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Send Live Join Notification
                </span>
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                  {friends.slice(0, 6).map((f) => {
                    const sent = Boolean(invitedFriendUids[f.uid]);
                    return (
                      <button
                        key={f.uid}
                        type="button"
                        disabled={sent}
                        onClick={() => handleNotifyFriend(f)}
                        className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full font-label text-label-sm transition-colors ${
                          sent
                            ? 'bg-light-primary/15 text-light-primary dark:text-dark-primary'
                            : 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-variant'
                        }`}
                      >
                        <PlayerAvatar
                          src={f.photoURL}
                          name={f.displayName}
                          sizeClass="w-5 h-5"
                        />
                        <span className="max-w-[96px] truncate">{f.displayName}</span>
                        <span className="text-[11px] opacity-80">
                          {sent ? 'Sent' : 'Invite'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {/* 2-Player Matchup Slots */}
        <section className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              Players ({hasSecondPlayer ? '2/2' : '1/2'})
            </h2>
            {isHost && !isLocalMatch && (
              <button
                type="button"
                onClick={() =>
                  onUpdateSetup({
                    opponentType: room.opponentType === 'bot' ? 'pvp' : 'bot',
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low font-label text-label-sm text-light-primary dark:text-dark-primary hover:bg-light-surface-variant transition-colors"
              >
                <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                  {room.opponentType === 'bot' ? 'group' : 'smart_toy'}
                </span>
                <span>
                  {room.opponentType === 'bot' ? 'Switch to 2P Invite' : 'Play vs Tara AI'}
                </span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-gutter-sm">
            {/* Host / Player 1 */}
            <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex flex-col items-center text-center gap-gutter-sm min-w-0">
              <div className="relative">
                <PlayerAvatar
                  src={room.hostPhoto || STITCH_AVATAR_URL}
                  name={isLocalMatch ? p1Name : room.hostName}
                  sizeClass="stitch-avatar-lg"
                  fallbackToStitch
                  className="ring-2 ring-light-primary dark:ring-dark-primary"
                />
                {!isLocalMatch && (
                  <span className="absolute -bottom-1 -right-1 w-[clamp(1.35rem,1.2rem+0.5vw,1.7rem)] h-[clamp(1.35rem,1.2rem+0.5vw,1.7rem)] rounded-full bg-light-primary text-light-on-primary flex items-center justify-center">
                    <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                      {room.voiceLive ? 'mic' : 'mic_off'}
                    </span>
                  </span>
                )}
              </div>
              <div className="flex flex-col w-full min-w-0">
                <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                  {isLocalMatch ? p1Name || 'Player 1' : room.hostName}
                </span>
                <span className="font-label text-label-sm text-light-primary dark:text-dark-primary">
                  {isLocalMatch ? 'Player 1 · Ready' : 'Host · Ready'}
                </span>
              </div>
            </div>

            {/* Guest / Player 2 / Tara AI / Waiting Seat */}
            <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex flex-col items-center text-center gap-gutter-sm min-w-0">
              <div className="relative">
                {hasSecondPlayer ? (
                  <PlayerAvatar
                    src={
                      room.opponentType === 'bot'
                        ? STITCH_TARA_AVATAR_URL
                        : room.guestPhoto || (isLocalMatch ? STITCH_AVATAR_URL : STITCH_TARA_AVATAR_URL)
                    }
                    name={isLocalMatch ? p2Name : room.guestName}
                    sizeClass="stitch-avatar-lg"
                    fallbackToStitch
                    className="ring-2 ring-light-secondary dark:ring-dark-secondary"
                  />
                ) : (
                  <div className="stitch-avatar-lg rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border-2 border-dashed border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <span className="material-symbols-outlined text-headline-lg" aria-hidden="true">
                      person_add
                    </span>
                  </div>
                )}
                {!isLocalMatch && (
                  <span
                    className={`absolute -bottom-1 -right-1 w-[clamp(1.35rem,1.2rem+0.5vw,1.7rem)] h-[clamp(1.35rem,1.2rem+0.5vw,1.7rem)] rounded-full flex items-center justify-center ${
                      hasSecondPlayer
                        ? 'bg-light-secondary text-light-on-secondary'
                        : 'bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant'
                    }`}
                  >
                    <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                      {hasSecondPlayer ? 'mic' : 'hourglass_top'}
                    </span>
                  </span>
                )}
              </div>
              <div className="flex flex-col w-full min-w-0">
                <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                  {isLocalMatch
                    ? p2Name || 'Player 2'
                    : hasSecondPlayer
                    ? room.guestName
                    : 'Waiting'}
                </span>
                <span className="font-label text-label-sm text-light-secondary dark:text-dark-secondary">
                  {isLocalMatch
                    ? 'Player 2 · Ready'
                    : room.opponentType === 'bot'
                    ? 'Club AI · Ready'
                    : hasSecondPlayer
                    ? 'Joined · Ready'
                    : 'Share code'}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Pre-Game Board & Disc Style Customization (For Both Players) */}
        <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex flex-col">
              <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                Customize Board Style
              </h2>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {isLocalMatch
                  ? 'Pick your tabletop wood & disc finish'
                  : 'Both players preview & finalize before start'}
              </span>
            </div>
            {!isLocalMatch && (
              <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-label-sm">
                <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                  {room.styleFinalized ? 'check_circle' : 'pending'}
                </span>
                <span>{room.styleFinalized ? 'Both Agreed' : 'Customizing'}</span>
              </span>
            )}
          </div>

          {/* Live Shared Real Board + Discs Preview */}
          <div className="flex flex-col gap-gutter-sm rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low p-3">
            <div
              className="w-full max-w-[clamp(170px,46vw,260px)] aspect-square mx-auto rounded-lg p-2 shadow-sm flex items-center justify-center transition-colors duration-state-change ease-state-change"
              style={{ backgroundColor: boardCfg.frame }}
            >
              <svg
                viewBox="0 0 340 340"
                className="w-full h-full rounded-md bg-board-wood"
                role="img"
                aria-label="Real Carrom board style preview"
              >
                <defs>
                  <radialGradient id="pre-wood-classic" cx="50%" cy="50%" r="70%">
                    <stop offset="0%" stopColor="#F6E5C8" />
                    <stop offset="100%" stopColor="#DFBE92" />
                  </radialGradient>
                  <radialGradient id="pre-wood-emerald" cx="50%" cy="50%" r="70%">
                    <stop offset="0%" stopColor="#EFE0C2" />
                    <stop offset="100%" stopColor="#D2BC93" />
                  </radialGradient>
                  <radialGradient id="pre-wood-royal" cx="50%" cy="50%" r="70%">
                    <stop offset="0%" stopColor="#F1DDC2" />
                    <stop offset="100%" stopColor="#D4B596" />
                  </radialGradient>
                  <radialGradient id="pre-disc-white-wood" cx="35%" cy="35%" r="65%">
                    <stop offset="0%" stopColor="#FFFDF8" />
                    <stop offset="70%" stopColor="#F2E7D2" />
                    <stop offset="100%" stopColor="#CBB89D" />
                  </radialGradient>
                  <radialGradient id="pre-disc-black-wood" cx="35%" cy="35%" r="65%">
                    <stop offset="0%" stopColor="#4A4E4B" />
                    <stop offset="70%" stopColor="#222523" />
                    <stop offset="100%" stopColor="#0E100F" />
                  </radialGradient>
                  <radialGradient id="pre-disc-queen-wood" cx="35%" cy="35%" r="65%">
                    <stop offset="0%" stopColor="#E54354" />
                    <stop offset="70%" stopColor="#B82232" />
                    <stop offset="100%" stopColor="#78101B" />
                  </radialGradient>
                </defs>

                <rect x="0" y="0" width="340" height="340" fill={boardCfg.woodUrl} />
                <circle cx="20" cy="20" r="14" fill="#181D1A" />
                <circle cx="320" cy="20" r="14" fill="#181D1A" />
                <circle cx="20" cy="320" r="14" fill="#181D1A" />
                <circle cx="320" cy="320" r="14" fill="#181D1A" />

                <g stroke={boardCfg.stroke} color={boardCfg.stroke} fill="none">
                  {boardStyle === 'classic' && (
                    <g>
                      <line x1="42" y1="42" x2="96" y2="96" strokeWidth="1.4" opacity="0.6" />
                      <circle cx="98" cy="98" r="4" strokeWidth="1.2" opacity="0.6" />
                      <line x1="298" y1="42" x2="244" y2="96" strokeWidth="1.4" opacity="0.6" />
                      <circle cx="242" cy="98" r="4" strokeWidth="1.2" opacity="0.6" />
                      <line x1="42" y1="298" x2="96" y2="244" strokeWidth="1.4" opacity="0.6" />
                      <circle cx="98" cy="242" r="4" strokeWidth="1.2" opacity="0.6" />
                      <line x1="298" y1="298" x2="244" y2="244" strokeWidth="1.4" opacity="0.6" />
                      <circle cx="242" cy="242" r="4" strokeWidth="1.2" opacity="0.6" />
                      <circle cx="170" cy="170" r="52" strokeWidth="1.6" opacity="0.7" />
                      <circle cx="170" cy="170" r="46" fill="#E3C89E" fillOpacity="0.35" stroke="none" />
                      <polygon
                        points="170,124 180,158 214,170 180,182 170,216 160,182 126,170 160,158"
                        strokeWidth="1.2"
                        opacity="0.45"
                      />
                      <circle cx="170" cy="170" r="15" strokeWidth="1.5" opacity="0.65" />
                    </g>
                  )}

                  {boardStyle === 'emerald' && (
                    <g>
                      <line x1="42" y1="42" x2="98" y2="98" strokeWidth="1.4" opacity="0.65" />
                      <path d="M 90,90 Q 98,84 102,92 Q 94,96 90,90 Z" fill="currentColor" opacity="0.55" />
                      <line x1="298" y1="42" x2="242" y2="98" strokeWidth="1.4" opacity="0.65" />
                      <path d="M 250,90 Q 242,84 238,92 Q 246,96 250,90 Z" fill="currentColor" opacity="0.55" />
                      <line x1="42" y1="298" x2="98" y2="242" strokeWidth="1.4" opacity="0.65" />
                      <path d="M 90,250 Q 98,256 102,248 Q 94,244 90,250 Z" fill="currentColor" opacity="0.55" />
                      <line x1="298" y1="298" x2="242" y2="242" strokeWidth="1.4" opacity="0.65" />
                      <path d="M 250,250 Q 242,256 238,248 Q 246,244 250,250 Z" fill="currentColor" opacity="0.55" />
                      <circle cx="170" cy="170" r="52" strokeWidth="1.6" opacity="0.75" />
                      <circle cx="170" cy="170" r="44" strokeWidth="1.1" opacity="0.5" />
                      <rect x="138" y="138" width="64" height="64" strokeWidth="1.3" opacity="0.65" />
                      <rect
                        x="138"
                        y="138"
                        width="64"
                        height="64"
                        transform="rotate(45 170 170)"
                        strokeWidth="1.3"
                        opacity="0.65"
                      />
                      <circle cx="170" cy="170" r="24" strokeWidth="1.1" opacity="0.55" />
                      <circle cx="170" cy="170" r="14" strokeWidth="1.5" opacity="0.75" />
                    </g>
                  )}

                  {boardStyle === 'royal' && (
                    <g>
                      <line x1="42" y1="42" x2="98" y2="98" strokeWidth="1.4" opacity="0.65" />
                      <polygon points="101,101 91,98 98,91" fill="currentColor" opacity="0.7" />
                      <line x1="298" y1="42" x2="242" y2="98" strokeWidth="1.4" opacity="0.65" />
                      <polygon points="239,101 249,98 242,91" fill="currentColor" opacity="0.7" />
                      <line x1="42" y1="298" x2="98" y2="242" strokeWidth="1.4" opacity="0.65" />
                      <polygon points="101,239 91,242 98,249" fill="currentColor" opacity="0.7" />
                      <line x1="298" y1="298" x2="242" y2="242" strokeWidth="1.4" opacity="0.65" />
                      <polygon points="239,239 249,242 242,249" fill="currentColor" opacity="0.7" />
                      <circle cx="170" cy="170" r="52" strokeWidth="1.6" opacity="0.75" />
                      <g opacity="0.72" strokeWidth="1.3">
                        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                          <path
                            key={deg}
                            d="M170,120 Q183,145 170,170 Q157,145 170,120 Z"
                            transform={`rotate(${deg} 170 170)`}
                          />
                        ))}
                      </g>
                      <circle cx="170" cy="170" r="15" strokeWidth="1.6" opacity="0.8" />
                    </g>
                  )}

                  {/* Baselines */}
                  <rect x="64" y="42" width="212" height="16" rx="8" strokeWidth="1.5" opacity="0.75" />
                  <circle cx="64" cy="50" r="7.5" fill={boardCfg.dotFill} stroke={boardCfg.stroke} strokeWidth="1.2" />
                  <circle cx="276" cy="50" r="7.5" fill={boardCfg.dotFill} stroke={boardCfg.stroke} strokeWidth="1.2" />

                  <rect x="64" y="282" width="212" height="16" rx="8" strokeWidth="1.5" opacity="0.75" />
                  <circle cx="64" cy="290" r="7.5" fill={boardCfg.dotFill} stroke={boardCfg.stroke} strokeWidth="1.2" />
                  <circle cx="276" cy="290" r="7.5" fill={boardCfg.dotFill} stroke={boardCfg.stroke} strokeWidth="1.2" />

                  <rect x="42" y="64" width="16" height="212" rx="8" strokeWidth="1.5" opacity="0.55" />
                  <circle cx="50" cy="64" r="7.5" fill={boardCfg.dotFill} stroke={boardCfg.stroke} strokeWidth="1.2" />
                  <circle cx="50" cy="276" r="7.5" fill={boardCfg.dotFill} stroke={boardCfg.stroke} strokeWidth="1.2" />

                  <rect x="282" y="64" width="16" height="212" rx="8" strokeWidth="1.5" opacity="0.55" />
                  <circle cx="290" cy="64" r="7.5" fill={boardCfg.dotFill} stroke={boardCfg.stroke} strokeWidth="1.2" />
                  <circle cx="290" cy="276" r="7.5" fill={boardCfg.dotFill} stroke={boardCfg.stroke} strokeWidth="1.2" />
                </g>

                {/* Preview Discs */}
                <g>
                  {visiblePreviewDiscs.map((d, idx) => {
                    let fill = '';
                    let stroke = '';
                    let strokeWidth = 1.2;
                    let ringStroke = '';

                    if (discStyle === 'wood') {
                      fill =
                        d.type === 'queen'
                          ? 'url(#pre-disc-queen-wood)'
                          : d.type === 'white'
                          ? 'url(#pre-disc-white-wood)'
                          : 'url(#pre-disc-black-wood)';
                      stroke =
                        d.type === 'queen'
                          ? '#690D17'
                          : d.type === 'white'
                          ? '#B29B7E'
                          : '#080A09';
                      ringStroke =
                        d.type === 'queen'
                          ? '#FF9AA4'
                          : d.type === 'white'
                          ? '#D6C3A8'
                          : '#585D59';
                    } else if (discStyle === 'pearl') {
                      fill =
                        d.type === 'queen'
                          ? '#D92638'
                          : d.type === 'white'
                          ? '#FFFFFF'
                          : '#1E2421';
                      stroke =
                        d.type === 'queen'
                          ? '#8A111E'
                          : d.type === 'white'
                          ? '#CBD5CE'
                          : '#0B0E0C';
                      strokeWidth = 1.4;
                      ringStroke =
                        d.type === 'queen'
                          ? '#FFD6DA'
                          : d.type === 'white'
                          ? '#E2EAE4'
                          : '#4B5550';
                    } else {
                      fill =
                        d.type === 'queen'
                          ? '#C42B3B'
                          : d.type === 'white'
                          ? '#FAFDF8'
                          : '#181D1A';
                      stroke =
                        d.type === 'queen'
                          ? '#FFC72C'
                          : d.type === 'white'
                          ? '#005235'
                          : '#A23E18';
                      strokeWidth = 1.6;
                      ringStroke =
                        d.type === 'queen'
                          ? '#FFE082'
                          : d.type === 'white'
                          ? '#1A6B4A'
                          : '#E46F45';
                    }

                    return (
                      <g key={idx} transform={`translate(${d.x}, ${d.y})`}>
                        <circle r="9.8" fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
                        <circle r="6.6" fill="none" stroke={ringStroke} strokeWidth="1" />
                      </g>
                    );
                  })}
                </g>

                {/* Preview Striker */}
                <g transform="translate(170, 290)">
                  <circle cx="0" cy="0" r="12.5" fill="#FAFDF8" stroke="#005235" strokeWidth="2.4" />
                  <circle cx="0" cy="0" r="8.5" fill="none" stroke="#C85A32" strokeWidth="1.4" />
                  <circle cx="0" cy="0" r="4" fill="#1A6B4A" />
                </g>
              </svg>
            </div>

            {!isLocalMatch && (
              <div className="flex items-center justify-between gap-gutter-sm pt-1">
                <div className="flex flex-col">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {room.hostName}:{' '}
                    <strong className="text-light-primary dark:text-dark-primary">
                      {styleLabel}
                    </strong>
                  </span>
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {hasSecondPlayer ? room.guestName : 'Friend'}:{' '}
                    <strong className="text-light-secondary dark:text-dark-secondary">
                      {styleLabel}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateSetup({ styleFinalized: !room.styleFinalized })}
                  className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full font-label text-label-sm transition-colors duration-state-change ease-state-change ${
                    room.styleFinalized
                      ? 'bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface dark:text-dark-on-surface'
                      : 'bg-light-primary text-light-on-primary'
                  }`}
                >
                  <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                    verified
                  </span>
                  <span>{room.styleFinalized ? 'Style Finalized' : 'Confirm Style'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Board & Disc Style Pickers */}
          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-gutter-sm">
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Board
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low">
                {(['classic', 'emerald', 'royal'] as BoardStyle[]).map((style) => {
                  const active = boardStyle === style;
                  return (
                    <button
                      key={style}
                      type="button"
                      onClick={() => onUpdateSetup({ boardStyle: style })}
                      className={`py-1 px-1 rounded-full font-label text-label-sm text-center truncate transition-colors ${
                        active
                          ? 'bg-light-primary text-light-on-primary'
                          : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                      }`}
                    >
                      {formatBoardStyleLabel(style)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {room.mode === 'disc-pool' ? '18 Discs' : '19 Discs'}
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low">
                {(['wood', 'pearl', 'tourney'] as DiscStyle[]).map((disc) => {
                  const active = discStyle === disc;
                  return (
                    <button
                      key={disc}
                      type="button"
                      onClick={() => onUpdateSetup({ discStyle: disc })}
                      className={`py-1 px-1 rounded-full font-label text-label-sm text-center truncate transition-colors ${
                        active
                          ? 'bg-light-secondary text-light-on-secondary'
                          : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                      }`}
                    >
                      {formatDiscStyleLabel(disc)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Rules & Voice Pre-Check */}
        <section className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-gutter-md flex flex-col gap-gutter-md">
          <div className="flex flex-col gap-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Game Mode
            </span>
            <div className="grid grid-cols-3 gap-gutter-xs">
              {(['classic', 'disc-pool', 'freestyle'] as GameMode[]).map((m) => {
                const active = room.mode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateSetup({ mode: m })}
                    className={`py-2 px-2 rounded-full font-label text-label-md text-center transition-colors ${
                      active
                        ? 'bg-light-primary text-light-on-primary'
                        : 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface'
                    }`}
                  >
                    {formatModeLabel(m)}
                  </button>
                );
              })}
            </div>
          </div>

          {!isLocalMatch && (
            <div className="flex items-center justify-between pt-gutter-xs border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40">
              <div className="flex items-center gap-gutter-sm">
                <span
                  className="material-symbols-outlined text-light-primary dark:text-dark-primary"
                  aria-hidden="true"
                >
                  record_voice_over
                </span>
                <div className="flex flex-col">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    Live Voice Chat
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {voiceState?.status === 'connected'
                      ? 'WebRTC audio connected'
                      : voiceState?.status === 'connecting'
                      ? 'Connecting live audio...'
                      : voiceState?.status === 'mic-denied'
                      ? 'Mic blocked — listening only'
                      : 'Mic active on match start'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {voiceState?.status === 'mic-denied' && (
                  <button
                    type="button"
                    onClick={voiceState.retryMic}
                    className="px-2.5 py-1 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-sm"
                  >
                    Retry Mic
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleVoice}
                  className={`px-2.5 py-1 rounded-full font-label text-label-sm ${
                    effectiveMicOn
                      ? 'bg-light-surface-variant dark:bg-dark-surface-variant text-light-primary dark:text-dark-primary'
                      : 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface-variant'
                  }`}
                >
                  {effectiveMicOn ? 'On' : 'Muted'}
                </button>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Start Match Footer */}
      <footer className="flex flex-col gap-gutter-sm pb-gutter-sm">
        {isHost ? (
          <button
            type="button"
            disabled={starting}
            onClick={handleStartMatch}
            className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-lg shadow-sm hover:bg-light-primary-container active:scale-95 disabled:opacity-60 transition-transform duration-state-change ease-state-change"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              play_arrow
            </span>
            <span>
              {starting
                ? 'Starting Match...'
                : isLocalMatch
                ? 'Start Offline 2P Match'
                : room.opponentType === 'bot'
                ? 'Start Match vs Tara'
                : hasSecondPlayer
                ? 'Start 2P Match'
                : 'Start Solo vs Tara AI'}
            </span>
          </button>
        ) : (
          <div className="w-full py-3.5 px-4 rounded-md bg-light-surface-variant dark:bg-dark-surface-variant text-light-primary dark:text-dark-primary font-label text-label-lg text-center">
            Waiting for {room.hostName} to start the match...
          </div>
        )}

        {!isLocalMatch && (
          <button
            type="button"
            onClick={handleShareLink}
            className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 rounded-md bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface font-label text-label-lg hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant active:scale-95 transition-transform duration-state-change ease-state-change"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              share
            </span>
            <span>{copiedLink ? 'Invite Link Copied!' : 'Share Private Link'}</span>
          </button>
        )}
      </footer>
    </div>
  );
}
