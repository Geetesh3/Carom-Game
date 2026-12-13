import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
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
import type { WebRTCVoiceState } from '../hooks/useWebRTCVoice';
import { db } from '../lib/firebase';
import { soundFX } from '../lib/sound';
import { publishLiveTurnState, saveLastAssignedColor } from '../services/roomService';
import {
  formatModeLabel,
  STITCH_AVATAR_URL,
  STITCH_TARA_AVATAR_URL,
  type BoardPiece,
  type BoardStyle,
  type CheerType,
  type DiscStyle,
  type PlayerColor,
  type PlayerRole,
  type RoomCheer,
  type RoomDocument,
  type RoomLiveTurn,
} from '../types/carrom';
import { PlayerAvatar } from './PlayerAvatar';

interface CarromBoardCanvasProps {
  room: RoomDocument;
  myUid: string;
  myRole: PlayerRole;
  cheers: RoomCheer[];
  micActive: boolean;
  speakerMuted: boolean;
  voiceState: WebRTCVoiceState;
  onCommitShot: (resolution: TurnResolution) => Promise<void>;
  onToggleMic: () => void;
  onToggleSpeaker: () => void;
  onSendCheer: (cheerType: CheerType, message: string) => Promise<void>;
  onOpenRules: () => void;
  onForfeitMatch: () => Promise<void>;
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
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
  { emoji: '🎯', label: 'Bulls-eye!' },
  { emoji: '👑', label: 'Queen!' },
  { emoji: '😎', label: 'Too smooth!' },
  { emoji: '😂', label: 'Haha!' },
  { emoji: '😮', label: 'Whoa!' },
  { emoji: '💪', label: 'Power hit!' },
  { emoji: '🤝', label: 'Good luck!' },
  { emoji: '🥳', label: 'Let’s go!' },
] as const;

export function CarromBoardCanvas({
  room,
  myUid,
  myRole,
  cheers,
  micActive,
  speakerMuted,
  voiceState,
  onCommitShot,
  onToggleMic,
  onToggleSpeaker,
  onSendCheer,
  onOpenRules,
  onForfeitMatch,
}: CarromBoardCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const simBodiesRef = useRef<SimBody[] | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const aiTimeoutRef = useRef<number | null>(null);
  const aiAimTimeoutRef = useRef<number | null>(null);
  const lastSoundTimeRef = useRef(0);
  const committingRef = useRef(false);
  const waitingServerTurnRef = useRef<number | null>(null);
  const shotSeqRef = useRef(0);
  const lastPlayedOppSeqRef = useRef(0);
  const lastBroadcastAtRef = useRef(0);
  const pendingLiveTimerRef = useRef<number | null>(null);
  const latestDraftLiveRef = useRef<{
    strikerX: number;
    physAngleRad: number;
    aimPowerPct: number;
    isAiming: boolean;
  } | null>(null);

  const strikerGroupRef = useRef<SVGGElement | null>(null);
  const pieceNodeMapRef = useRef<Map<string, SVGGElement>>(new Map());
  const aimCancelRingRef = useRef<SVGCircleElement | null>(null);
  const aimActiveGroupRef = useRef<SVGGElement | null>(null);
  const powerRingRef = useRef<SVGCircleElement | null>(null);
  const tailLineRef = useRef<SVGLineElement | null>(null);
  const trajLineRef = useRef<SVGLineElement | null>(null);
  const forceArrowRef = useRef<SVGGElement | null>(null);
  const powerReadoutRef = useRef<HTMLSpanElement | null>(null);
  const aimDraftRef = useRef<{
    angleRad: number;
    powerPct: number;
    dragging: boolean;
  }>({ angleRad: 0, powerPct: 0, dragging: false });
  const strikerPosRef = useRef<{ x: number; y: number }>({
    x: CENTER_X,
    y: myRole === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y,
  });

  const CANCEL_PULL_DIST = 20;
  const MAX_PULL_DIST = 140;

  const [renderPieces, setRenderPieces] = useState<BoardPiece[]>(room.boardState);
  const [strikerPos, setStrikerPos] = useState<{ x: number; y: number }>(() => ({
    x: CENTER_X,
    y: myRole === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y,
  }));
  const [sliderX, setSliderX] = useState(CENTER_X);
  const [oppAimView, setOppAimView] = useState<{
    angleRad: number;
    powerPct: number;
    dragging: boolean;
  }>({
    angleRad: 0,
    powerPct: 0,
    dragging: false,
  });
  const [oppActionLabel, setOppActionLabel] = useState('');
  const [isAnimating, setIsAnimating] = useState(false);
  const [shotSeconds, setShotSeconds] = useState(15);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [forfeiting, setForfeiting] = useState(false);
  const [showVsModal, setShowVsModal] = useState(false);
  const [turnNotice, setTurnNotice] = useState<{
    id: number;
    text: string;
    isMyTurn: boolean;
  } | null>(null);
  const [floatingEmoji, setFloatingEmoji] = useState<{
    id: number;
    emoji: string;
    senderName: string;
    fromMe: boolean;
  } | null>(null);
  const [reactionToast, setReactionToast] = useState<{
    emoji: string;
    text: string;
  }>({
    emoji: '🎯',
    text: room.lastShotSummary || 'Break shot ready!',
  });

  const shownVsTurnZeroRef = useRef(false);
  const notifiedTurnKeyRef = useRef('');

  const hostColor: PlayerColor = room.hostColor || 'white';
  const guestColor: PlayerColor = hostColor === 'white' ? 'black' : 'white';
  const myColor: PlayerColor = myRole === 'host' ? hostColor : guestColor;
  const oppRole: PlayerRole = myRole === 'host' ? 'guest' : 'host';
  const oppColor: PlayerColor = oppRole === 'host' ? hostColor : guestColor;

  const isMyTurn = room.status === 'playing' && room.currentTurn === myRole;
  const activeShooter = room.currentTurn;
  const boardStyle: BoardStyle = room.boardStyle || 'classic';
  const discStyle: DiscStyle = room.discStyle || 'wood';
  const theme = BOARD_THEMES[boardStyle] || BOARD_THEMES.classic;
  const flipForGuest = myRole === 'guest';

  // Sync board pieces and reset striker when room turn/state updates
  useEffect(() => {
    if (
      waitingServerTurnRef.current !== null &&
      room.turnCount !== waitingServerTurnRef.current
    ) {
      waitingServerTurnRef.current = null;
    }

    if (!isAnimating && waitingServerTurnRef.current === null) {
      setRenderPieces(room.boardState);
      const activeBaselineY =
        room.currentTurn === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y;
      const validX = findNearestValidStrikerX(
        CENTER_X,
        activeBaselineY,
        room.boardState
      );
      const nextStriker = { x: validX, y: activeBaselineY };
      strikerPosRef.current = nextStriker;
      setStrikerPos(nextStriker);
      setSliderX(validX);
      if (strikerGroupRef.current) {
        strikerGroupRef.current.style.display = '';
      }
      setShotSeconds(15);
      setOppAimView({ angleRad: 0, powerPct: 0, dragging: false });
      setOppActionLabel('');
    }
  }, [room.boardState, room.currentTurn, room.turnCount, isAnimating]);

  // Persist user's assigned color on turn 0 so every New Game changes color, and show V/S pop-up
  useEffect(() => {
    if (room.status === 'playing' && room.turnCount === 0) {
      saveLastAssignedColor(myUid, myColor);
      if (!shownVsTurnZeroRef.current) {
        shownVsTurnZeroRef.current = true;
        setShowVsModal(true);
        soundFX.playCheer();
      }
    } else {
      shownVsTurnZeroRef.current = false;
    }
  }, [room.status, room.turnCount, myUid, myColor]);

  useEffect(() => {
    if (!showVsModal) return;
    const timer = window.setTimeout(() => setShowVsModal(false), 3800);
    return () => clearTimeout(timer);
  }, [showVsModal]);

  // Notify each player whenever turn changes (and after V/S modal closes on break)
  useEffect(() => {
    if (room.status !== 'playing' || showVsModal) return;
    const turnKey = `${room.turnCount}_${room.currentTurn}`;
    if (notifiedTurnKeyRef.current === turnKey) return;
    notifiedTurnKeyRef.current = turnKey;

    const myTurnNow = room.currentTurn === myRole;
    const activeName =
      room.currentTurn === 'host' ? room.hostName : room.guestName;
    const noticeId = Date.now();
    setTurnNotice({
      id: noticeId,
      text: myTurnNow
        ? `Your Turn! (${myColor === 'white' ? 'White' : 'Black'} pieces)`
        : `${activeName}'s Turn`,
      isMyTurn: myTurnNow,
    });
    soundFX.playTurnNotify(myTurnNow);

    const timer = window.setTimeout(() => {
      setTurnNotice((curr) => (curr?.id === noticeId ? null : curr));
    }, 2400);
    return () => clearTimeout(timer);
  }, [
    room.status,
    room.turnCount,
    room.currentTurn,
    room.hostName,
    room.guestName,
    myRole,
    myColor,
    showVsModal,
  ]);

  // Update toast when shot summary changes
  useEffect(() => {
    if (room.lastShotSummary) {
      setReactionToast({
        emoji: room.queenStatus.startsWith('pending') ? '👑' : '🎯',
        text: room.lastShotSummary,
      });
    }
  }, [room.lastShotSummary, room.queenStatus]);

  // Update commentary & floating badge when live emoji/cheer arrives from either user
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
    const fid = Date.now();
    setFloatingEmoji({
      id: fid,
      emoji: maybeEmoji,
      senderName: latest.senderName,
      fromMe: latest.senderUid === myUid,
    });
    soundFX.playCheer();
    const timer = window.setTimeout(() => {
      setFloatingEmoji((curr) => (curr?.id === fid ? null : curr));
    }, 2400);
    return () => clearTimeout(timer);
  }, [cheers[0]?.id, cheers[0]?.message, myUid]);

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

  // Throttled live striker/aiming broadcaster for PvP opponent visibility
  const queueLiveTurnBroadcast = useCallback(
    (
      draft: {
        strikerX: number;
        physAngleRad: number;
        aimPowerPct: number;
        isAiming: boolean;
      },
      immediate = false
    ) => {
      if (room.opponentType !== 'pvp' || !isMyTurn) return;
      latestDraftLiveRef.current = draft;

      const flush = () => {
        const latest = latestDraftLiveRef.current;
        if (!latest) return;
        lastBroadcastAtRef.current = Date.now();
        publishLiveTurnState(room.roomCode, {
          actorUid: myUid,
          actorRole: myRole,
          turnCount: room.turnCount,
          strikerX: latest.strikerX,
          aimAngleRad: latest.physAngleRad,
          aimPowerPct: latest.aimPowerPct,
          isAiming: latest.isAiming,
          shotSeq: shotSeqRef.current,
          shotVx: 0,
          shotVy: 0,
          shotStrikerX: latest.strikerX,
          shotStrikerY: myRole === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y,
          shotTurnCount: room.turnCount,
        });
      };

      if (immediate) {
        if (pendingLiveTimerRef.current !== null) {
          clearTimeout(pendingLiveTimerRef.current);
          pendingLiveTimerRef.current = null;
        }
        flush();
        return;
      }

      const elapsed = Date.now() - lastBroadcastAtRef.current;
      if (elapsed >= 110) {
        if (pendingLiveTimerRef.current !== null) {
          clearTimeout(pendingLiveTimerRef.current);
          pendingLiveTimerRef.current = null;
        }
        flush();
      } else if (pendingLiveTimerRef.current === null) {
        pendingLiveTimerRef.current = window.setTimeout(() => {
          pendingLiveTimerRef.current = null;
          flush();
        }, 110 - elapsed);
      }
    },
    [isMyTurn, myRole, myUid, room.opponentType, room.roomCode, room.turnCount]
  );

  // Zero-rerender fixed-timestep interpolated physics loop for buttery-smooth 60/120fps gameplay
  const launchPhysicsShot = useCallback(
    (
      shooterRole: PlayerRole,
      sx: number,
      sy: number,
      vx: number,
      vy: number,
      commitResult = true
    ) => {
      if (isAnimating || (commitResult && committingRef.current)) return;
      const speed = Math.hypot(vx, vy);
      if (speed < 0.8) return;

      const bodies = createSimBodies(room.boardState, sx, sy, vx, vy);
      simBodiesRef.current = bodies;
      setOppAimView({ angleRad: 0, powerPct: 0, dragging: false });
      if (!commitResult) {
        setOppActionLabel('Shot in play');
      }
      setIsAnimating(true);
      soundFX.playStrike(Math.min(1, speed / 24));

      const turnAtLaunch = room.turnCount;
      const FIXED_STEP_MS = 1000 / 60;
      let lastTime = performance.now();
      let accumulator = 0;
      let prevPos = bodies.map((b) => ({ x: b.x, y: b.y }));
      let stillMoving = true;

      const step = (now: number) => {
        const currentBodies = simBodiesRef.current;
        if (!currentBodies) return;

        const dt = Math.min(48, Math.max(0, now - lastTime));
        lastTime = now;
        accumulator += dt;

        let subCount = 0;
        let maxImpulse = 0;
        const pocketedThisFrame: ('white' | 'black' | 'queen' | 'striker')[] = [];

        while (accumulator >= FIXED_STEP_MS && subCount < 3 && stillMoving) {
          for (let i = 0; i < currentBodies.length; i++) {
            prevPos[i].x = currentBodies[i].x;
            prevPos[i].y = currentBodies[i].y;
          }
          const events = stepPhysicsFrame(currentBodies);
          stillMoving = events.anyMoving;
          if (events.maxCollisionImpulse > maxImpulse) {
            maxImpulse = events.maxCollisionImpulse;
          }
          for (const pt of events.newlyPocketed) {
            pocketedThisFrame.push(pt);
          }
          accumulator -= FIXED_STEP_MS;
          subCount++;
        }

        if (maxImpulse > 0.16 && now - lastSoundTimeRef.current > 36) {
          soundFX.playClack(Math.min(1, maxImpulse));
          lastSoundTimeRef.current = now;
        }
        for (const pType of pocketedThisFrame) {
          if (pType === 'striker') soundFX.playFoul();
          else soundFX.playPocket(pType === 'queen');
        }

        const alpha = stillMoving ? Math.min(1, accumulator / FIXED_STEP_MS) : 1;

        for (let i = 0; i < currentBodies.length; i++) {
          const b = currentBodies[i];
          const px = prevPos[i].x + (b.x - prevPos[i].x) * alpha;
          const py = prevPos[i].y + (b.y - prevPos[i].y) * alpha;
          const vxDraw = flipForGuest ? BOARD_SIZE - px : px;
          const vyDraw = flipForGuest ? BOARD_SIZE - py : py;

          if (b.id === 'striker') {
            const sNode = strikerGroupRef.current;
            if (sNode) {
              sNode.setAttribute('transform', `translate(${vxDraw}, ${vyDraw})`);
              sNode.style.display = b.pocketed ? 'none' : '';
            }
          } else {
            const pNode = pieceNodeMapRef.current.get(b.id);
            if (pNode) {
              pNode.setAttribute('transform', `translate(${vxDraw}, ${vyDraw})`);
              pNode.style.display = b.pocketed ? 'none' : '';
            }
          }
        }

        if (stillMoving) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
          simBodiesRef.current = null;

          const finalStriker = currentBodies.find((b) => b.id === 'striker');
          if (finalStriker) {
            const nextStriker = { x: finalStriker.x, y: finalStriker.y };
            strikerPosRef.current = nextStriker;
            setStrikerPos(nextStriker);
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

          if (!commitResult) {
            waitingServerTurnRef.current = turnAtLaunch;
            setIsAnimating(false);
            window.setTimeout(() => {
              if (waitingServerTurnRef.current === turnAtLaunch) {
                waitingServerTurnRef.current = null;
              }
            }, 2200);
            return;
          }

          const resolution = evaluateTurnOutcome({
            shooter: shooterRole,
            hostColor,
            hostName: room.hostName,
            guestName: room.guestName,
            prevPieces: room.boardState,
            afterBodies: currentBodies,
            prevQueenStatus: room.queenStatus,
            mode: room.mode,
            prevHostScore: room.hostScore,
            prevGuestScore: room.guestScore,
          });

          setIsAnimating(false);
          committingRef.current = true;
          onCommitShot(resolution).finally(() => {
            committingRef.current = false;
          });
        }
      };

      animFrameRef.current = requestAnimationFrame(step);
    },
    [flipForGuest, hostColor, isAnimating, onCommitShot, room]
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

  // Clean up animation frame & timers on unmount
  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
      if (aiTimeoutRef.current !== null) clearTimeout(aiTimeoutRef.current);
      if (aiAimTimeoutRef.current !== null) clearTimeout(aiAimTimeoutRef.current);
      if (pendingLiveTimerRef.current !== null) clearTimeout(pendingLiveTimerRef.current);
    };
  }, []);

  // Real-time PvP listener for opponent's striker sliding, aiming arrow, and shot trigger
  useEffect(() => {
    if (room.opponentType !== 'pvp' || room.status !== 'playing') return;
    const oppRole: PlayerRole = myRole === 'host' ? 'guest' : 'host';

    const unsub = onSnapshot(
      doc(db, 'rooms', room.roomCode, 'live', 'turn'),
      (snap) => {
        if (!snap.exists()) return;
        const live = snap.data() as RoomLiveTurn;
        shotSeqRef.current = Math.max(shotSeqRef.current, live.shotSeq || 0);

        // Only mirror when it is opponent's turn
        if (room.currentTurn !== oppRole || live.actorRole !== oppRole) return;

        // Check for live shot launch trigger
        if (
          live.shotSeq > lastPlayedOppSeqRef.current &&
          live.shotTurnCount === room.turnCount &&
          !isAnimating &&
          Math.hypot(live.shotVx, live.shotVy) >= 0.8
        ) {
          lastPlayedOppSeqRef.current = live.shotSeq;
          setStrikerPos({ x: live.shotStrikerX, y: live.shotStrikerY });
          launchPhysicsShot(
            oppRole,
            live.shotStrikerX,
            live.shotStrikerY,
            live.shotVx,
            live.shotVy,
            false
          );
          return;
        }

        if (live.turnCount === room.turnCount && !isAnimating && waitingServerTurnRef.current === null) {
          const oppBaselineY = oppRole === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y;
          setStrikerPos({ x: live.strikerX, y: oppBaselineY });
          const viewAngle = flipForGuest
            ? normalizeAngle(live.aimAngleRad - Math.PI)
            : live.aimAngleRad;
          setOppAimView({
            angleRad: viewAngle,
            powerPct: live.aimPowerPct,
            dragging: live.isAiming,
          });
          if (live.isAiming && live.aimPowerPct >= 8) {
            setOppActionLabel(`Aiming · ${live.aimPowerPct}%`);
          } else {
            setOppActionLabel('Positioning striker');
          }
        }
      },
      () => {}
    );

    return unsub;
  }, [
    flipForGuest,
    isAnimating,
    launchPhysicsShot,
    myRole,
    room.currentTurn,
    room.opponentType,
    room.roomCode,
    room.status,
    room.turnCount,
  ]);

  // Trigger Tara AI shot with live pre-aiming preview when it's guest's turn in bot mode
  useEffect(() => {
    if (
      room.status === 'playing' &&
      room.opponentType === 'bot' &&
      room.currentTurn === 'guest' &&
      !isAnimating &&
      !committingRef.current
    ) {
      aiTimeoutRef.current = window.setTimeout(() => {
        const shot = computeAiShot(
          room.boardState,
          room.queenStatus,
          room.mode,
          guestColor
        );
        setStrikerPos({ x: shot.strikerX, y: shot.strikerY });
        const speed = Math.hypot(shot.vx, shot.vy);
        const powerPct = Math.min(100, Math.max(22, Math.round((speed / 25) * 100)));
        const physAngle = Math.atan2(shot.vx, -shot.vy);
        const viewAngle = flipForGuest
          ? normalizeAngle(physAngle - Math.PI)
          : physAngle;
        setOppAimView({ angleRad: viewAngle, powerPct, dragging: true });
        setOppActionLabel(`Aiming · ${powerPct}%`);

        aiAimTimeoutRef.current = window.setTimeout(() => {
          setOppAimView({ angleRad: 0, powerPct: 0, dragging: false });
          launchPhysicsShot('guest', shot.strikerX, shot.strikerY, shot.vx, shot.vy, true);
        }, 520);
      }, 750);

      return () => {
        if (aiTimeoutRef.current !== null) clearTimeout(aiTimeoutRef.current);
        if (aiAimTimeoutRef.current !== null) clearTimeout(aiAimTimeoutRef.current);
      };
    }
  }, [
    flipForGuest,
    guestColor,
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

  // Play crisp audio/haptic tick when shot time is running low (<= 5s)
  useEffect(() => {
    if (room.status !== 'playing' || isAnimating || showVsModal) return;
    if (shotSeconds >= 1 && shotSeconds <= 5) {
      if (isMyTurn || shotSeconds <= 3) {
        soundFX.playCountdownTick(isMyTurn && shotSeconds <= 2);
      }
    }
  }, [shotSeconds, room.status, isAnimating, showVsModal, isMyTurn]);

  // 15-second shot countdown timer (paused briefly while V/S notice modal is displayed)
  useEffect(() => {
    if (room.status !== 'playing' || isAnimating || showVsModal) return;
    const id = window.setInterval(() => {
      setShotSeconds((prev) => {
        if (prev <= 1) {
          // On local player's timeout, pass turn safely
          if (isMyTurn && !committingRef.current) {
            soundFX.playFoul();
            const simBodies = createSimBodies(
              room.boardState,
              strikerPos.x,
              strikerPos.y,
              0,
              0
            );
            const resolution = evaluateTurnOutcome({
              shooter: myRole,
              hostColor,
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
    hostColor,
    isAnimating,
    showVsModal,
    isMyTurn,
    myRole,
    strikerPos.x,
    strikerPos.y,
    onCommitShot,
  ]);

  const syncAimOverlayDom = useCallback(
    (svX: number, svY: number, angleRad: number, powerPct: number, dragging: boolean) => {
      const cancelRing = aimCancelRingRef.current;
      const activeGroup = aimActiveGroupRef.current;
      const powerText = powerReadoutRef.current;

      if (!dragging) {
        if (cancelRing) cancelRing.style.display = 'none';
        if (activeGroup) activeGroup.style.display = 'none';
        if (powerText) powerText.textContent = '0%';
        return;
      }

      if (powerPct < 8) {
        if (cancelRing) {
          cancelRing.setAttribute('cx', String(svX));
          cancelRing.setAttribute('cy', String(svY));
          cancelRing.style.display = '';
        }
        if (activeGroup) activeGroup.style.display = 'none';
        if (powerText) powerText.textContent = 'Cancel';
        return;
      }

      if (cancelRing) cancelRing.style.display = 'none';
      if (activeGroup) activeGroup.style.display = '';

      const pRingRadius = 46 + (powerPct / 100) * 74;
      const tLen = 26 + (powerPct / 100) * 60;
      const trLen = 140 + (powerPct / 100) * 195;
      const aDeg = (angleRad * 180) / Math.PI;
      const aScale = 0.78 + (powerPct / 100) * 0.56;
      const sinA = Math.sin(angleRad);
      const cosA = Math.cos(angleRad);

      if (powerRingRef.current) {
        powerRingRef.current.setAttribute('cx', String(svX));
        powerRingRef.current.setAttribute('cy', String(svY));
        powerRingRef.current.setAttribute('r', String(pRingRadius));
      }
      if (tailLineRef.current) {
        tailLineRef.current.setAttribute('x1', String(svX));
        tailLineRef.current.setAttribute('y1', String(svY));
        tailLineRef.current.setAttribute('x2', String(svX - sinA * tLen));
        tailLineRef.current.setAttribute('y2', String(svY + cosA * tLen));
      }
      if (trajLineRef.current) {
        trajLineRef.current.setAttribute('x1', String(svX));
        trajLineRef.current.setAttribute('y1', String(svY));
        trajLineRef.current.setAttribute('x2', String(svX + sinA * trLen));
        trajLineRef.current.setAttribute('y2', String(svY - cosA * trLen));
      }
      if (forceArrowRef.current) {
        forceArrowRef.current.setAttribute(
          'transform',
          `translate(${svX}, ${svY}) rotate(${aDeg.toFixed(1)}) scale(1, ${aScale.toFixed(2)})`
        );
      }
      if (powerText) {
        powerText.textContent = `${Math.round(powerPct)}%`;
      }
    },
    []
  );

  useEffect(() => {
    if (!isMyTurn || isAnimating) {
      if (aimDraftRef.current.dragging) {
        aimDraftRef.current = { angleRad: 0, powerPct: 0, dragging: false };
      }
      syncAimOverlayDom(0, 0, 0, 0, false);
    }
  }, [isMyTurn, isAnimating, syncAimOverlayDom]);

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
    const nextPos = { x: validPhysX, y: baselineY };
    strikerPosRef.current = nextPos;
    const sv = toView(validPhysX, baselineY);
    if (strikerGroupRef.current) {
      strikerGroupRef.current.setAttribute('transform', `translate(${sv.x}, ${sv.y})`);
    }
    setStrikerPos(nextPos);
    setSliderX(sv.x);
    queueLiveTurnBroadcast({
      strikerX: validPhysX,
      physAngleRad: 0,
      aimPowerPct: 0,
      isAiming: false,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isMyTurn || isAnimating) return;
    const viewPt = getSvgViewPoint(e.clientX, e.clientY);
    const sPos = strikerPosRef.current;
    const sv = toView(sPos.x, sPos.y);
    const dist = Math.hypot(viewPt.x - sv.x, viewPt.y - sv.y);

    if (dist <= 85) {
      e.currentTarget.setPointerCapture(e.pointerId);
      aimDraftRef.current = { angleRad: 0, powerPct: 0, dragging: true };
      syncAimOverlayDom(sv.x, sv.y, 0, 0, true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!aimDraftRef.current.dragging || !isMyTurn || isAnimating) return;
    const viewPt = getSvgViewPoint(e.clientX, e.clientY);
    const sPos = strikerPosRef.current;
    const sv = toView(sPos.x, sPos.y);

    const dx = sv.x - viewPt.x;
    const dy = sv.y - viewPt.y;
    const pullDist = Math.hypot(dx, dy);

    if (pullDist < CANCEL_PULL_DIST) {
      // Pressure released back onto the striker -> cancel aim without moving/shooting
      aimDraftRef.current.powerPct = 0;
      syncAimOverlayDom(sv.x, sv.y, aimDraftRef.current.angleRad, 0, true);
      queueLiveTurnBroadcast({
        strikerX: sPos.x,
        physAngleRad: 0,
        aimPowerPct: 0,
        isAiming: false,
      });
    } else {
      const angleRad = Math.atan2(dx, -dy);
      const pullFrac = Math.min(
        1,
        (pullDist - CANCEL_PULL_DIST) / (MAX_PULL_DIST - CANCEL_PULL_DIST)
      );
      const powerPct = Math.max(8, Math.round(pullFrac * 100));
      aimDraftRef.current = { angleRad, powerPct, dragging: true };
      syncAimOverlayDom(sv.x, sv.y, angleRad, powerPct, true);
      const physAngleRad = flipForGuest
        ? normalizeAngle(angleRad + Math.PI)
        : angleRad;
      queueLiveTurnBroadcast({
        strikerX: sPos.x,
        physAngleRad,
        aimPowerPct: powerPct,
        isAiming: true,
      });
    }
  };

  const handlePointerUp = () => {
    if (!aimDraftRef.current.dragging) return;
    const armedPower = aimDraftRef.current.powerPct;
    const shotAngle = aimDraftRef.current.angleRad;
    aimDraftRef.current = { angleRad: 0, powerPct: 0, dragging: false };
    syncAimOverlayDom(0, 0, 0, 0, false);

    const sPos = strikerPosRef.current;
    // If pull pressure was released back into the cancel ring, do not move or shoot;
    // the player can pull back again and release to shoot.
    if (armedPower < 8 || !isMyTurn || isAnimating) {
      queueLiveTurnBroadcast(
        {
          strikerX: sPos.x,
          physAngleRad: 0,
          aimPowerPct: 0,
          isAiming: false,
        },
        true
      );
      return;
    }

    const powerFrac = Math.min(1, Math.max(0.08, armedPower / 100));
    const baselineY = myRole === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y;
    const finalStrikerX = isStrikerPositionValid(
      sPos.x,
      baselineY,
      room.boardState
    )
      ? sPos.x
      : findNearestValidStrikerX(sPos.x, baselineY, room.boardState);
    if (finalStrikerX !== sPos.x) {
      const nextPos = { x: finalStrikerX, y: baselineY };
      strikerPosRef.current = nextPos;
      setStrikerPos(nextPos);
    }

    const speed = 3.2 + Math.pow(powerFrac, 1.25) * 23.5;
    const viewVx = Math.sin(shotAngle) * speed;
    const viewVy = -Math.cos(shotAngle) * speed;

    const physVx = flipForGuest ? -viewVx : viewVx;
    const physVy = flipForGuest ? -viewVy : viewVy;
    const physAngleRad = flipForGuest
      ? normalizeAngle(shotAngle + Math.PI)
      : shotAngle;

    if (room.opponentType === 'pvp') {
      const nextSeq = shotSeqRef.current + 1;
      shotSeqRef.current = nextSeq;
      publishLiveTurnState(room.roomCode, {
        actorUid: myUid,
        actorRole: myRole,
        turnCount: room.turnCount,
        strikerX: finalStrikerX,
        aimAngleRad: physAngleRad,
        aimPowerPct: 0,
        isAiming: false,
        shotSeq: nextSeq,
        shotVx: physVx,
        shotVy: physVy,
        shotStrikerX: finalStrikerX,
        shotStrikerY: baselineY,
        shotTurnCount: room.turnCount,
      });
    }

    launchPhysicsShot(myRole, finalStrikerX, baselineY, physVx, physVy, true);
  };

  const handlePointerCancel = () => {
    aimDraftRef.current = { angleRad: 0, powerPct: 0, dragging: false };
    syncAimOverlayDom(0, 0, 0, 0, false);
    const sPos = strikerPosRef.current;
    queueLiveTurnBroadcast(
      {
        strikerX: sPos.x,
        physAngleRad: 0,
        aimPowerPct: 0,
        isAiming: false,
      },
      true
    );
  };

  const handleEmojiClick = async (emoji: string, label: string) => {
    setReactionToast({ emoji, text: label });
    soundFX.playCheer();
    await onSendCheer('emoji', `${emoji} ${label}`);
  };

  // Player & Opponent HUD metadata using randomly assigned White / Black colors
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
  const myLeft = myColor === 'white' ? whiteLeft : blackLeft;
  const oppLeft = oppColor === 'white' ? whiteLeft : blackLeft;
  const mySideLabel =
    room.mode === 'freestyle'
      ? `Freestyle · ${myColor === 'white' ? 'White' : 'Black'} · 120 pt goal`
      : `${myColor === 'white' ? 'White' : 'Black'} pieces · ${myLeft} left`;
  const oppSideLabel =
    room.mode === 'freestyle'
      ? `Freestyle · ${whiteLeft + blackLeft} discs left`
      : `${oppColor === 'white' ? 'White' : 'Black'} pieces · ${oppLeft} left`;

  const strikerView = toView(strikerPos.x, strikerPos.y);
  const shownOppAim =
    !isMyTurn && !isAnimating && oppAimView.dragging
      ? oppAimView
      : { angleRad: 0, powerPct: 0, dragging: false };

  const powerRingRadius = 46 + (shownOppAim.powerPct / 100) * 74;
  const tailLen = 26 + (shownOppAim.powerPct / 100) * 60;
  const trajLen = 140 + (shownOppAim.powerPct / 100) * 195;
  const arrowDeg = (shownOppAim.angleRad * 180) / Math.PI;
  const arrowScale = 0.78 + (shownOppAim.powerPct / 100) * 0.56;
  const secText = `0:${String(shotSeconds).padStart(2, '0')}`;
  const isTimeLow = room.status === 'playing' && !isAnimating && shotSeconds <= 5;
  const oppVoiceOn =
    room.opponentType === 'bot' ? room.voiceLive : voiceState.remoteMicActive;
  const oppVoiceSpeaking =
    room.opponentType === 'pvp' && voiceState.isRemoteSpeaking;

  return (
    <div className="h-[100dvh] max-h-[100dvh] overflow-hidden overscroll-none touch-none stitch-shell-board bg-light-surface dark:bg-dark-surface px-[clamp(0.4rem,1.6vw,0.85rem)] py-[clamp(0.28rem,0.8svh,0.65rem)] flex flex-col justify-between gap-[clamp(0.2rem,0.6svh,0.42rem)]">
      {/* Top Room Bar & Opponent HUD */}
      <header className="flex flex-col gap-[clamp(0.2rem,0.6svh,0.38rem)] shrink-0">
        <div className="flex items-center justify-between px-0.5 gap-gutter-xs">
          <button
            type="button"
            onClick={() => setShowExitConfirm(true)}
            aria-label="Exit match"
            className="inline-flex items-center justify-center w-[clamp(1.9rem,1.7rem+0.6vw,2.4rem)] h-[clamp(1.9rem,1.7rem+0.6vw,2.4rem)] rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high shrink-0"
          >
            <span className="material-symbols-outlined text-[clamp(1rem,0.9rem+0.35vw,1.2rem)]" aria-hidden="true">
              close
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenRules}
            title="View Carrom rules"
            className="inline-flex items-center gap-gutter-xs px-3 py-0.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low hover:bg-light-surface-container-high transition-colors min-w-0"
          >
            <span
              className="material-symbols-outlined text-body-md text-light-primary dark:text-dark-primary shrink-0"
              aria-hidden="true"
            >
              {room.isPrivate ? 'lock' : 'public'}
            </span>
            <span className="font-mono text-label-lg text-light-on-surface dark:text-dark-on-surface tabular-nums truncate">
              {room.roomCode}
            </span>
            <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
              · {formatModeLabel(room.mode)}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleSpeaker}
            aria-label={speakerMuted ? 'Unmute opponent audio' : 'Mute opponent audio'}
            title={speakerMuted ? 'Opponent audio muted' : 'Opponent audio on'}
            className={`inline-flex items-center justify-center w-[clamp(1.9rem,1.7rem+0.6vw,2.4rem)] h-[clamp(1.9rem,1.7rem+0.6vw,2.4rem)] rounded-full transition-colors shrink-0 ${
              speakerMuted
                ? 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container'
                : 'bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
            }`}
          >
            <span className="material-symbols-outlined text-[clamp(1rem,0.9rem+0.35vw,1.2rem)]" aria-hidden="true">
              {speakerMuted ? 'volume_off' : 'volume_up'}
            </span>
          </button>
        </div>

        {/* Opponent Card with Assigned Color, Voice & Live Gameplay Badge */}
        <div
          className={`rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container px-[clamp(0.6rem,2vw,0.95rem)] py-[clamp(0.32rem,0.8svh,0.52rem)] shadow-sm flex items-center justify-between gap-[clamp(0.4rem,1.4vw,0.65rem)] transition-all duration-state-change ease-state-change ${
            activeShooter === oppRole ? 'ring-2 ring-light-secondary dark:ring-dark-secondary' : ''
          }`}
        >
          <div className="flex items-center gap-[clamp(0.45rem,1.5vw,0.65rem)] min-w-0">
            <div className="relative shrink-0">
              <PlayerAvatar
                src={oppPhoto}
                name={oppName}
                sizeClass="w-[clamp(2.1rem,1.9rem+0.8vw,2.6rem)] h-[clamp(2.1rem,1.9rem+0.8vw,2.6rem)]"
                fallbackToStitch
                className="ring-2 ring-light-secondary dark:ring-dark-secondary"
              />
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-[clamp(0.9rem,0.82rem+0.25vw,1.1rem)] h-[clamp(0.9rem,0.82rem+0.25vw,1.1rem)] rounded-full flex items-center justify-center ${
                  oppVoiceOn
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container-highest text-light-on-surface-variant'
                }`}
              >
                <span
                  className="material-symbols-outlined !text-[clamp(0.62rem,0.56rem+0.2vw,0.75rem)] leading-none"
                  aria-hidden="true"
                >
                  {oppVoiceOn ? 'mic' : 'mic_off'}
                </span>
              </span>
            </div>
            <div className="flex flex-col min-w-0 leading-snug gap-[1px]">
              <div className="flex items-center gap-[clamp(0.25rem,0.9vw,0.4rem)]">
                <span
                  className={`shrink-0 w-3 h-3 rounded-full border ${
                    oppColor === 'white'
                      ? 'bg-[#FFFDF8] border-[#B29B7E]'
                      : 'bg-[#1D211F] border-[#585D59]'
                  }`}
                  title={oppColor === 'white' ? 'White pieces' : 'Black pieces'}
                />
                <span className="font-title text-[clamp(0.9rem,0.84rem+0.28vw,1.06rem)] text-light-on-surface dark:text-dark-on-surface truncate">
                  {oppName}
                </span>
                {oppVoiceSpeaking ? (
                  <span className="shrink-0 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-light-surface-variant dark:bg-dark-surface-variant text-light-primary dark:text-dark-primary font-label text-[clamp(0.68rem,0.63rem+0.18vw,0.78rem)] leading-none animate-pulse">
                    <span
                      className="material-symbols-outlined !text-[clamp(0.76rem,0.7rem+0.18vw,0.88rem)] leading-none"
                      aria-hidden="true"
                    >
                      graphic_eq
                    </span>
                    <span>Speaking</span>
                  </span>
                ) : voiceState.status === 'connecting' && room.opponentType === 'pvp' ? (
                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-[clamp(0.66rem,0.62rem+0.16vw,0.76rem)] leading-none">
                    Voice syncing...
                  </span>
                ) : oppVoiceOn ? (
                  <span className="shrink-0 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-light-surface-variant dark:bg-dark-surface-variant text-light-primary dark:text-dark-primary font-label text-[clamp(0.68rem,0.63rem+0.18vw,0.78rem)] leading-none">
                    <span
                      className="material-symbols-outlined !text-[clamp(0.76rem,0.7rem+0.18vw,0.88rem)] leading-none"
                      aria-hidden="true"
                    >
                      graphic_eq
                    </span>
                    <span>{room.opponentType === 'pvp' ? 'Voice Live' : 'Voice Ready'}</span>
                  </span>
                ) : null}
                {activeShooter === oppRole && (
                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-light-secondary/15 text-light-secondary dark:text-dark-secondary font-mono text-[clamp(0.68rem,0.63rem+0.18vw,0.78rem)] leading-none tabular-nums">
                    {oppActionLabel ? `${oppActionLabel} · ${secText}` : secText}
                  </span>
                )}
              </div>
              <span className="font-body text-[clamp(0.76rem,0.71rem+0.2vw,0.88rem)] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {oppSideLabel}
              </span>
            </div>
          </div>

          <div className="shrink-0 flex flex-col items-center justify-center px-2.5 py-1 rounded-lg bg-light-secondary/10 dark:bg-dark-secondary/15 border border-light-secondary/25 dark:border-dark-secondary/25 leading-none min-w-[3.1rem]">
            <span className="font-headline text-[clamp(1.15rem,1.02rem+0.38vw,1.42rem)] font-bold text-light-secondary dark:text-dark-secondary tabular-nums">
              {oppScore}
            </span>
            <span className="font-label text-[clamp(0.62rem,0.58rem+0.14vw,0.72rem)] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              pts
            </span>
          </div>
        </div>
      </header>

      {/* Enlarged 1:1 Carrom Board + Turn & Low-Time Notification Overlay */}
      <main className="relative flex-1 min-h-0 flex flex-col items-center justify-center gap-[clamp(0.2rem,0.6svh,0.4rem)]">
        {/* Per-Turn Banner / Time Ending Alert / Live Floating Emoji Reaction */}
        {(turnNotice || isTimeLow || floatingEmoji) && (
          <div
            className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1 w-[min(92%,360px)]"
            aria-live="polite"
          >
            {isTimeLow && (
              <div
                className={`px-3 py-1 rounded-full shadow-lg font-label text-[clamp(0.78rem,0.72rem+0.25vw,0.92rem)] font-bold flex items-center gap-1.5 animate-pulse ${
                  isMyTurn
                    ? 'bg-light-error text-white'
                    : 'bg-warning text-white'
                }`}
              >
                <span className="material-symbols-outlined !text-[1rem]" aria-hidden="true">
                  alarm
                </span>
                <span>
                  {isMyTurn
                    ? `Time ending! 0:${String(shotSeconds).padStart(2, '0')} — Shoot now!`
                    : `${oppName}'s time ending · 0:${String(shotSeconds).padStart(2, '0')}`}
                </span>
              </div>
            )}

            {turnNotice && !isTimeLow && (
              <div
                className={`px-3.5 py-1 rounded-full shadow-md font-label text-[clamp(0.8rem,0.74rem+0.26vw,0.95rem)] font-semibold flex items-center gap-1.5 ${
                  turnNotice.isMyTurn
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container-lowest/95 dark:bg-dark-surface-container/95 text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant/40'
                }`}
              >
                <span className="material-symbols-outlined !text-[1rem]" aria-hidden="true">
                  {turnNotice.isMyTurn ? 'adjust' : 'hourglass_top'}
                </span>
                <span className="truncate">{turnNotice.text}</span>
              </div>
            )}

            {floatingEmoji && (
              <div className="px-3 py-1 rounded-full bg-light-surface-container-lowest/95 dark:bg-dark-surface-container/95 border border-light-primary/35 shadow-md flex items-center gap-1.5">
                <span className="text-[1.25rem] leading-none">{floatingEmoji.emoji}</span>
                <span className="font-label text-[clamp(0.76rem,0.71rem+0.2vw,0.88rem)] text-light-on-surface dark:text-dark-on-surface">
                  {floatingEmoji.fromMe ? 'You' : floatingEmoji.senderName}
                </span>
              </div>
            )}
          </div>
        )}

        <div
          className="w-[min(97vw,55dvh,calc(100dvh-14.6rem))] sm:w-[min(95%,58dvh,calc(100dvh-14.8rem))] min-w-[210px] aspect-square rounded-xl p-[clamp(0.28rem,0.75vw,0.5rem)] shadow-md flex items-center justify-center transition-colors duration-state-change ease-state-change will-change-transform"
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

                    <circle cx={CENTER_X} cy={CENTER_Y} r="96" strokeWidth="2.4" opacity="0.7" />
                    <circle cx={CENTER_X} cy={CENTER_Y} r="86" fill="#E3C89E" fillOpacity="0.35" stroke="none" />
                    <polygon
                      points="300,212 319,276 382,300 319,324 300,388 281,324 218,300 281,276"
                      strokeWidth="1.9"
                      opacity="0.45"
                    />
                    <circle cx={CENTER_X} cy={CENTER_Y} r="27" strokeWidth="2.2" opacity="0.65" />
                  </g>
                )}

                {boardStyle === 'emerald' && (
                  <g>
                    <line x1="74" y1="74" x2="173" y2="173" strokeWidth="2.2" opacity="0.62" />
                    <line x1="526" y1="74" x2="427" y2="173" strokeWidth="2.2" opacity="0.62" />
                    <line x1="74" y1="526" x2="173" y2="427" strokeWidth="2.2" opacity="0.62" />
                    <line x1="526" y1="526" x2="427" y2="427" strokeWidth="2.2" opacity="0.62" />

                    <circle cx={CENTER_X} cy={CENTER_Y} r="96" strokeWidth="2.4" opacity="0.75" />
                    <circle cx={CENTER_X} cy={CENTER_Y} r="80" strokeWidth="1.8" opacity="0.5" />
                    <rect x="242" y="242" width="116" height="116" strokeWidth="2" opacity="0.65" />
                    <rect
                      x="242"
                      y="242"
                      width="116"
                      height="116"
                      transform={`rotate(45 ${CENTER_X} ${CENTER_Y})`}
                      strokeWidth="2"
                      opacity="0.65"
                    />
                    <circle cx={CENTER_X} cy={CENTER_Y} r="44" strokeWidth="1.8" opacity="0.55" />
                    <circle cx={CENTER_X} cy={CENTER_Y} r="25" strokeWidth="2.2" opacity="0.75" />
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

                    <circle cx={CENTER_X} cy={CENTER_Y} r="96" strokeWidth="2.4" opacity="0.75" />
                    <g opacity="0.72" strokeWidth="2">
                      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                        <path
                          key={deg}
                          d="M300,208 Q324,254 300,300 Q276,254 300,208 Z"
                          transform={`rotate(${deg} ${CENTER_X} ${CENTER_Y})`}
                        />
                      ))}
                    </g>
                    <circle cx={CENTER_X} cy={CENTER_Y} r="27" strokeWidth="2.2" opacity="0.8" />
                  </g>
                )}

                {/* Top & Bottom Baselines */}
                <rect
                  x={BASELINE_X_MIN}
                  y={BASELINE_GUEST_Y - 14}
                  width={BASELINE_X_MAX - BASELINE_X_MIN}
                  height={28}
                  rx={14}
                  strokeWidth="2.4"
                  opacity="0.75"
                />
                <circle cx={BASELINE_X_MIN} cy={BASELINE_GUEST_Y} r={12.5} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="2" />
                <circle cx={BASELINE_X_MAX} cy={BASELINE_GUEST_Y} r={12.5} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="2" />

                <rect
                  x={BASELINE_X_MIN}
                  y={BASELINE_HOST_Y - 14}
                  width={BASELINE_X_MAX - BASELINE_X_MIN}
                  height={28}
                  rx={14}
                  strokeWidth="2.4"
                  opacity="0.75"
                />
                <circle cx={BASELINE_X_MIN} cy={BASELINE_HOST_Y} r={12.5} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="2" />
                <circle cx={BASELINE_X_MAX} cy={BASELINE_HOST_Y} r={12.5} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="2" />

                {/* Left & Right Baselines */}
                <rect
                  x={FRAME_WIDTH + 44}
                  y={BASELINE_X_MIN}
                  width={26}
                  height={BASELINE_X_MAX - BASELINE_X_MIN}
                  rx={13}
                  strokeWidth="2"
                  opacity="0.52"
                />
                <circle cx={FRAME_WIDTH + 57} cy={BASELINE_X_MIN} r={11} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="1.8" />
                <circle cx={FRAME_WIDTH + 57} cy={BASELINE_X_MAX} r={11} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="1.8" />

                <rect
                  x={BOARD_SIZE - FRAME_WIDTH - 70}
                  y={BASELINE_X_MIN}
                  width={26}
                  height={BASELINE_X_MAX - BASELINE_X_MIN}
                  rx={13}
                  strokeWidth="2"
                  opacity="0.52"
                />
                <circle cx={BOARD_SIZE - FRAME_WIDTH - 57} cy={BASELINE_X_MIN} r={11} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="1.8" />
                <circle cx={BOARD_SIZE - FRAME_WIDTH - 57} cy={BASELINE_X_MAX} r={11} fill={theme.dotFill} stroke={theme.stroke} strokeWidth="1.8" />
              </g>

              {/* All Carrom Discs (kept mounted for zero-rerender 60/120fps DOM transform updates) */}
              <g>
                {renderPieces.map((p) => {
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
                    <g
                      key={p.id}
                      ref={(el) => {
                        if (el) pieceNodeMapRef.current.set(p.id, el);
                        else pieceNodeMapRef.current.delete(p.id);
                      }}
                      transform={`translate(${vp.x}, ${vp.y})`}
                      style={{ display: p.pocketed ? 'none' : undefined }}
                    >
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

              {/* Local Player Direct-DOM Aiming Overlay (Zero React Re-renders During Drag) */}
              <circle
                ref={aimCancelRingRef}
                cx={strikerView.x}
                cy={strikerView.y}
                r={CANCEL_PULL_DIST + 16}
                fill="#A23E18"
                fillOpacity="0.1"
                stroke="#A23E18"
                strokeWidth="2"
                strokeDasharray="4 4"
                style={{ display: 'none' }}
              />

              <g ref={aimActiveGroupRef} style={{ display: 'none' }}>
                <circle
                  ref={powerRingRef}
                  cx={strikerView.x}
                  cy={strikerView.y}
                  r={46}
                  fill={theme.ringFill}
                  fillOpacity="0.12"
                  stroke="#181D1A"
                  strokeWidth="2.2"
                  strokeDasharray="4 6"
                />
                <line
                  ref={tailLineRef}
                  x1={strikerView.x}
                  y1={strikerView.y}
                  x2={strikerView.x}
                  y2={strikerView.y}
                  stroke="#181D1A"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray="2 9"
                  opacity="0.55"
                />
                <line
                  ref={trajLineRef}
                  x1={strikerView.x}
                  y1={strikerView.y}
                  x2={strikerView.x}
                  y2={strikerView.y}
                  stroke="#FFFFFF"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray="2 12"
                  opacity="0.92"
                />
                <g ref={forceArrowRef} transform={`translate(${strikerView.x}, ${strikerView.y})`}>
                  <path
                    d="M -5,-24 L -5,-78 L -12,-78 L 0,-98 L 12,-78 L 5,-78 L 5,-24 Z"
                    fill="url(#force-arrow-grad)"
                    stroke="#5C1900"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                </g>
              </g>

              {/* Live Spectated Opponent / Tara AI Aiming Overlay */}
              {shownOppAim.dragging && shownOppAim.powerPct >= 8 && (
                <g opacity={0.88}>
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
                    x2={strikerView.x - Math.sin(shownOppAim.angleRad) * tailLen}
                    y2={strikerView.y + Math.cos(shownOppAim.angleRad) * tailLen}
                    stroke="#181D1A"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeDasharray="2 9"
                    opacity="0.55"
                  />
                  <line
                    x1={strikerView.x}
                    y1={strikerView.y}
                    x2={strikerView.x + Math.sin(shownOppAim.angleRad) * trajLen}
                    y2={strikerView.y - Math.cos(shownOppAim.angleRad) * trajLen}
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
                ref={strikerGroupRef}
                transform={`translate(${strikerView.x}, ${strikerView.y})`}
                className={isMyTurn && !isAnimating ? 'cursor-grab active:cursor-grabbing' : ''}
              >
                <circle cx="0" cy="0" r={STRIKER_RADIUS + 18} fill="transparent" />
                {isMyTurn && !isAnimating && (
                  <circle cx="0" cy="0" r={STRIKER_RADIUS + 4} fill="#FFC72C" fillOpacity="0.38" />
                )}
                <circle
                  cx="0"
                  cy="0"
                  r={STRIKER_RADIUS}
                  fill="#FAFDF8"
                  stroke="#005235"
                  strokeWidth="3.8"
                />
                <circle
                  cx="0"
                  cy="0"
                  r={STRIKER_RADIUS * 0.68}
                  fill="none"
                  stroke="#C85A32"
                  strokeWidth="2.4"
                />
                <circle cx="0" cy="0" r={STRIKER_RADIUS * 0.32} fill="#1A6B4A" />
              </g>
            </svg>
          </div>
        </div>

        {/* Striker Position Rail + Power Readout */}
        <div className="w-full rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low px-[clamp(0.55rem,2vw,0.9rem)] py-[clamp(0.22rem,0.55svh,0.4rem)] flex items-center gap-gutter-sm">
          <span className="font-label text-[clamp(0.74rem,0.69rem+0.2vw,0.88rem)] text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
            {isMyTurn ? 'Slide' : oppName}
          </span>
          <input
            type="range"
            min={BASELINE_X_MIN}
            max={BASELINE_X_MAX}
            value={isMyTurn ? sliderX : flipForGuest ? BOARD_SIZE - strikerPos.x : strikerPos.x}
            disabled={!isMyTurn || isAnimating}
            onChange={(e) => handleSliderChange(Number(e.target.value))}
            aria-label="Position striker along baseline"
            className="w-full touch-pan-x accent-light-primary cursor-pointer disabled:opacity-50"
          />
          <span
            ref={powerReadoutRef}
            className="font-mono text-[clamp(0.8rem,0.75rem+0.22vw,0.95rem)] text-light-primary dark:text-dark-primary tabular-nums w-14 text-right shrink-0 font-semibold"
          >
            {`${Math.round(shownOppAim.powerPct)}%`}
          </span>
        </div>
      </main>

      {/* Compact Commentary Banner + 10 Emoji Reactions + Player HUD */}
      <footer className="flex flex-col gap-[clamp(0.16rem,0.45svh,0.3rem)] shrink-0">
        {/* Compact Commentary Banner & Timer Chip */}
        <div className="flex items-center justify-between gap-1.5 px-0.5">
          <div className="flex-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container shadow-xs border border-light-outline-variant/25 dark:border-dark-outline-variant/25 min-w-0">
            <span
              className="text-[clamp(0.95rem,0.88rem+0.28vw,1.12rem)] shrink-0 leading-none"
              aria-hidden="true"
            >
              {reactionToast.emoji}
            </span>
            <span className="font-title text-[clamp(0.75rem,0.7rem+0.2vw,0.88rem)] font-semibold text-light-on-surface dark:text-dark-on-surface leading-tight truncate">
              {reactionToast.text}
            </span>
          </div>

          <div
            className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg font-mono transition-colors ${
              isTimeLow
                ? 'bg-light-error text-white shadow-sm animate-pulse'
                : 'bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary'
            }`}
          >
            <span
              className="material-symbols-outlined !text-[clamp(0.88rem,0.82rem+0.2vw,1rem)]"
              aria-hidden="true"
            >
              {isTimeLow ? 'alarm' : 'timer'}
            </span>
            <span className="text-[clamp(0.76rem,0.71rem+0.2vw,0.88rem)] font-bold tabular-nums">
              {secText}
            </span>
          </div>
        </div>

        {/* Expanded 10-Emoji Reaction Tray for Both Players */}
        <div
          className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low px-1.5 py-0.5 flex items-center gap-0.5 overflow-x-auto touch-pan-x"
          aria-label="Emoji reactions"
        >
          {QUICK_EMOJIS.map((item) => (
            <button
              key={item.emoji}
              type="button"
              onClick={() => handleEmojiClick(item.emoji, item.label)}
              aria-label={`Send ${item.label}`}
              title={item.label}
              className="shrink-0 min-w-[clamp(2.15rem,9.2vw,2.75rem)] flex-1 py-[clamp(0.18rem,0.45svh,0.34rem)] rounded-lg hover:bg-light-surface-container-lowest dark:hover:bg-dark-surface-container text-[clamp(1.12rem,1rem+0.42vw,1.4rem)] leading-none transition-transform active:scale-90"
            >
              {item.emoji}
            </button>
          ))}
        </div>

        {/* Current Player & Live Mic Control */}
        <div
          className={`rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container px-[clamp(0.6rem,2vw,0.95rem)] py-[clamp(0.32rem,0.8svh,0.52rem)] shadow-sm flex items-center justify-between gap-[clamp(0.4rem,1.4vw,0.65rem)] transition-all duration-state-change ease-state-change ${
            isMyTurn ? 'ring-2 ring-light-primary dark:ring-dark-primary' : ''
          }`}
        >
          <div className="flex items-center gap-[clamp(0.45rem,1.5vw,0.65rem)] min-w-0">
            <PlayerAvatar
              src={myPhoto}
              name={myName}
              sizeClass="w-[clamp(2.1rem,1.9rem+0.8vw,2.6rem)] h-[clamp(2.1rem,1.9rem+0.8vw,2.6rem)]"
              fallbackToStitch
              className="ring-2 ring-light-primary dark:ring-dark-primary"
            />
            <div className="flex flex-col min-w-0 leading-snug gap-[1px]">
              <div className="flex items-center gap-[clamp(0.25rem,0.9vw,0.4rem)]">
                <span
                  className={`shrink-0 w-3 h-3 rounded-full border ${
                    myColor === 'white'
                      ? 'bg-[#FFFDF8] border-[#B29B7E]'
                      : 'bg-[#1D211F] border-[#585D59]'
                  }`}
                  title={myColor === 'white' ? 'White pieces' : 'Black pieces'}
                />
                <span className="font-title text-[clamp(0.9rem,0.84rem+0.28vw,1.06rem)] text-light-on-surface dark:text-dark-on-surface truncate">
                  You ({myName})
                </span>
                {isMyTurn && (
                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-[clamp(0.68rem,0.63rem+0.18vw,0.78rem)] leading-none">
                    Your Turn
                  </span>
                )}
              </div>
              <span className="font-body text-[clamp(0.76rem,0.71rem+0.2vw,0.88rem)] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {mySideLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-[clamp(0.35rem,1.2vw,0.55rem)] shrink-0">
            <div className="flex flex-col items-center justify-center px-2.5 py-1 rounded-lg bg-light-primary/10 dark:bg-dark-primary/15 border border-light-primary/25 dark:border-dark-primary/25 leading-none min-w-[3.1rem]">
              <span className="font-headline text-[clamp(1.15rem,1.02rem+0.38vw,1.42rem)] font-bold text-light-primary dark:text-dark-primary tabular-nums">
                {myScore}
              </span>
              <span className="font-label text-[clamp(0.62rem,0.58rem+0.14vw,0.72rem)] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                pts
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                if (voiceState.status === 'mic-denied' && micActive) {
                  voiceState.retryMic();
                } else {
                  onToggleMic();
                }
              }}
              aria-label={
                voiceState.status === 'mic-denied'
                  ? 'Enable microphone'
                  : micActive
                  ? 'Mute microphone'
                  : 'Unmute microphone'
              }
              className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-[clamp(0.25rem,0.65svh,0.42rem)] rounded-full font-label text-[clamp(0.74rem,0.69rem+0.18vw,0.86rem)] shadow-sm active:scale-95 transition-transform duration-state-change ease-state-change ${
                voiceState.status === 'mic-denied'
                  ? 'bg-warning text-white'
                  : micActive
                  ? 'bg-light-primary text-light-on-primary hover:bg-light-primary-container'
                  : 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container'
              }`}
            >
              <span
                className={`material-symbols-outlined !text-[clamp(0.88rem,0.8rem+0.22vw,1.08rem)] leading-none ${
                  voiceState.isLocalSpeaking ? 'animate-pulse' : ''
                }`}
                aria-hidden="true"
              >
                {voiceState.status === 'mic-denied'
                  ? 'mic_off'
                  : micActive
                  ? voiceState.isLocalSpeaking
                    ? 'graphic_eq'
                    : 'mic'
                  : 'mic_off'}
              </span>
              <span>
                {voiceState.status === 'mic-denied'
                  ? 'Enable Mic'
                  : micActive
                  ? voiceState.isLocalSpeaking
                    ? 'Speaking'
                    : 'Mic On'
                  : 'Muted'}
              </span>
            </button>
          </div>
        </div>
      </footer>

      {/* Match Start V/S & Random Assigned Color Pop-Up Notice */}
      {showVsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vs-color-modal-title"
          onClick={() => setShowVsModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[clamp(20rem,92vw,26rem)] rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface shadow-2xl border border-light-outline-variant/40 dark:border-dark-outline-variant/40 p-[clamp(1rem,3.5vw,1.5rem)] flex flex-col gap-4"
          >
            <div className="text-center flex flex-col gap-1">
              <span className="font-label text-label-sm uppercase tracking-wider text-light-primary dark:text-dark-primary">
                {formatModeLabel(room.mode)} · Disc Color Draw
              </span>
              <h2
                id="vs-color-modal-title"
                className="font-headline text-[clamp(1.25rem,1.1rem+0.6vw,1.55rem)] font-bold"
              >
                Matchup &amp; Assigned Pieces
              </h2>
            </div>

            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              {/* Your Card */}
              <div className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex flex-col items-center text-center gap-2 border border-light-primary/35 dark:border-dark-primary/35">
                <PlayerAvatar
                  src={myPhoto}
                  name={myName}
                  sizeClass="w-14 h-14"
                  fallbackToStitch
                  className="ring-2 ring-light-primary dark:ring-dark-primary"
                />
                <div className="flex flex-col min-w-0 w-full">
                  <span className="font-label text-label-sm text-light-primary dark:text-dark-primary">
                    YOU
                  </span>
                  <span className="font-title text-title-md truncate">{myName}</span>
                </div>
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container shadow-xs">
                  <span
                    className={`w-4 h-4 rounded-full border-2 shrink-0 ${
                      myColor === 'white'
                        ? 'bg-[#FFFDF8] border-[#B29B7E]'
                        : 'bg-[#1D211F] border-[#585D59]'
                    }`}
                  />
                  <span className="font-label text-label-md font-bold">
                    {myColor === 'white' ? 'White' : 'Black'}
                  </span>
                </div>
                {room.currentTurn === myRole && (
                  <span className="font-label text-[0.72rem] text-light-primary dark:text-dark-primary font-semibold">
                    Breaks First!
                  </span>
                )}
              </div>

              {/* V/S Emblem */}
              <div className="flex flex-col items-center justify-center px-1">
                <span className="w-11 h-11 rounded-full bg-light-secondary text-light-on-secondary font-display font-bold text-base flex items-center justify-center shadow-md">
                  V/S
                </span>
              </div>

              {/* Opponent Card */}
              <div className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex flex-col items-center text-center gap-2 border border-light-secondary/35 dark:border-dark-secondary/35">
                <PlayerAvatar
                  src={oppPhoto}
                  name={oppName}
                  sizeClass="w-14 h-14"
                  fallbackToStitch
                  className="ring-2 ring-light-secondary dark:ring-dark-secondary"
                />
                <div className="flex flex-col min-w-0 w-full">
                  <span className="font-label text-label-sm text-light-secondary dark:text-dark-secondary">
                    OPPONENT
                  </span>
                  <span className="font-title text-title-md truncate">{oppName}</span>
                </div>
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container shadow-xs">
                  <span
                    className={`w-4 h-4 rounded-full border-2 shrink-0 ${
                      oppColor === 'white'
                        ? 'bg-[#FFFDF8] border-[#B29B7E]'
                        : 'bg-[#1D211F] border-[#585D59]'
                    }`}
                  />
                  <span className="font-label text-label-md font-bold">
                    {oppColor === 'white' ? 'White' : 'Black'}
                  </span>
                </div>
                {room.currentTurn === oppRole && (
                  <span className="font-label text-[0.72rem] text-light-secondary dark:text-dark-secondary font-semibold">
                    Breaks First!
                  </span>
                )}
              </div>
            </div>

            <p className="text-center font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {room.mode === 'freestyle'
                ? `Coin toss complete! ${
                    room.currentTurn === myRole ? 'You break first!' : `${oppName} breaks first.`
                  } · Score 120 pts to win.`
                : `You have ${
                    myColor === 'white' ? 'White' : 'Black'
                  } discs. ${
                    room.currentTurn === myRole
                      ? 'You won the toss — break first!'
                      : `${oppName} won the toss and breaks first.`
                  }`}
            </p>

            <button
              type="button"
              onClick={() => setShowVsModal(false)}
              className="w-full py-3 rounded-xl bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container active:scale-[0.98] transition-transform"
            >
              Let&apos;s Play
            </button>
          </div>
        </div>
      )}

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
