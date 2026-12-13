import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BASELINE_GUEST_Y,
  BASELINE_HOST_Y,
  BASELINE_X_MAX,
  BASELINE_X_MIN,
  BOARD_SIZE,
  CENTER_X,
  CENTER_Y,
  computeAiShot,
  createSimBodies,
  evaluateTurnOutcome,
  findNearestValidStrikerX,
  FRAME_WIDTH,
  INNER_MAX,
  INNER_MIN,
  isStrikerPositionValid,
  PIECE_RADIUS,
  POCKETS,
  POCKET_RADIUS,
  stepPhysicsFrame,
  STRIKER_RADIUS,
  type SimBody,
  type TurnResolution,
} from '../engine/carromPhysics';
import { soundFX } from '../lib/sound';
import {
  formatModeLabel,
  STITCH_AVATAR_URL,
  STITCH_TARA_AVATAR_URL,
  type BoardPiece,
  type BoardStyle,
  type CheerType,
  type DiscStyle,
  type PlayerRole,
  type RoomCheer,
  type RoomDocument,
} from '../types/carrom';
import { PlayerAvatar } from './PlayerAvatar';

interface CarromBoardCanvasProps {
  room: RoomDocument;
  myRole: PlayerRole;
  cheers: RoomCheer[];
  onCommitShot: (resolution: TurnResolution) => Promise<void>;
  onToggleVoice: () => Promise<void>;
  onSendCheer: (cheerType: CheerType, message: string) => Promise<void>;
  onOpenRules: () => void;
  onForfeitMatch: () => Promise<void>;
}

const BOARD_THEMES: Record<
  BoardStyle,
  {
    woodUrl: string;
    frame: string;
    stroke: string;
    dotFill: string;
    ringFill: string;
  }
> = {
  classic: {
    woodUrl: 'url(#wood-classic)',
    frame: '#4A2C1D',
    stroke: '#7A4426',
    dotFill: '#C42B3B',
    ringFill: '#005235',
  },
  emerald: {
    woodUrl: 'url(#wood-emerald)',
    frame: '#005235',
    stroke: '#1A6B4A',
    dotFill: '#1A6B4A',
    ringFill: '#1A6B4A',
  },
  royal: {
    woodUrl: 'url(#wood-royal)',
    frame: '#432859',
    stroke: '#5E3A78',
    dotFill: '#D4892A',
    ringFill: '#5E3A78',
  },
};

const QUICK_EMOJIS = [
  { emoji: '👏', label: 'Well played!' },
  { emoji: '🔥', label: 'Nice shot!' },
  { emoji: '😂', label: 'Haha!' },
  { emoji: '😮', label: 'Whoa!' },
  { emoji: '👑', label: 'Queen!' },
] as const;

export function CarromBoardCanvas({
  room,
  myRole,
  cheers,
  onCommitShot,
  onToggleVoice,
  onSendCheer,
  onOpenRules,
  onForfeitMatch,
}: CarromBoardCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const simBodiesRef = useRef<SimBody[] | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const aiTimeoutRef = useRef<number | null>(null);
  const lastSoundTimeRef = useRef(0);
  const committingRef = useRef(false);

const CANCEL_PULL_DIST = 20;
const MAX_PULL_DIST = 140;

  const [renderPieces, setRenderPieces] = useState<BoardPiece[]>(room.boardState);
  const [strikerPos, setStrikerPos] = useState<{ x: number; y: number }>(() => ({
    x: CENTER_X,
    y: myRole === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y,
  }));
  const [sliderX, setSliderX] = useState(CENTER_X);
  const [aimState, setAimState] = useState<{
    angleRad: number; // angle from striker in view coords (0 = straight up)
    powerPct: number;
    dragging: boolean;
  }>({
    angleRad: 0,
    powerPct: 0,
    dragging: false,
  });
  const [isAnimating, setIsAnimating] = useState(false);
  const [shotSeconds, setShotSeconds] = useState(15);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [forfeiting, setForfeiting] = useState(false);
  const [reactionToast, setReactionToast] = useState<{
    emoji: string;
    text: string;
  }>({
    emoji: '🔥',
    text: room.lastShotSummary || 'Nice shot!',
  });

  const isMyTurn = room.status === 'playing' && room.currentTurn === myRole;
  const activeShooter = room.currentTurn;
  const boardStyle: BoardStyle = room.boardStyle || 'classic';
  const discStyle: DiscStyle = room.discStyle || 'wood';
  const theme = BOARD_THEMES[boardStyle] || BOARD_THEMES.classic;
  const flipForGuest = myRole === 'guest';

  // Sync board pieces and reset striker when room turn/state updates
  useEffect(() => {
    if (!isAnimating) {
      setRenderPieces(room.boardState);
      const activeBaselineY =
        room.currentTurn === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y;
      const validX = findNearestValidStrikerX(
        CENTER_X,
        activeBaselineY,
        room.boardState
      );
      setStrikerPos({ x: validX, y: activeBaselineY });
      setSliderX(validX);
      setShotSeconds(15);
    }
  }, [room.boardState, room.currentTurn, room.turnCount, isAnimating]);

  // Update toast when shot summary changes
  useEffect(() => {
    if (room.lastShotSummary) {
      setReactionToast({
        emoji: room.queenStatus.startsWith('pending') ? '👑' : '🎯',
        text: room.lastShotSummary,
      });
    }
  }, [room.lastShotSummary, room.queenStatus]);

  // Update toast when live emoji/cheer arrives
  useEffect(() => {
    if (cheers.length === 0) return;
    const latest = cheers[0];
    const parts = latest.message.split(' ');
    const maybeEmoji = parts[0] && /\p{Emoji}/u.test(parts[0]) ? parts[0] : '🔥';
    const text =
      maybeEmoji === parts[0]
        ? `${latest.senderName}: ${parts.slice(1).join(' ')}`
        : `${latest.senderName}: ${latest.message}`;
    setReactionToast({ emoji: maybeEmoji, text });
    soundFX.playCheer();
  }, [cheers[0]?.id, cheers[0]?.message]);

  // Coordinate helpers between physics space (600x600) and viewer space (flipped 180° for Guest)
  const toView = useCallback(
    (x: number, y: number) =>
      flipForGuest ? { x: BOARD_SIZE - x, y: BOARD_SIZE - y } : { x, y },
    [flipForGuest]
  );

  const toPhysics = useCallback(
    (vx: number, vy: number) =>
      flipForGuest ? { x: BOARD_SIZE - vx, y: BOARD_SIZE - vy } : { x: vx, y: vy },
    [flipForGuest]
  );

  // Run 60fps physics loop for a shot
  const launchPhysicsShot = useCallback(
    (
      shooterRole: PlayerRole,
      sx: number,
      sy: number,
      vx: number,
      vy: number
    ) => {
      if (isAnimating || committingRef.current) return;
      const speed = Math.hypot(vx, vy);
      if (speed < 0.8) return;

      const bodies = createSimBodies(room.boardState, sx, sy, vx, vy);
      simBodiesRef.current = bodies;
      setIsAnimating(true);
      soundFX.playStrike(Math.min(1, speed / 24));

      const step = () => {
        const currentBodies = simBodiesRef.current;
        if (!currentBodies) return;

        const events = stepPhysicsFrame(currentBodies);
        const now = performance.now();
        if (events.maxCollisionImpulse > 0.16 && now - lastSoundTimeRef.current > 36) {
          soundFX.playClack(Math.min(1, events.maxCollisionImpulse));
          lastSoundTimeRef.current = now;
        }
        for (const pType of events.newlyPocketed) {
          if (pType === 'striker') soundFX.playFoul();
          else soundFX.playPocket(pType === 'queen');
        }

        const strikerBody = currentBodies.find((b) => b.id === 'striker');
        if (strikerBody) {
          setStrikerPos({ x: strikerBody.x, y: strikerBody.y });
        }
        setRenderPieces(
          currentBodies
            .filter((b) => b.type !== 'striker')
            .map((b) => ({
              id: b.id,
              type: b.type as BoardPiece['type'],
              x: b.x,
              y: b.y,
              pocketed: b.pocketed,
            }))
        );

        if (events.anyMoving) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
          const resolution = evaluateTurnOutcome({
            shooter: shooterRole,
            hostName: room.hostName,
            guestName: room.guestName,
            prevPieces: room.boardState,
            afterBodies: currentBodies,
            prevQueenStatus: room.queenStatus,
            mode: room.mode,
            prevHostScore: room.hostScore,
            prevGuestScore: room.guestScore,
          });

          if (resolution.status === 'finished') {
            soundFX.playVictory();
          }

          simBodiesRef.current = null;
          setIsAnimating(false);
          committingRef.current = true;
          onCommitShot(resolution).finally(() => {
            committingRef.current = false;
          });
        }
      };

      animFrameRef.current = requestAnimationFrame(step);
    },
    [isAnimating, onCommitShot, room]
  );

  // Lock viewport scroll while playing screen is mounted
  useEffect(() => {
    document.documentElement.classList.add('playing-locked');
    document.body.classList.add('playing-locked');
    return () => {
      document.documentElement.classList.remove('playing-locked');
      document.body.classList.remove('playing-locked');
    };
  }, []);

  // Clean up animation frame on unmount
  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
      if (aiTimeoutRef.current !== null) clearTimeout(aiTimeoutRef.current);
    };
  }, []);

  // Trigger Tara AI shot when it's guest's turn in bot mode
  useEffect(() => {
    if (
      room.status === 'playing' &&
      room.opponentType === 'bot' &&
      room.currentTurn === 'guest' &&
      !isAnimating &&
      !committingRef.current
    ) {
      aiTimeoutRef.current = window.setTimeout(() => {
        const shot = computeAiShot(room.boardState, room.queenStatus, room.mode);
        setStrikerPos({ x: shot.strikerX, y: shot.strikerY });
        launchPhysicsShot('guest', shot.strikerX, shot.strikerY, shot.vx, shot.vy);
      }, 1150);

      return () => {
        if (aiTimeoutRef.current !== null) clearTimeout(aiTimeoutRef.current);
      };
    }
  }, [
    room.status,
    room.opponentType,
    room.currentTurn,
    room.turnCount,
    room.boardState,
    room.queenStatus,
    room.mode,
    isAnimating,
    launchPhysicsShot,
  ]);

  // 15-second shot countdown timer
  useEffect(() => {
    if (room.status !== 'playing' || isAnimating) return;
    const id = window.setInterval(() => {
      setShotSeconds((prev) => {
        if (prev <= 1) {
          // On local player's timeout, pass turn safely
          if (isMyTurn && !committingRef.current) {
            const simBodies = createSimBodies(
              room.boardState,
              strikerPos.x,
              strikerPos.y,
              0,
              0
            );
            const resolution = evaluateTurnOutcome({
              shooter: myRole,
              hostName: room.hostName,
              guestName: room.guestName,
              prevPieces: room.boardState,
              afterBodies: simBodies,
              prevQueenStatus: room.queenStatus,
              mode: room.mode,
              prevHostScore: room.hostScore,
              prevGuestScore: room.guestScore,
            });
            resolution.summary = `${
              myRole === 'host' ? room.hostName : room.guestName
            } timed out — turn passes`;
            committingRef.current = true;
            onCommitShot(resolution).finally(() => {
              committingRef.current = false;
            });
          }
          return 15;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [
    room.status,
    room.boardState,
    room.queenStatus,
    room.mode,
    room.hostName,
    room.guestName,
    room.hostScore,
    room.guestScore,
    isAnimating,
    isMyTurn,
    myRole,
    strikerPos.x,
    strikerPos.y,
    onCommitShot,
  ]);

  const getSvgViewPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: CENTER_X, y: CENTER_Y };
    const rect = svg.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * BOARD_SIZE,
      y: ((clientY - rect.top) / rect.height) * BOARD_SIZE,
    };
  };

  const handleSliderChange = (nextViewX: number) => {
    if (!isMyTurn || isAnimating) return;
    const baselineY = myRole === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y;
    const physX = flipForGuest ? BOARD_SIZE - nextViewX : nextViewX;
    const validPhysX = findNearestValidStrikerX(physX, baselineY, room.boardState);
    setStrikerPos({ x: validPhysX, y: baselineY });
    setSliderX(flipForGuest ? BOARD_SIZE - validPhysX : validPhysX);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isMyTurn || isAnimating) return;
    const viewPt = getSvgViewPoint(e.clientX, e.clientY);
    const strikerView = toView(strikerPos.x, strikerPos.y);
    const dist = Math.hypot(viewPt.x - strikerView.x, viewPt.y - strikerView.y);

    if (dist <= 75) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setAimState({ angleRad: 0, powerPct: 0, dragging: true });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!aimState.dragging || !isMyTurn || isAnimating) return;
    const viewPt = getSvgViewPoint(e.clientX, e.clientY);
    const strikerView = toView(strikerPos.x, strikerPos.y);

    const dx = strikerView.x - viewPt.x;
    const dy = strikerView.y - viewPt.y;
    const pullDist = Math.hypot(dx, dy);

    if (pullDist < CANCEL_PULL_DIST) {
      // Pressure released back onto the striker -> cancel aim without moving/shooting
      setAimState((prev) => ({ ...prev, powerPct: 0, dragging: true }));
    } else {
      const angleRad = Math.atan2(dx, -dy);
      const pullFrac = Math.min(
        1,
        (pullDist - CANCEL_PULL_DIST) / (MAX_PULL_DIST - CANCEL_PULL_DIST)
      );
      const powerPct = Math.max(8, Math.round(pullFrac * 100));
      setAimState({ angleRad, powerPct, dragging: true });
    }
  };

  const handlePointerUp = () => {
    if (!aimState.dragging) return;
    const armedPower = aimState.powerPct;
    const shotAngle = aimState.angleRad;
    setAimState({ angleRad: 0, powerPct: 0, dragging: false });

    // If pull pressure was released back into the cancel ring, do not move or shoot;
    // the player can pull back again and release to shoot.
    if (armedPower < 8 || !isMyTurn || isAnimating) return;

    const powerFrac = Math.min(1, Math.max(0.08, armedPower / 100));
    const baselineY = myRole === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y;
    if (!isStrikerPositionValid(strikerPos.x, baselineY, room.boardState)) {
      const safeX = findNearestValidStrikerX(strikerPos.x, baselineY, room.boardState);
      setStrikerPos({ x: safeX, y: baselineY });
    }

    const speed = 3.2 + Math.pow(powerFrac, 1.25) * 23.5;
    const viewVx = Math.sin(shotAngle) * speed;
    const viewVy = -Math.cos(shotAngle) * speed;

    const physVx = flipForGuest ? -viewVx : viewVx;
    const physVy = flipForGuest ? -viewVy : viewVy;
    launchPhysicsShot(myRole, strikerPos.x, strikerPos.y, physVx, physVy);
  };

  const handlePointerCancel = () => {
    setAimState({ angleRad: 0, powerPct: 0, dragging: false });
  };

  const handleEmojiClick = async (emoji: string, label: string) => {
    setReactionToast({ emoji, text: label });
    soundFX.playCheer();
    await onSendCheer('emoji', `${emoji} ${label}`);
  };

  // Player & Opponent HUD metadata
  const oppRole: PlayerRole = myRole === 'host' ? 'guest' : 'host';
  const oppName = myRole === 'host' ? room.guestName : room.hostName;
  const oppPhoto =
    myRole === 'host'
      ? room.guestPhoto || STITCH_TARA_AVATAR_URL
      : room.hostPhoto || STITCH_AVATAR_URL;
  const oppScore = myRole === 'host' ? room.guestScore : room.hostScore;
  const myName = myRole === 'host' ? room.hostName : room.guestName;
  const myPhoto =
    myRole === 'host'
      ? room.hostPhoto || STITCH_AVATAR_URL
      : room.guestPhoto || STITCH_TARA_AVATAR_URL;
  const myScore = myRole === 'host' ? room.hostScore : room.guestScore;

  const whiteLeft = renderPieces.filter((p) => p.type === 'white' && !p.pocketed).length;
  const blackLeft = renderPieces.filter((p) => p.type === 'black' && !p.pocketed).length;
  const myLeft = myRole === 'host' ? whiteLeft : blackLeft;
  const oppLeft = oppRole === 'host' ? whiteLeft : blackLeft;
  const mySideLabel =
    room.mode === 'freestyle'
      ? 'Freestyle · Target 120'
      : `${myRole === 'host' ? 'White' : 'Black'} pieces · ${myLeft} left`;
  const oppSideLabel =
    room.mode === 'freestyle'
      ? `Freestyle · ${whiteLeft + blackLeft} discs left`
      : `${oppRole === 'host' ? 'White' : 'Black'} pieces · ${oppLeft} left`;

  const strikerView = toView(strikerPos.x, strikerPos.y);
  const powerRingRadius = 44 + (aimState.powerPct / 100) * 70;
  const tailLen = 24 + (aimState.powerPct / 100) * 58;
  const trajLen = 130 + (aimState.powerPct / 100) * 190;
  const arrowDeg = (aimState.angleRad * 180) / Math.PI;
  const arrowScale = 0.72 + (aimState.powerPct / 100) * 0.55;
  const secText = `0:${String(shotSeconds).padStart(2, '0')}`;

  return (
    <div className="h-[100dvh] max-h-[100dvh] overflow-hidden overscroll-none touch-none stitch-shell bg-light-surface dark:bg-dark-surface px-[clamp(0.45rem,1.8vw,0.85rem)] py-[clamp(0.35rem,1svh,0.75rem)] flex flex-col justify-between gap-[clamp(0.25rem,0.75svh,0.5rem)]">
      {/* Top Room Bar & Opponent HUD */}
      <header className="flex flex-col gap-[clamp(0.25rem,0.7svh,0.45rem)] shrink-0">
        <div className="flex items-center justify-between px-0.5 gap-gutter-xs">
          <button
            type="button"
            onClick={() => setShowExitConfirm(true)}
            aria-label="Exit match"
            className="inline-flex items-center justify-center w-[clamp(1.85rem,1.65rem+0.6vw,2.35rem)] h-[clamp(1.85rem,1.65rem+0.6vw,2.35rem)] rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high shrink-0"
          >
            <span className="material-symbols-outlined text-[clamp(0.95rem,0.85rem+0.35vw,1.15rem)]" aria-hidden="true">
              close
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenRules}
            title="View Carrom rules"
            className="inline-flex items-center gap-gutter-xs px-2.5 py-0.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low hover:bg-light-surface-container-high transition-colors min-w-0"
          >
            <span
              className="material-symbols-outlined text-body-sm text-light-primary dark:text-dark-primary shrink-0"
              aria-hidden="true"
            >
              {room.isPrivate ? 'lock' : 'public'}
            </span>
            <span className="font-mono text-label-md text-light-on-surface dark:text-dark-on-surface tabular-nums truncate">
              {room.roomCode}
            </span>
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
              · {formatModeLabel(room.mode)}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleVoice}
            aria-label="Toggle opponent audio"
            className="inline-flex items-center justify-center w-[clamp(1.85rem,1.65rem+0.6vw,2.35rem)] h-[clamp(1.85rem,1.65rem+0.6vw,2.35rem)] rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high shrink-0"
          >
            <span className="material-symbols-outlined text-[clamp(0.95rem,0.85rem+0.35vw,1.15rem)]" aria-hidden="true">
              {room.voiceLive ? 'volume_up' : 'volume_off'}
            </span>
          </button>
        </div>

        {/* Opponent Card with Floating Corner Voice Pill */}
        <div
          className={`rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container px-[clamp(0.6rem,2vw,0.9rem)] py-[clamp(0.38rem,0.9svh,0.58rem)] shadow-sm flex items-center justify-between gap-[clamp(0.4rem,1.4vw,0.65rem)] transition-all duration-state-change ease-state-change ${
            activeShooter === oppRole ? 'ring-2 ring-light-secondary dark:ring-dark-secondary' : ''
          }`}
        >
          <div className="flex items-center gap-[clamp(0.45rem,1.5vw,0.65rem)] min-w-0">
            <div className="relative shrink-0">
              <PlayerAvatar
                src={oppPhoto}
                name={oppName}
                sizeClass="w-[clamp(2rem,1.8rem+0.8vw,2.45rem)] h-[clamp(2rem,1.8rem+0.8vw,2.45rem)]"
                fallbackToStitch
                className="ring-2 ring-light-secondary dark:ring-dark-secondary"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-[clamp(0.85rem,0.78rem+0.25vw,1.05rem)] h-[clamp(0.85rem,0.78rem+0.25vw,1.05rem)] rounded-full bg-light-primary text-light-on-primary flex items-center justify-center">
                <span
                  className="material-symbols-outlined !text-[clamp(0.58rem,0.52rem+0.2vw,0.72rem)] leading-none"
                  aria-hidden="true"
                >
                  {room.voiceLive ? 'mic' : 'mic_off'}
                </span>
              </span>
            </div>
            <div className="flex flex-col min-w-0 leading-snug gap-[1px]">
              <div className="flex items-center gap-[clamp(0.25rem,0.9vw,0.4rem)]">
                <span className="font-title text-[clamp(0.84rem,0.78rem+0.25vw,0.98rem)] text-light-on-surface dark:text-dark-on-surface truncate">
                  {oppName}
                </span>
                {room.voiceLive && (
                  <span className="shrink-0 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-light-surface-variant dark:bg-dark-surface-variant text-light-primary dark:text-dark-primary font-label text-[clamp(0.64rem,0.6rem+0.16vw,0.75rem)] leading-none">
                    <span
                      className="material-symbols-outlined !text-[clamp(0.72rem,0.68rem+0.16vw,0.85rem)] leading-none"
                      aria-hidden="true"
                    >
                      graphic_eq
                    </span>
                    <span>Speaking</span>
                  </span>
                )}
                {activeShooter === oppRole && (
                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-light-secondary/15 text-light-secondary dark:text-dark-secondary font-mono text-[clamp(0.64rem,0.6rem+0.16vw,0.75rem)] leading-none tabular-nums">
                    {secText}
                  </span>
                )}
              </div>
              <span className="font-body text-[clamp(0.7rem,0.66rem+0.18vw,0.82rem)] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {oppSideLabel}
              </span>
            </div>
          </div>

          <div className="flex flex-col items-end shrink-0 leading-none">
            <span className="font-headline text-[clamp(1rem,0.92rem+0.35vw,1.25rem)] text-light-on-surface dark:text-dark-on-surface tabular-nums">
              {oppScore}
            </span>
            <span className="font-label text-[clamp(0.64rem,0.6rem+0.15vw,0.75rem)] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              pts
            </span>
          </div>
        </div>
      </header>

      {/* Full-Bleed 1:1 Carrom Board */}
      <main className="relative flex-1 min-h-0 flex flex-col items-center justify-center gap-[clamp(0.25rem,0.75svh,0.45rem)]">
        <div
          className="w-[min(100%,46dvh,calc(100dvh-17rem))] sm:w-[min(100%,49dvh,calc(100dvh-17.25rem))] min-w-[196px] aspect-square rounded-xl p-[clamp(0.32rem,0.85vw,0.55rem)] shadow-md flex items-center justify-center transition-colors duration-state-change ease-state-change"
          style={{ backgroundColor: theme.frame }}
        >
          <div className="relative w-full h-full rounded-lg bg-board-wood shadow-inner overflow-hidden flex items-center justify-center">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${BOARD_SIZE} ${BOARD_SIZE}`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              className="w-full h-full touch-none select-none"
              role="img"
              aria-label="Interactive 2-player Carrom board with discs and draggable striker"
            >
              <defs>
                <radialGradient id="wood-classic" cx="50%" cy="50%" r="70%">
                  <stop offset="0%" stopColor="#F6E5C8" />
                  <stop offset="100%" stopColor="#DFBE92" />
                </radialGradient>
                <radialGradient id="wood-emerald" cx="50%" cy="50%" r="70%">
                  <stop offset="0%" stopColor="#EFE0C2" />
                  <stop offset="100%" stopColor="#D2BC93" />
                </radialGradient>
                <radialGradient id="wood-royal" cx="50%" cy="50%" r="70%">
                  <stop offset="0%" stopColor="#F1DDC2" />
                  <stop offset="100%" stopColor="#D4B596" />
                </radialGradient>

                <radialGradient id="disc-white-wood" cx="35%" cy="35%" r="65%">
                  <stop offset="0%" stopColor="#FFFDF8" />
                  <stop offset="70%" stopColor="#F2E7D2" />
                  <stop offset="100%" stopColor="#CBB89D" />
                </radialGradient>
                <radialGradient id="disc-black-wood" cx="35%" cy="35%" r="65%">
                  <stop offset="0%" stopColor="#4A4E4B" />
                  <stop offset="70%" stopColor="#222523" />
                  <stop offset="100%" stopColor="#0E100F" />
                </radialGradient>
                <radialGradient id="disc-queen-wood" cx="35%" cy="35%" r="65%">
                  <stop offset="0%" stopColor="#E54354" />
                  <stop offset="70%" stopColor="#B82232" />
                  <stop offset="100%" stopColor="#78101B" />
                </radialGradient>

                <linearGradient id="force-arrow-grad" x1="0%" y1="100%" x2="0%" y2="0%">
                  <stop offset="0%" stopColor="#FF5E1A" />
                  <stop offset="100%" stopColor="#FFC72C" />
                </linearGradient>
              </defs>

              {/* Playing Surface Background */}
              <rect x="0" y="0" width={BOARD_SIZE} height={BOARD_SIZE} fill={theme.woodUrl} />

              {/* Subtle Inner Cushion Border */}
              <rect
                x={INNER_MIN}
                y={INNER_MIN}
                width={INNER_MAX - INNER_MIN}
                height={INNER_MAX - INNER_MIN}
                rx="16"
                fill="none"
                stroke={theme.stroke}
                strokeWidth="2"
                opacity="0.35"
              />

              {/* 4 Corner Pockets */}
              {POCKETS.map((p, idx) => (
                <g key={idx}>
                  <circle cx={p.x} cy={p.y} r={POCKET_RADIUS + 2} fill="#2A1D16" opacity="0.45" />
                  <circle cx={p.x} cy={p.y} r={POCKET_RADIUS} fill="#181D1A" />
                </g>
              ))}

              {/* Authentic Board Markings per Theme */}
              <g stroke={theme.stroke} color={theme.stroke} fill="none">
                {boardStyle === 'classic' && (
                  <g>
                    <line x1="74" y1="74" x2="169" y2="169" strokeWidth="2.2" opacity="0.58" />
                    <circle cx="173" cy="173" r="7" strokeWidth="1.8" opacity="0.58" />
                    <line x1="526" y1="74" x2="431" y2="169" strokeWidth="2.2" opacity="0.58" />
                    <circle cx="427" cy="173" r="7" strokeWidth="1.8" opacity="0.58" />
                    <line x1="74" y1="526" x2="169" y2="431" strokeWidth="2.2" opacity="0.58" />
                    <circle cx="173" cy="427" r="7" strokeWidth="1.8" opacity="0.58" />
                    <line x1="526" y1="526" x2="431" y2="431" strokeWidth="2.2" opacity="0.58" />
                    <circle cx="427" cy="427" r="7" strokeWidth="1.8" opacity="0.58" />

                    <circle cx={CENTER_X} cy={CENTER_Y} r="90" strokeWidth="2.4" opacity="0.7" />
                    <circle cx={CENTER_X} cy={CENTER_Y} r="80" fill="#E3C89E" fillOpacity="0.35" stroke="none" />
                    <polygon
                      points="300,218 318,278 378,300 318,322 300,382 282,322 222,300 282,278"
                      strokeWidth="1.9"
                      opacity="0.45"
                    />
                    <circle cx={CENTER_X} cy={CENTER_Y} r="25" strokeWidth="2.2" opacity="0.65" />
                  </g>
                )}

                {boardStyle === 'emerald' && (
                  <g>
                    <line x1="74" y1="74" x2="173" y2="173" strokeWidth="2.2" opacity="0.62" />
                    <line x1="526" y1="74" x2="427" y2="173" strokeWidth="2.2" opacity="0.62" />
                    <line x1="74" y1="526" x2="173" y2="427" strokeWidth="2.2" opacity="0.62" />
                    <line x1="526" y1="526" x2="427" y2="427" strokeWidth="2.2" opacity="0.62" />

                    <circle cx={CENTER_X} cy={CENTER_Y} r="90" strokeWidth="2.4" opacity="0.75" />
                    <circle cx={CENTER_X} cy={CENTER_Y} r="76" strokeWidth="1.8" opacity="0.5" />
                    <rect x="244" y="244" width="112" height="112" strokeWidth="2" opacity="0.65" />
                    <rect
                      x="244"
                      y="244"
                      width="112"
                      height="112"
                      transform={`rotate(45 ${CENTER_X} ${CENTER_Y})`}
                      strokeWidth="2"
                      opacity="0.65"
                    />
                    <circle cx={CENTER_X} cy={CENTER_Y} r="42" strokeWidth="1.8" opacity="0.55" />
                    <circle cx={CENTER_X} cy={CENTER_Y} r="24" strokeWidth="2.2" opacity="0.75" />
                  </g>
                )}

                {boardStyle === 'royal' && (
                  <g>
                    <line x1="74" y1="74" x2="173" y2="173" strokeWidth="2.2" opacity="0.62" />
                    <polygon points="178,178 160,172 172,160" fill="currentColor" opacity="0.7" />
                    <line x1="526" y1="74" x2="427" y2="173" strokeWidth="2.2" opacity="0.62" />
                    <polygon points="422,178 440,172 428,160" fill="currentColor" opacity="0.7" />
                    <line x1="74" y1="526" x2="173" y2="427" strokeWidth="2.2" opacity="0.62" />
                    <polygon points="178,422 160,428 172,440" fill="currentColor" opacity="0.7" />
                    <line x1="526" y1="526" x2="427" y2="427" strokeWidth="2.2" opacity="0.62" />
                    <polygon points="422,422 440,428 428,440" fill="currentColor" opacity="0.7" />

                    <circle cx={CENTER_X} cy={CENTER_Y} r="90" strokeWidth="2.4" opacity="0.75" />
                    <g opacity="0.72" strokeWidth="2">
                      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                        <path
                          key={deg}
                          d="M300,214 Q322,257 300,300 Q278,257 300,214 Z"
                          transform={`rotate(${deg} ${CENTER_X} ${CENTER_Y})`}
                        />
                      ))}
                    </g>
                    <circle cx={CENTER_X} cy={CENTER_Y} r="25" strokeWidth="2.2" opacity="0.8" />
                  </g>
                )}

                {/* Top & Bottom Baselines */}
                <rect
                  x={BASELINE_X_MIN}
                  y={BASELINE_GUEST_Y - 12}
                  width={BASELINE_X_MAX - BASELINE_X_MIN}
                  height={24}
                  rx={12}
                  strokeWidth="2.2"
                  opacity="0.75"
                />
                <circle cx={BASELINE_X_MIN} cy={BASELINE_GUEST_Y} r={11} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="2" />
                <circle cx={BASELINE_X_MAX} cy={BASELINE_GUEST_Y} r={11} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="2" />

                <rect
                  x={BASELINE_X_MIN}
                  y={BASELINE_HOST_Y - 12}
                  width={BASELINE_X_MAX - BASELINE_X_MIN}
                  height={24}
                  rx={12}
                  strokeWidth="2.2"
                  opacity="0.75"
                />
                <circle cx={BASELINE_X_MIN} cy={BASELINE_HOST_Y} r={11} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="2" />
                <circle cx={BASELINE_X_MAX} cy={BASELINE_HOST_Y} r={11} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="2" />

                {/* Left & Right Baselines */}
                <rect
                  x={FRAME_WIDTH + 48}
                  y={BASELINE_X_MIN}
                  width={24}
                  height={BASELINE_X_MAX - BASELINE_X_MIN}
                  rx={12}
                  strokeWidth="2"
                  opacity="0.52"
                />
                <circle cx={FRAME_WIDTH + 60} cy={BASELINE_X_MIN} r={10} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="1.8" />
                <circle cx={FRAME_WIDTH + 60} cy={BASELINE_X_MAX} r={10} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="1.8" />

                <rect
                  x={BOARD_SIZE - FRAME_WIDTH - 72}
                  y={BASELINE_X_MIN}
                  width={24}
                  height={BASELINE_X_MAX - BASELINE_X_MIN}
                  rx={12}
                  strokeWidth="2"
                  opacity="0.52"
                />
                <circle cx={BOARD_SIZE - FRAME_WIDTH - 60} cy={BASELINE_X_MIN} r={10} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="1.8" />
                <circle cx={BOARD_SIZE - FRAME_WIDTH - 60} cy={BASELINE_X_MAX} r={10} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="1.8" />
              </g>

              {/* All Carrom Discs */}
              <g>
                {renderPieces
                  .filter((p) => !p.pocketed)
                  .map((p) => {
                    const vp = toView(p.x, p.y);
                    let fill = '';
                    let stroke = '';
                    let strokeWidth = 1.8;
                    let r1Stroke = '';
                    let r2Stroke = '';

                    if (discStyle === 'wood') {
                      fill =
                        p.type === 'queen'
                          ? 'url(#disc-queen-wood)'
                          : p.type === 'white'
                          ? 'url(#disc-white-wood)'
                          : 'url(#disc-black-wood)';
                      stroke =
                        p.type === 'queen'
                          ? '#690D17'
                          : p.type === 'white'
                          ? '#B29B7E'
                          : '#080A09';
                      r1Stroke =
                        p.type === 'queen'
                          ? '#FF9AA4'
                          : p.type === 'white'
                          ? '#D6C3A8'
                          : '#585D59';
                      r2Stroke =
                        p.type === 'queen'
                          ? '#FFCCCC'
                          : p.type === 'white'
                          ? '#C7B295'
                          : '#6F7570';
                    } else if (discStyle === 'pearl') {
                      fill =
                        p.type === 'queen'
                          ? '#D92638'
                          : p.type === 'white'
                          ? '#FFFFFF'
                          : '#1E2421';
                      stroke =
                        p.type === 'queen'
                          ? '#8A111E'
                          : p.type === 'white'
                          ? '#CBD5CE'
                          : '#0B0E0C';
                      strokeWidth = 2.1;
                      r1Stroke =
                        p.type === 'queen'
                          ? '#FFD6DA'
                          : p.type === 'white'
                          ? '#E2EAE4'
                          : '#4B5550';
                      r2Stroke = r1Stroke;
                    } else {
                      fill =
                        p.type === 'queen'
                          ? '#C42B3B'
                          : p.type === 'white'
                          ? '#FAFDF8'
                          : '#181D1A';
                      stroke =
                        p.type === 'queen'
                          ? '#FFC72C'
                          : p.type === 'white'
                          ? '#005235'
                          : '#A23E18';
                      strokeWidth = 2.4;
                      r1Stroke =
                        p.type === 'queen'
                          ? '#FFE082'
                          : p.type === 'white'
                          ? '#1A6B4A'
                          : '#E46F45';
                      r2Stroke =
                        p.type === 'queen'
                          ? '#FFFFFF'
                          : p.type === 'white'
                          ? '#8AD6AE'
                          : '#FFB59C';
                    }

                    return (
                      <g key={p.id} transform={`translate(${vp.x}, ${vp.y})`}>
                        <circle
                          r={PIECE_RADIUS}
                          fill={fill}
                          stroke={stroke}
                          strokeWidth={strokeWidth}
                        />
                        <circle
                          r={PIECE_RADIUS * 0.66}
                          fill="none"
                          stroke={r1Stroke}
                          strokeWidth="1.4"
                          opacity="0.8"
                        />
                        <circle
                          r={PIECE_RADIUS * 0.33}
                          fill="none"
                          stroke={r2Stroke}
                          strokeWidth="1.2"
                          opacity="0.7"
                        />
                      </g>
                    );
                  })}
              </g>

              {/* Touch Force & Target Direction Overlay */}
              {isMyTurn && !isAnimating && aimState.dragging && aimState.powerPct === 0 && (
                <circle
                  cx={strikerView.x}
                  cy={strikerView.y}
                  r={CANCEL_PULL_DIST + 16}
                  fill="#A23E18"
                  fillOpacity="0.1"
                  stroke="#A23E18"
                  strokeWidth="2"
                  strokeDasharray="4 4"
                />
              )}

              {isMyTurn && !isAnimating && aimState.dragging && aimState.powerPct >= 8 && (
                <g>
                  <circle
                    cx={strikerView.x}
                    cy={strikerView.y}
                    r={powerRingRadius}
                    fill={theme.ringFill}
                    fillOpacity="0.12"
                    stroke="#181D1A"
                    strokeWidth="2.2"
                    strokeDasharray="4 6"
                  />
                  <line
                    x1={strikerView.x}
                    y1={strikerView.y}
                    x2={strikerView.x - Math.sin(aimState.angleRad) * tailLen}
                    y2={strikerView.y + Math.cos(aimState.angleRad) * tailLen}
                    stroke="#181D1A"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeDasharray="2 9"
                    opacity="0.55"
                  />
                  <line
                    x1={strikerView.x}
                    y1={strikerView.y}
                    x2={strikerView.x + Math.sin(aimState.angleRad) * trajLen}
                    y2={strikerView.y - Math.cos(aimState.angleRad) * trajLen}
                    stroke="#FFFFFF"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeDasharray="2 12"
                    opacity="0.92"
                  />
                  <g
                    transform={`translate(${strikerView.x}, ${strikerView.y}) rotate(${arrowDeg.toFixed(
                      1
                    )}) scale(1, ${arrowScale.toFixed(2)})`}
                  >
                    <path
                      d="M -5,-24 L -5,-78 L -12,-78 L 0,-98 L 12,-78 L 5,-78 L 5,-24 Z"
                      fill="url(#force-arrow-grad)"
                      stroke="#5C1900"
                      strokeWidth="1.6"
                      strokeLinejoin="round"
                    />
                  </g>
                </g>
              )}

              {/* Interactive Touch Striker */}
              <g
                transform={`translate(${strikerView.x}, ${strikerView.y})`}
                className={isMyTurn && !isAnimating ? 'cursor-grab active:cursor-grabbing' : ''}
              >
                <circle cx="0" cy="0" r={STRIKER_RADIUS + 14} fill="transparent" />
                {isMyTurn && !isAnimating && (
                  <circle cx="0" cy="0" r={STRIKER_RADIUS + 3} fill="#FFC72C" fillOpacity="0.35" />
                )}
                <circle
                  cx="0"
                  cy="0"
                  r={STRIKER_RADIUS}
                  fill="#FAFDF8"
                  stroke="#005235"
                  strokeWidth="3.6"
                />
                <circle
                  cx="0"
                  cy="0"
                  r={STRIKER_RADIUS * 0.68}
                  fill="none"
                  stroke="#C85A32"
                  strokeWidth="2.2"
                />
                <circle cx="0" cy="0" r={STRIKER_RADIUS * 0.32} fill="#1A6B4A" />
              </g>
            </svg>
          </div>
        </div>

        {/* Striker Position Rail + Power Readout */}
        <div className="w-full rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low px-[clamp(0.55rem,2vw,0.85rem)] py-[clamp(0.25rem,0.65svh,0.45rem)] flex items-center gap-gutter-sm">
          <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Slide
          </span>
          <input
            type="range"
            min={BASELINE_X_MIN}
            max={BASELINE_X_MAX}
            value={sliderX}
            disabled={!isMyTurn || isAnimating}
            onChange={(e) => handleSliderChange(Number(e.target.value))}
            aria-label="Position striker along baseline"
            className="w-full touch-pan-x accent-light-primary cursor-pointer disabled:opacity-50"
          />
          <span className="font-mono text-label-md text-light-primary dark:text-dark-primary tabular-nums w-12 text-right shrink-0">
            {aimState.dragging && aimState.powerPct === 0
              ? 'Cancel'
              : `${Math.round(aimState.powerPct)}%`}
          </span>
        </div>
      </main>

      {/* Bottom Player HUD + Live Voice & Emoji Bar */}
      <footer className="flex flex-col gap-[clamp(0.2rem,0.6svh,0.38rem)] shrink-0">
        <div className="flex items-center justify-between gap-gutter-sm px-0.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container shadow-sm min-w-0">
            <span className="text-body-md shrink-0 leading-none" aria-hidden="true">
              {reactionToast.emoji}
            </span>
            <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface truncate">
              {reactionToast.text}
            </span>
          </div>

          <div className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low">
            <span
              className={`material-symbols-outlined text-body-sm ${
                shotSeconds <= 5
                  ? 'text-light-secondary dark:text-dark-secondary'
                  : 'text-light-primary dark:text-dark-primary'
              }`}
              aria-hidden="true"
            >
              timer
            </span>
            <span
              className={`font-mono text-label-sm tabular-nums ${
                shotSeconds <= 5
                  ? 'text-light-secondary dark:text-dark-secondary'
                  : 'text-light-primary dark:text-dark-primary'
              }`}
            >
              {secText}
            </span>
          </div>
        </div>

        {/* Quick Emoji Reaction Tray */}
        <div
          className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low px-1.5 py-0.5 flex items-center justify-between gap-1"
          aria-label="Emoji reactions"
        >
          {QUICK_EMOJIS.map((item) => (
            <button
              key={item.emoji}
              type="button"
              onClick={() => handleEmojiClick(item.emoji, item.label)}
              aria-label={`Send ${item.label}`}
              className="flex-1 py-[clamp(0.2rem,0.55svh,0.38rem)] rounded-lg hover:bg-light-surface-container-lowest dark:hover:bg-dark-surface-container text-[clamp(0.95rem,0.85rem+0.4vw,1.25rem)] leading-none transition-transform active:scale-90"
            >
              {item.emoji}
            </button>
          ))}
        </div>

        {/* Current Player & Live Mic Control */}
        <div
          className={`rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container px-[clamp(0.6rem,2vw,0.9rem)] py-[clamp(0.38rem,0.9svh,0.58rem)] shadow-sm flex items-center justify-between gap-[clamp(0.4rem,1.4vw,0.65rem)] transition-all duration-state-change ease-state-change ${
            isMyTurn ? 'ring-2 ring-light-primary dark:ring-dark-primary' : ''
          }`}
        >
          <div className="flex items-center gap-[clamp(0.45rem,1.5vw,0.65rem)] min-w-0">
            <PlayerAvatar
              src={myPhoto}
              name={myName}
              sizeClass="w-[clamp(2rem,1.8rem+0.8vw,2.45rem)] h-[clamp(2rem,1.8rem+0.8vw,2.45rem)]"
              fallbackToStitch
              className="ring-2 ring-light-primary dark:ring-dark-primary"
            />
            <div className="flex flex-col min-w-0 leading-snug gap-[1px]">
              <div className="flex items-center gap-[clamp(0.25rem,0.9vw,0.4rem)]">
                <span className="font-title text-[clamp(0.84rem,0.78rem+0.25vw,0.98rem)] text-light-on-surface dark:text-dark-on-surface truncate">
                  You ({myName})
                </span>
                {isMyTurn && (
                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-[clamp(0.64rem,0.6rem+0.16vw,0.75rem)] leading-none">
                    Your Turn
                  </span>
                )}
              </div>
              <span className="font-body text-[clamp(0.7rem,0.66rem+0.18vw,0.82rem)] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {mySideLabel} · {myScore} pts
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleVoice}
            aria-label={room.voiceLive ? 'Mute microphone' : 'Unmute microphone'}
            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-[clamp(0.25rem,0.65svh,0.42rem)] rounded-full font-label text-[clamp(0.7rem,0.66rem+0.18vw,0.82rem)] shadow-sm active:scale-95 transition-transform duration-state-change ease-state-change ${
              room.voiceLive
                ? 'bg-light-primary text-light-on-primary hover:bg-light-primary-container'
                : 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container'
            }`}
          >
            <span
              className="material-symbols-outlined !text-[clamp(0.85rem,0.78rem+0.22vw,1.05rem)] leading-none"
              aria-hidden="true"
            >
              {room.voiceLive ? 'mic' : 'mic_off'}
            </span>
            <span>{room.voiceLive ? 'Mic On' : 'Muted'}</span>
          </button>
        </div>
      </footer>

      {showExitConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quit-match-title"
        >
          <div className="w-full max-w-[clamp(18.5rem,90vw,23.5rem)] rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface shadow-lg border border-light-outline-variant/40 dark:border-dark-outline-variant/40 p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex items-start gap-gutter-sm">
              <div className="w-10 h-10 rounded-full bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  flag
                </span>
              </div>
              <div className="flex flex-col gap-1 min-w-0">
                <h2 id="quit-match-title" className="font-headline text-title-md">
                  Quit Match?
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  If you exit now, <strong>{oppName}</strong> will win this match by default and it
                  will be recorded in match history.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-gutter-sm pt-1">
              <button
                type="button"
                disabled={forfeiting}
                onClick={() => setShowExitConfirm(false)}
                className="px-4 py-2.5 rounded-md bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant disabled:opacity-50"
              >
                Keep Playing
              </button>
              <button
                type="button"
                disabled={forfeiting}
                onClick={async () => {
                  if (forfeiting) return;
                  setForfeiting(true);
                  try {
                    await onForfeitMatch();
                  } finally {
                    setForfeiting(false);
                    setShowExitConfirm(false);
                  }
                }}
                className="px-4 py-2.5 rounded-md bg-light-error dark:bg-dark-error text-white font-label text-label-md hover:opacity-90 disabled:opacity-60"
              >
                {forfeiting ? 'Exiting...' : 'Quit & Forfeit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
