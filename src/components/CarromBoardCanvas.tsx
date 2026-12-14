import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  isStrikerPositionValid,
  stepPhysicsFrame,
  type SimBody,
  type TurnResolution,
} from '../engine/carromPhysics';
import {
  BOARD_THEMES,
  createBoardCacheCanvas,
  createDiscSpriteSet,
  drawCarromBoardFrame,
  type DiscSpriteSet,
} from '../engine/carromCanvasRenderer';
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

export const CarromBoardCanvas = memo(function CarromBoardCanvas({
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boardCacheRef = useRef<HTMLCanvasElement | null>(null);
  const spritesRef = useRef<DiscSpriteSet | null>(null);
  const cachedBoardStyleRef = useRef<BoardStyle | null>(null);
  const cachedDiscStyleRef = useRef<DiscStyle | null>(null);
  const drawRafRef = useRef<number | null>(null);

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

  const sliderInputRef = useRef<HTMLInputElement | null>(null);
  const powerReadoutRef = useRef<HTMLSpanElement | null>(null);
  const footerTimerTextRef = useRef<HTMLSpanElement | null>(null);
  const oppTimerBadgeRef = useRef<HTMLSpanElement | null>(null);

  const aimDraftRef = useRef<{
    angleRad: number;
    powerPct: number;
    dragging: boolean;
  }>({ angleRad: 0, powerPct: 0, dragging: false });
  const oppAimRef = useRef<{
    angleRad: number;
    powerPct: number;
    dragging: boolean;
  }>({ angleRad: 0, powerPct: 0, dragging: false });
  const oppActionLabelRef = useRef('');
  const shotSecondsRef = useRef(15);

  const isLocalMatch = room.opponentType === 'local';
  const [autoFlipLocal, setAutoFlipLocal] = useState(true);

  const activeControlRole: PlayerRole = isLocalMatch ? room.currentTurn : myRole;
  const viewerRole: PlayerRole = isLocalMatch
    ? autoFlipLocal
      ? room.currentTurn
      : 'host'
    : myRole;
  const bottomRole: PlayerRole = viewerRole;
  const topRole: PlayerRole = viewerRole === 'host' ? 'guest' : 'host';

  const strikerPosRef = useRef<{ x: number; y: number }>({
    x: CENTER_X,
    y: room.currentTurn === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y,
  });
  const piecesRef = useRef<BoardPiece[]>(room.boardState);
  const isAnimatingRef = useRef(false);

  const CANCEL_PULL_DIST = 20;
  const MAX_PULL_DIST = 140;

  const [renderPieces, setRenderPieces] = useState<BoardPiece[]>(room.boardState);
  const [isAnimating, setIsAnimating] = useState(false);
  const [lowTimeSec, setLowTimeSec] = useState<number | null>(null);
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
  const bottomColor: PlayerColor = bottomRole === 'host' ? hostColor : guestColor;
  const topColor: PlayerColor = topRole === 'host' ? hostColor : guestColor;

  const isMyTurn = room.status === 'playing' && room.currentTurn === myRole;
  const canControlTurn =
    room.status === 'playing' && (isLocalMatch || room.currentTurn === myRole);
  const activeShooter = room.currentTurn;
  const activeShooterName =
    activeShooter === 'host' ? room.hostName : room.guestName;
  const boardStyle: BoardStyle = room.boardStyle || 'classic';
  const discStyle: DiscStyle = room.discStyle || 'wood';
  const theme = BOARD_THEMES[boardStyle] || BOARD_THEMES.classic;
  const flipForGuest = viewerRole === 'guest';

  const dpr = useMemo(
    () => (typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.5) : 1),
    []
  );

  const roomRef = useRef(room);
  roomRef.current = room;
  const onCommitShotRef = useRef(onCommitShot);
  onCommitShotRef.current = onCommitShot;
  const isMyTurnRef = useRef(canControlTurn);
  isMyTurnRef.current = canControlTurn;
  const activeControlRoleRef = useRef(activeControlRole);
  activeControlRoleRef.current = activeControlRole;

  const syncTimerAndOppDom = useCallback(() => {
    const secStr = `0:${String(shotSecondsRef.current).padStart(2, '0')}`;
    if (footerTimerTextRef.current) {
      footerTimerTextRef.current.textContent = secStr;
    }
    if (oppTimerBadgeRef.current) {
      const label = oppActionLabelRef.current;
      oppTimerBadgeRef.current.textContent = label ? `${label} · ${secStr}` : secStr;
    }
  }, []);

  const syncPowerReadoutDom = useCallback(() => {
    const el = powerReadoutRef.current;
    if (!el) return;
    if (isMyTurnRef.current && !isAnimatingRef.current) {
      if (!aimDraftRef.current.dragging) {
        el.textContent = '0%';
      } else if (aimDraftRef.current.powerPct < 8) {
        el.textContent = 'Cancel';
      } else {
        el.textContent = `${Math.round(aimDraftRef.current.powerPct)}%`;
      }
    } else if (!isMyTurnRef.current && !isAnimatingRef.current && oppAimRef.current.dragging) {
      el.textContent = `${Math.round(oppAimRef.current.powerPct)}%`;
    } else {
      el.textContent = '0%';
    }
  }, []);

  const syncSliderDom = useCallback(
    (physX: number) => {
      if (sliderInputRef.current) {
        sliderInputRef.current.value = String(flipForGuest ? BOARD_SIZE - physX : physX);
      }
    },
    [flipForGuest]
  );

  const ensureCanvasCaches = useCallback(() => {
    if (!boardCacheRef.current || cachedBoardStyleRef.current !== boardStyle) {
      boardCacheRef.current = createBoardCacheCanvas(boardStyle, dpr);
      cachedBoardStyleRef.current = boardStyle;
    }
    if (!spritesRef.current || cachedDiscStyleRef.current !== discStyle) {
      spritesRef.current = createDiscSpriteSet(discStyle, dpr);
      cachedDiscStyleRef.current = discStyle;
    }
  }, [boardStyle, discStyle, dpr]);

  const drawCurrentFrame = useCallback(() => {
    if (isAnimatingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ensureCanvasCaches();
    const boardCache = boardCacheRef.current;
    const sprites = spritesRef.current;
    if (!boardCache || !sprites) return;

    const myTurnActive = isMyTurnRef.current;
    const aim = myTurnActive
      ? {
          dragging: aimDraftRef.current.dragging,
          angleRad: aimDraftRef.current.angleRad,
          powerPct: aimDraftRef.current.powerPct,
          isOpponent: false,
        }
      : oppAimRef.current.dragging
      ? {
          dragging: true,
          angleRad: oppAimRef.current.angleRad,
          powerPct: oppAimRef.current.powerPct,
          isOpponent: true,
        }
      : { dragging: false, angleRad: 0, powerPct: 0, isOpponent: false };

    drawCarromBoardFrame({
      ctx,
      dpr,
      boardCache,
      sprites,
      theme,
      pieces: piecesRef.current,
      striker: strikerPosRef.current,
      showStrikerHalo: myTurnActive,
      aim,
      flipForGuest,
      cancelPullDist: CANCEL_PULL_DIST,
    });
  }, [dpr, ensureCanvasCaches, flipForGuest, theme]);

  const scheduleDraw = useCallback(() => {
    if (drawRafRef.current !== null || isAnimatingRef.current) return;
    drawRafRef.current = requestAnimationFrame(() => {
      drawRafRef.current = null;
      drawCurrentFrame();
    });
  }, [drawCurrentFrame]);

  // Keep canvas painted on mount & theme/turn changes
  useEffect(() => {
    syncTimerAndOppDom();
    syncPowerReadoutDom();
    drawCurrentFrame();
  }, [
    drawCurrentFrame,
    canControlTurn,
    flipForGuest,
    isAnimating,
    syncPowerReadoutDom,
    syncTimerAndOppDom,
  ]);

  // Sync board pieces and reset striker when room turn/state updates
  useEffect(() => {
    if (
      waitingServerTurnRef.current !== null &&
      room.turnCount !== waitingServerTurnRef.current
    ) {
      waitingServerTurnRef.current = null;
    }

    if (!isAnimating && waitingServerTurnRef.current === null) {
      piecesRef.current = room.boardState;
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
      syncSliderDom(validX);
      shotSecondsRef.current = 15;
      setLowTimeSec(null);
      oppAimRef.current = { angleRad: 0, powerPct: 0, dragging: false };
      oppActionLabelRef.current = '';
      syncTimerAndOppDom();
      syncPowerReadoutDom();
      scheduleDraw();
    }
  }, [
    room.boardState,
    room.currentTurn,
    room.turnCount,
    isAnimating,
    scheduleDraw,
    syncPowerReadoutDom,
    syncSliderDom,
    syncTimerAndOppDom,
  ]);

  // Persist user's assigned color on turn 0 so every New Game changes color, and show V/S pop-up
  useEffect(() => {
    if (room.status === 'playing' && room.turnCount === 0) {
      saveLastAssignedColor(myUid, myRole === 'host' ? hostColor : guestColor);
      if (!shownVsTurnZeroRef.current) {
        shownVsTurnZeroRef.current = true;
        setShowVsModal(true);
        soundFX.playCheer();
      }
    } else {
      shownVsTurnZeroRef.current = false;
    }
  }, [room.status, room.turnCount, myUid, myRole, hostColor, guestColor]);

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

    const myTurnNow = isLocalMatch ? true : room.currentTurn === myRole;
    const activeName =
      room.currentTurn === 'host' ? room.hostName : room.guestName;
    const activeColor = room.currentTurn === 'host' ? hostColor : guestColor;
    const noticeId = Date.now();
    setTurnNotice({
      id: noticeId,
      text: isLocalMatch
        ? `${activeName}'s Turn! (${activeColor === 'white' ? 'White' : 'Black'} pieces)`
        : myTurnNow
        ? `Your Turn! (${(myRole === 'host' ? hostColor : guestColor) === 'white' ? 'White' : 'Black'} pieces)`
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
    isLocalMatch,
    myRole,
    hostColor,
    guestColor,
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
      fromMe: !isLocalMatch && latest.senderUid === myUid,
    });
    soundFX.playCheer();
    const timer = window.setTimeout(() => {
      setFloatingEmoji((curr) => (curr?.id === fid ? null : curr));
    }, 2400);
    return () => clearTimeout(timer);
  }, [cheers[0]?.id, cheers[0]?.message, isLocalMatch, myUid]);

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

  // Zero-rerender fixed-timestep interpolated canvas physics loop for buttery-smooth 60/120fps gameplay
  const launchPhysicsShot = useCallback(
    (
      shooterRole: PlayerRole,
      sx: number,
      sy: number,
      vx: number,
      vy: number,
      commitResult = true
    ) => {
      if (isAnimatingRef.current || (commitResult && committingRef.current)) return;
      const speed = Math.hypot(vx, vy);
      if (speed < 0.8) return;

      const currentRoom = roomRef.current;
      const bodies = createSimBodies(currentRoom.boardState, sx, sy, vx, vy);
      simBodiesRef.current = bodies;
      oppAimRef.current = { angleRad: 0, powerPct: 0, dragging: false };
      if (!commitResult) {
        oppActionLabelRef.current = 'Shot in play';
        syncTimerAndOppDom();
      }

      if (drawRafRef.current !== null) {
        cancelAnimationFrame(drawRafRef.current);
        drawRafRef.current = null;
      }

      isAnimatingRef.current = true;
      setIsAnimating(true);
      syncPowerReadoutDom();
      soundFX.playStrike(Math.min(1, speed / 24));
      ensureCanvasCaches();

      const turnAtLaunch = currentRoom.turnCount;
      const FIXED_STEP_MS = 1000 / 60;
      let lastTime = performance.now();
      let accumulator = 0;
      const prevPos = bodies.map((b) => ({ x: b.x, y: b.y }));
      let stillMoving = true;

      // Pre-allocate draw arrays once per shot so every frame produces zero GC pressure
      const pieceIndices: number[] = [];
      let strikerIndex = -1;
      for (let i = 0; i < bodies.length; i++) {
        if (bodies[i].id === 'striker') strikerIndex = i;
        else pieceIndices.push(i);
      }
      const drawPieces = pieceIndices.map((idx) => ({
        type: bodies[idx].type as BoardPiece['type'],
        x: bodies[idx].x,
        y: bodies[idx].y,
        pocketed: bodies[idx].pocketed,
      }));
      const drawStriker = {
        x: strikerIndex >= 0 ? bodies[strikerIndex].x : sx,
        y: strikerIndex >= 0 ? bodies[strikerIndex].y : sy,
        pocketed: false,
      };
      const noAim = { dragging: false, angleRad: 0, powerPct: 0, isOpponent: false };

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

        for (let k = 0; k < pieceIndices.length; k++) {
          const idx = pieceIndices[k];
          const b = currentBodies[idx];
          drawPieces[k].x = prevPos[idx].x + (b.x - prevPos[idx].x) * alpha;
          drawPieces[k].y = prevPos[idx].y + (b.y - prevPos[idx].y) * alpha;
          drawPieces[k].pocketed = b.pocketed;
        }
        if (strikerIndex >= 0) {
          const sb = currentBodies[strikerIndex];
          drawStriker.x = prevPos[strikerIndex].x + (sb.x - prevPos[strikerIndex].x) * alpha;
          drawStriker.y = prevPos[strikerIndex].y + (sb.y - prevPos[strikerIndex].y) * alpha;
          drawStriker.pocketed = sb.pocketed;
        }

        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        const boardCache = boardCacheRef.current;
        const sprites = spritesRef.current;
        if (ctx && boardCache && sprites) {
          drawCarromBoardFrame({
            ctx,
            dpr,
            boardCache,
            sprites,
            theme,
            pieces: drawPieces,
            striker: drawStriker,
            showStrikerHalo: false,
            aim: noAim,
            flipForGuest,
            cancelPullDist: CANCEL_PULL_DIST,
          });
        }

        if (stillMoving) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
          simBodiesRef.current = null;
          isAnimatingRef.current = false;

          if (strikerIndex >= 0) {
            const sb = currentBodies[strikerIndex];
            strikerPosRef.current = { x: sb.x, y: sb.y };
            syncSliderDom(sb.x);
          }

          const finalPieces: BoardPiece[] = pieceIndices.map((idx) => {
            const b = currentBodies[idx];
            return {
              id: b.id,
              type: b.type as BoardPiece['type'],
              x: b.x,
              y: b.y,
              pocketed: b.pocketed,
            };
          });
          piecesRef.current = finalPieces;
          setRenderPieces(finalPieces);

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

          const latestRoom = roomRef.current;
          const resolution = evaluateTurnOutcome({
            shooter: shooterRole,
            hostColor,
            hostName: latestRoom.hostName,
            guestName: latestRoom.guestName,
            prevPieces: latestRoom.boardState,
            afterBodies: currentBodies,
            prevQueenStatus: latestRoom.queenStatus,
            mode: latestRoom.mode,
            prevHostScore: latestRoom.hostScore,
            prevGuestScore: latestRoom.guestScore,
          });

          setIsAnimating(false);
          committingRef.current = true;
          onCommitShotRef.current(resolution).finally(() => {
            committingRef.current = false;
          });
        }
      };

      animFrameRef.current = requestAnimationFrame(step);
    },
    [
      dpr,
      ensureCanvasCaches,
      flipForGuest,
      hostColor,
      syncPowerReadoutDom,
      syncSliderDom,
      syncTimerAndOppDom,
      theme,
    ]
  );

  const launchPhysicsShotRef = useRef(launchPhysicsShot);
  launchPhysicsShotRef.current = launchPhysicsShot;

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
      if (drawRafRef.current !== null) cancelAnimationFrame(drawRafRef.current);
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
      if (aiTimeoutRef.current !== null) clearTimeout(aiTimeoutRef.current);
      if (aiAimTimeoutRef.current !== null) clearTimeout(aiAimTimeoutRef.current);
      if (pendingLiveTimerRef.current !== null) clearTimeout(pendingLiveTimerRef.current);
    };
  }, []);

  // Real-time PvP listener for opponent's striker sliding, aiming arrow, and shot trigger
  // Stays continuously subscribed across turns without teardown/resubscribe churn
  useEffect(() => {
    if (room.opponentType !== 'pvp' || room.status !== 'playing') return;

    const remoteOppRole: PlayerRole = myRole === 'host' ? 'guest' : 'host';
    const unsub = onSnapshot(
      doc(db, 'rooms', room.roomCode, 'live', 'turn'),
      (snap) => {
        if (!snap.exists()) return;
        const live = snap.data() as RoomLiveTurn;
        shotSeqRef.current = Math.max(shotSeqRef.current, live.shotSeq || 0);

        const currentRoom = roomRef.current;
        if (currentRoom.currentTurn !== remoteOppRole || live.actorRole !== remoteOppRole) return;

        // Check for live shot launch trigger
        if (
          live.shotSeq > lastPlayedOppSeqRef.current &&
          live.shotTurnCount === currentRoom.turnCount &&
          !isAnimatingRef.current &&
          Math.hypot(live.shotVx, live.shotVy) >= 0.8
        ) {
          lastPlayedOppSeqRef.current = live.shotSeq;
          strikerPosRef.current = { x: live.shotStrikerX, y: live.shotStrikerY };
          syncSliderDom(live.shotStrikerX);
          launchPhysicsShotRef.current(
            remoteOppRole,
            live.shotStrikerX,
            live.shotStrikerY,
            live.shotVx,
            live.shotVy,
            false
          );
          return;
        }

        if (
          live.turnCount === currentRoom.turnCount &&
          !isAnimatingRef.current &&
          waitingServerTurnRef.current === null
        ) {
          const oppBaselineY = remoteOppRole === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y;
          strikerPosRef.current = { x: live.strikerX, y: oppBaselineY };
          syncSliderDom(live.strikerX);
          const viewAngle = flipForGuest
            ? normalizeAngle(live.aimAngleRad - Math.PI)
            : live.aimAngleRad;
          oppAimRef.current = {
            angleRad: viewAngle,
            powerPct: live.aimPowerPct,
            dragging: live.isAiming,
          };
          oppActionLabelRef.current =
            live.isAiming && live.aimPowerPct >= 8
              ? `Aiming · ${live.aimPowerPct}%`
              : 'Positioning striker';
          syncTimerAndOppDom();
          syncPowerReadoutDom();
          scheduleDraw();
        }
      },
      () => {}
    );

    return unsub;
  }, [
    flipForGuest,
    myRole,
    room.opponentType,
    room.roomCode,
    room.status,
    scheduleDraw,
    syncPowerReadoutDom,
    syncSliderDom,
    syncTimerAndOppDom,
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
        const currentRoom = roomRef.current;
        const shot = computeAiShot(
          currentRoom.boardState,
          currentRoom.queenStatus,
          currentRoom.mode,
          guestColor
        );
        strikerPosRef.current = { x: shot.strikerX, y: shot.strikerY };
        syncSliderDom(shot.strikerX);
        const speed = Math.hypot(shot.vx, shot.vy);
        const powerPct = Math.min(100, Math.max(22, Math.round((speed / 25) * 100)));
        const physAngle = Math.atan2(shot.vx, -shot.vy);
        const viewAngle = flipForGuest
          ? normalizeAngle(physAngle - Math.PI)
          : physAngle;
        oppAimRef.current = { angleRad: viewAngle, powerPct, dragging: true };
        oppActionLabelRef.current = `Aiming · ${powerPct}%`;
        syncTimerAndOppDom();
        syncPowerReadoutDom();
        scheduleDraw();

        aiAimTimeoutRef.current = window.setTimeout(() => {
          oppAimRef.current = { angleRad: 0, powerPct: 0, dragging: false };
          launchPhysicsShotRef.current(
            'guest',
            shot.strikerX,
            shot.strikerY,
            shot.vx,
            shot.vy,
            true
          );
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
    isAnimating,
    scheduleDraw,
    syncPowerReadoutDom,
    syncSliderDom,
    syncTimerAndOppDom,
  ]);

  // Play crisp audio/haptic tick when shot time is running low (<= 5s)
  useEffect(() => {
    if (room.status !== 'playing' || isAnimating || showVsModal) return;
    if (lowTimeSec !== null && lowTimeSec >= 1 && lowTimeSec <= 5) {
      if (canControlTurn || lowTimeSec <= 3) {
        soundFX.playCountdownTick(canControlTurn && lowTimeSec <= 2);
      }
    }
  }, [lowTimeSec, room.status, isAnimating, showVsModal, canControlTurn]);

  // 15-second shot countdown timer (updates DOM directly for 15..6s; zero React re-renders!)
  useEffect(() => {
    if (room.status !== 'playing' || isAnimating || showVsModal) return;
    const id = window.setInterval(() => {
      const prev = shotSecondsRef.current;
      if (prev <= 1) {
        shotSecondsRef.current = 15;
        setLowTimeSec(null);
        syncTimerAndOppDom();

        if (isMyTurnRef.current && !committingRef.current) {
          soundFX.playFoul();
          const currentRoom = roomRef.current;
          const shooter = activeControlRoleRef.current;
          const sPos = strikerPosRef.current;
          const simBodies = createSimBodies(
            currentRoom.boardState,
            sPos.x,
            sPos.y,
            0,
            0
          );
          const resolution = evaluateTurnOutcome({
            shooter,
            hostColor,
            hostName: currentRoom.hostName,
            guestName: currentRoom.guestName,
            prevPieces: currentRoom.boardState,
            afterBodies: simBodies,
            prevQueenStatus: currentRoom.queenStatus,
            mode: currentRoom.mode,
            prevHostScore: currentRoom.hostScore,
            prevGuestScore: currentRoom.guestScore,
          });
          resolution.summary = `${
            shooter === 'host' ? currentRoom.hostName : currentRoom.guestName
          } timed out — turn passes`;
          committingRef.current = true;
          onCommitShotRef.current(resolution).finally(() => {
            committingRef.current = false;
          });
        }
        return;
      }

      const next = prev - 1;
      shotSecondsRef.current = next;
      syncTimerAndOppDom();
      if (next <= 5) {
        setLowTimeSec(next);
      } else {
        setLowTimeSec((curr) => (curr === null ? null : null));
      }
    }, 1000);
    return () => clearInterval(id);
  }, [room.status, isAnimating, showVsModal, hostColor, syncTimerAndOppDom]);

  useEffect(() => {
    if (!canControlTurn || isAnimating) {
      if (aimDraftRef.current.dragging) {
        aimDraftRef.current = { angleRad: 0, powerPct: 0, dragging: false };
      }
      syncPowerReadoutDom();
      scheduleDraw();
    }
  }, [canControlTurn, isAnimating, scheduleDraw, syncPowerReadoutDom]);

  const getCanvasViewPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: CENTER_X, y: CENTER_Y };
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: CENTER_X, y: CENTER_Y };
    return {
      x: ((clientX - rect.left) / rect.width) * BOARD_SIZE,
      y: ((clientY - rect.top) / rect.height) * BOARD_SIZE,
    };
  };

  const handleSliderChange = (nextViewX: number) => {
    if (!isMyTurnRef.current || isAnimatingRef.current) return;
    const baselineY =
      activeControlRoleRef.current === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y;
    const physX = flipForGuest ? BOARD_SIZE - nextViewX : nextViewX;
    const validPhysX = findNearestValidStrikerX(
      physX,
      baselineY,
      roomRef.current.boardState
    );
    strikerPosRef.current = { x: validPhysX, y: baselineY };
    syncSliderDom(validPhysX);
    scheduleDraw();
    queueLiveTurnBroadcast({
      strikerX: validPhysX,
      physAngleRad: 0,
      aimPowerPct: 0,
      isAiming: false,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isMyTurnRef.current || isAnimatingRef.current) return;
    const viewPt = getCanvasViewPoint(e.clientX, e.clientY);
    const sPos = strikerPosRef.current;
    const sv = toView(sPos.x, sPos.y);
    const dist = Math.hypot(viewPt.x - sv.x, viewPt.y - sv.y);

    if (dist <= 85) {
      e.currentTarget.setPointerCapture(e.pointerId);
      aimDraftRef.current = { angleRad: 0, powerPct: 0, dragging: true };
      syncPowerReadoutDom();
      scheduleDraw();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!aimDraftRef.current.dragging || !isMyTurnRef.current || isAnimatingRef.current) {
      return;
    }
    const viewPt = getCanvasViewPoint(e.clientX, e.clientY);
    const sPos = strikerPosRef.current;
    const sv = toView(sPos.x, sPos.y);

    const dx = sv.x - viewPt.x;
    const dy = sv.y - viewPt.y;
    const pullDist = Math.hypot(dx, dy);

    if (pullDist < CANCEL_PULL_DIST) {
      // Pressure released back onto the striker -> cancel aim without moving/shooting
      aimDraftRef.current.powerPct = 0;
      syncPowerReadoutDom();
      scheduleDraw();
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
      syncPowerReadoutDom();
      scheduleDraw();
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
    syncPowerReadoutDom();
    scheduleDraw();

    const sPos = strikerPosRef.current;
    // If pull pressure was released back into the cancel ring, do not move or shoot;
    // the player can pull back again and release to shoot.
    if (armedPower < 8 || !isMyTurnRef.current || isAnimatingRef.current) {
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

    const currentRoom = roomRef.current;
    const shooter = activeControlRoleRef.current;
    const powerFrac = Math.min(1, Math.max(0.08, armedPower / 100));
    const baselineY = shooter === 'host' ? BASELINE_HOST_Y : BASELINE_GUEST_Y;
    const finalStrikerX = isStrikerPositionValid(
      sPos.x,
      baselineY,
      currentRoom.boardState
    )
      ? sPos.x
      : findNearestValidStrikerX(sPos.x, baselineY, currentRoom.boardState);
    if (finalStrikerX !== sPos.x) {
      strikerPosRef.current = { x: finalStrikerX, y: baselineY };
      syncSliderDom(finalStrikerX);
    }

    const speed = 3.2 + Math.pow(powerFrac, 1.25) * 23.5;
    const viewVx = Math.sin(shotAngle) * speed;
    const viewVy = -Math.cos(shotAngle) * speed;

    const physVx = flipForGuest ? -viewVx : viewVx;
    const physVy = flipForGuest ? -viewVy : viewVy;
    const physAngleRad = flipForGuest
      ? normalizeAngle(shotAngle + Math.PI)
      : shotAngle;

    if (currentRoom.opponentType === 'pvp') {
      const nextSeq = shotSeqRef.current + 1;
      shotSeqRef.current = nextSeq;
      publishLiveTurnState(currentRoom.roomCode, {
        actorUid: myUid,
        actorRole: myRole,
        turnCount: currentRoom.turnCount,
        strikerX: finalStrikerX,
        aimAngleRad: physAngleRad,
        aimPowerPct: 0,
        isAiming: false,
        shotSeq: nextSeq,
        shotVx: physVx,
        shotVy: physVy,
        shotStrikerX: finalStrikerX,
        shotStrikerY: baselineY,
        shotTurnCount: currentRoom.turnCount,
      });
    }

    launchPhysicsShot(shooter, finalStrikerX, baselineY, physVx, physVy, true);
  };

  const handlePointerCancel = () => {
    aimDraftRef.current = { angleRad: 0, powerPct: 0, dragging: false };
    syncPowerReadoutDom();
    scheduleDraw();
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

  // Player HUD metadata (top/bottom follow viewerRole so Pass & Play flips naturally)
  const topName = topRole === 'host' ? room.hostName : room.guestName;
  const topPhoto =
    topRole === 'host'
      ? room.hostPhoto || STITCH_AVATAR_URL
      : room.guestPhoto || (isLocalMatch ? STITCH_AVATAR_URL : STITCH_TARA_AVATAR_URL);
  const topScore = topRole === 'host' ? room.hostScore : room.guestScore;

  const bottomName = bottomRole === 'host' ? room.hostName : room.guestName;
  const bottomPhoto =
    bottomRole === 'host'
      ? room.hostPhoto || STITCH_AVATAR_URL
      : room.guestPhoto || (isLocalMatch ? STITCH_AVATAR_URL : STITCH_TARA_AVATAR_URL);
  const bottomScore = bottomRole === 'host' ? room.hostScore : room.guestScore;

  const whiteLeft = renderPieces.filter((p) => p.type === 'white' && !p.pocketed).length;
  const blackLeft = renderPieces.filter((p) => p.type === 'black' && !p.pocketed).length;
  const bottomLeft = bottomColor === 'white' ? whiteLeft : blackLeft;
  const topLeft = topColor === 'white' ? whiteLeft : blackLeft;
  const bottomSideLabel =
    room.mode === 'freestyle'
      ? `Freestyle · ${bottomColor === 'white' ? 'White' : 'Black'} · 120 pt goal`
      : `${bottomColor === 'white' ? 'White' : 'Black'} pieces · ${bottomLeft} left`;
  const topSideLabel =
    room.mode === 'freestyle'
      ? `Freestyle · ${whiteLeft + blackLeft} discs left`
      : `${topColor === 'white' ? 'White' : 'Black'} pieces · ${topLeft} left`;

  const isTimeLow = room.status === 'playing' && !isAnimating && lowTimeSec !== null;
  const oppVoiceOn =
    !isLocalMatch &&
    (room.opponentType === 'bot' ? room.voiceLive : voiceState.remoteMicActive);
  const oppVoiceSpeaking =
    !isLocalMatch && room.opponentType === 'pvp' && voiceState.isRemoteSpeaking;

  return (
    <div className="h-[100dvh] max-h-[100dvh] overflow-hidden overscroll-none touch-none stitch-shell-board bg-light-surface dark:bg-dark-surface px-[clamp(0.4rem,1.6vw,0.85rem)] py-[clamp(0.28rem,0.8svh,0.65rem)] flex flex-col justify-between gap-[clamp(0.2rem,0.6svh,0.42rem)]">
      {/* Top Room Bar & Top Player HUD */}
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
              {isLocalMatch ? 'group' : room.isPrivate ? 'lock' : 'public'}
            </span>
            <span className="font-mono text-label-lg text-light-on-surface dark:text-dark-on-surface tabular-nums truncate">
              {isLocalMatch ? '2P OFFLINE' : room.roomCode}
            </span>
            <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
              · {formatModeLabel(room.mode)}
            </span>
          </button>

          {isLocalMatch ? (
            <button
              type="button"
              onClick={() => setAutoFlipLocal((prev) => !prev)}
              aria-label={
                autoFlipLocal
                  ? 'Pass phone auto-flip enabled. Tap to lock tabletop view.'
                  : 'Tabletop view locked. Tap to auto-flip board each turn.'
              }
              title={
                autoFlipLocal
                  ? 'Pass Phone Flip On (tap for Tabletop Lock)'
                  : 'Tabletop Lock (tap for Pass Phone Flip)'
              }
              className={`inline-flex items-center gap-1 px-2.5 h-[clamp(1.9rem,1.7rem+0.6vw,2.4rem)] rounded-full font-label text-[clamp(0.7rem,0.65rem+0.18vw,0.8rem)] transition-colors shrink-0 ${
                autoFlipLocal
                  ? 'bg-light-primary/15 dark:bg-dark-primary/20 text-light-primary dark:text-dark-primary'
                  : 'bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high'
              }`}
            >
              <span
                className="material-symbols-outlined text-[clamp(0.95rem,0.85rem+0.3vw,1.12rem)]"
                aria-hidden="true"
              >
                {autoFlipLocal ? 'screen_rotation' : 'stay_current_portrait'}
              </span>
              <span>{autoFlipLocal ? 'Flip' : 'Fixed'}</span>
            </button>
          ) : (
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
          )}
        </div>

        {/* Top Player Card (Opponent in online, Waiting/Top-seat Player in Same-Phone 2P) */}
        <div
          className={`rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container px-[clamp(0.6rem,2vw,0.95rem)] py-[clamp(0.32rem,0.8svh,0.52rem)] shadow-sm flex items-center justify-between gap-[clamp(0.4rem,1.4vw,0.65rem)] transition-all duration-state-change ease-state-change ${
            activeShooter === topRole ? 'ring-2 ring-light-secondary dark:ring-dark-secondary' : ''
          }`}
        >
          <div className="flex items-center gap-[clamp(0.45rem,1.5vw,0.65rem)] min-w-0">
            <div className="relative shrink-0">
              <PlayerAvatar
                src={topPhoto}
                name={topName}
                sizeClass="w-[clamp(2.1rem,1.9rem+0.8vw,2.6rem)] h-[clamp(2.1rem,1.9rem+0.8vw,2.6rem)]"
                fallbackToStitch
                className="ring-2 ring-light-secondary dark:ring-dark-secondary"
              />
              {!isLocalMatch && (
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
              )}
            </div>
            <div className="flex flex-col min-w-0 leading-snug gap-[1px]">
              <div className="flex items-center gap-[clamp(0.25rem,0.9vw,0.4rem)]">
                <span
                  className={`shrink-0 w-3 h-3 rounded-full border ${
                    topColor === 'white'
                      ? 'bg-[#FFFDF8] border-[#B29B7E]'
                      : 'bg-[#1D211F] border-[#585D59]'
                  }`}
                  title={topColor === 'white' ? 'White pieces' : 'Black pieces'}
                />
                {isLocalMatch && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-light-secondary/15 text-light-secondary dark:text-dark-secondary font-label text-[clamp(0.62rem,0.58rem+0.14vw,0.72rem)] leading-none">
                    {topRole === 'host' ? 'P1' : 'P2'}
                  </span>
                )}
                <span className="font-title text-[clamp(0.9rem,0.84rem+0.28vw,1.06rem)] text-light-on-surface dark:text-dark-on-surface truncate">
                  {topName}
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
                ) : !isLocalMatch && voiceState.status === 'connecting' && room.opponentType === 'pvp' ? (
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
                {activeShooter === topRole && (
                  <span
                    ref={oppTimerBadgeRef}
                    className="shrink-0 px-2 py-0.5 rounded-full bg-light-secondary/15 text-light-secondary dark:text-dark-secondary font-mono text-[clamp(0.68rem,0.63rem+0.18vw,0.78rem)] leading-none tabular-nums"
                  />
                )}
              </div>
              <span className="font-body text-[clamp(0.76rem,0.71rem+0.2vw,0.88rem)] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {topSideLabel}
              </span>
            </div>
          </div>

          <div className="shrink-0 flex flex-col items-center justify-center px-2.5 py-1 rounded-lg bg-light-secondary/10 dark:bg-dark-secondary/15 border border-light-secondary/25 dark:border-dark-secondary/25 leading-none min-w-[3.1rem]">
            <span className="font-headline text-[clamp(1.15rem,1.02rem+0.38vw,1.42rem)] font-bold text-light-secondary dark:text-dark-secondary tabular-nums">
              {topScore}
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
            {isTimeLow && lowTimeSec !== null && (
              <div
                className={`px-3 py-1 rounded-full shadow-lg font-label text-[clamp(0.78rem,0.72rem+0.25vw,0.92rem)] font-bold flex items-center gap-1.5 animate-pulse ${
                  canControlTurn
                    ? 'bg-light-error text-white'
                    : 'bg-warning text-white'
                }`}
              >
                <span className="material-symbols-outlined !text-[1rem]" aria-hidden="true">
                  alarm
                </span>
                <span>
                  {isLocalMatch
                    ? `${activeShooterName}'s time ending! 0:${String(lowTimeSec).padStart(2, '0')}`
                    : isMyTurn
                    ? `Time ending! 0:${String(lowTimeSec).padStart(2, '0')} — Shoot now!`
                    : `${topName}'s time ending · 0:${String(lowTimeSec).padStart(2, '0')}`}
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
            <canvas
              ref={canvasRef}
              width={Math.round(BOARD_SIZE * dpr)}
              height={Math.round(BOARD_SIZE * dpr)}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              className={`w-full h-full block touch-none select-none ${
                canControlTurn && !isAnimating ? 'cursor-grab active:cursor-grabbing' : ''
              }`}
              role="img"
              aria-label="Interactive 2-player Carrom board with discs and draggable striker"
            />
          </div>
        </div>

        {/* Striker Position Rail + Power Readout */}
        <div className="w-full rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low px-[clamp(0.55rem,2vw,0.9rem)] py-[clamp(0.22rem,0.55svh,0.4rem)] flex items-center gap-gutter-sm">
          <span className="font-label text-[clamp(0.74rem,0.69rem+0.2vw,0.88rem)] text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
            {isLocalMatch ? `Slide (${activeShooterName})` : isMyTurn ? 'Slide' : topName}
          </span>
          <input
            ref={sliderInputRef}
            type="range"
            min={BASELINE_X_MIN}
            max={BASELINE_X_MAX}
            defaultValue={CENTER_X}
            disabled={!canControlTurn || isAnimating}
            onChange={(e) => handleSliderChange(Number(e.target.value))}
            aria-label="Position striker along baseline"
            className="w-full touch-pan-x accent-light-primary cursor-pointer disabled:opacity-50"
          />
          <span
            ref={powerReadoutRef}
            className="font-mono text-[clamp(0.8rem,0.75rem+0.22vw,0.95rem)] text-light-primary dark:text-dark-primary tabular-nums w-14 text-right shrink-0 font-semibold"
          />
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
            <span
              ref={footerTimerTextRef}
              className="text-[clamp(0.76rem,0.71rem+0.2vw,0.88rem)] font-bold tabular-nums"
            />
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

        {/* Bottom Player & Live Mic / Pass-Phone Indicator */}
        <div
          className={`rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container px-[clamp(0.6rem,2vw,0.95rem)] py-[clamp(0.32rem,0.8svh,0.52rem)] shadow-sm flex items-center justify-between gap-[clamp(0.4rem,1.4vw,0.65rem)] transition-all duration-state-change ease-state-change ${
            activeShooter === bottomRole ? 'ring-2 ring-light-primary dark:ring-dark-primary' : ''
          }`}
        >
          <div className="flex items-center gap-[clamp(0.45rem,1.5vw,0.65rem)] min-w-0">
            <PlayerAvatar
              src={bottomPhoto}
              name={bottomName}
              sizeClass="w-[clamp(2.1rem,1.9rem+0.8vw,2.6rem)] h-[clamp(2.1rem,1.9rem+0.8vw,2.6rem)]"
              fallbackToStitch
              className="ring-2 ring-light-primary dark:ring-dark-primary"
            />
            <div className="flex flex-col min-w-0 leading-snug gap-[1px]">
              <div className="flex items-center gap-[clamp(0.25rem,0.9vw,0.4rem)]">
                <span
                  className={`shrink-0 w-3 h-3 rounded-full border ${
                    bottomColor === 'white'
                      ? 'bg-[#FFFDF8] border-[#B29B7E]'
                      : 'bg-[#1D211F] border-[#585D59]'
                  }`}
                  title={bottomColor === 'white' ? 'White pieces' : 'Black pieces'}
                />
                {isLocalMatch && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-[clamp(0.62rem,0.58rem+0.14vw,0.72rem)] leading-none">
                    {bottomRole === 'host' ? 'P1' : 'P2'}
                  </span>
                )}
                <span className="font-title text-[clamp(0.9rem,0.84rem+0.28vw,1.06rem)] text-light-on-surface dark:text-dark-on-surface truncate">
                  {isLocalMatch ? bottomName : `You (${bottomName})`}
                </span>
                {activeShooter === bottomRole && (
                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-[clamp(0.68rem,0.63rem+0.18vw,0.78rem)] leading-none">
                    {isLocalMatch ? 'Turn' : 'Your Turn'}
                  </span>
                )}
              </div>
              <span className="font-body text-[clamp(0.76rem,0.71rem+0.2vw,0.88rem)] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {bottomSideLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-[clamp(0.35rem,1.2vw,0.55rem)] shrink-0">
            <div className="flex flex-col items-center justify-center px-2.5 py-1 rounded-lg bg-light-primary/10 dark:bg-dark-primary/15 border border-light-primary/25 dark:border-dark-primary/25 leading-none min-w-[3.1rem]">
              <span className="font-headline text-[clamp(1.15rem,1.02rem+0.38vw,1.42rem)] font-bold text-light-primary dark:text-dark-primary tabular-nums">
                {bottomScore}
              </span>
              <span className="font-label text-[clamp(0.62rem,0.58rem+0.14vw,0.72rem)] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                pts
              </span>
            </div>

            {isLocalMatch ? (
              <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-[clamp(0.25rem,0.65svh,0.42rem)] rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-[clamp(0.72rem,0.68rem+0.18vw,0.84rem)]">
                <span className="material-symbols-outlined !text-[clamp(0.86rem,0.8rem+0.2vw,1.02rem)] leading-none" aria-hidden="true">
                  phonelink_ring
                </span>
                <span>Same Phone</span>
              </span>
            ) : (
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
            )}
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
                {formatModeLabel(room.mode)} · {isLocalMatch ? 'Same-Phone 2P' : 'Disc Color Draw'}
              </span>
              <h2
                id="vs-color-modal-title"
                className="font-headline text-[clamp(1.25rem,1.1rem+0.6vw,1.55rem)] font-bold"
              >
                Matchup &amp; Assigned Pieces
              </h2>
            </div>

            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              {/* Left Card (Bottom player / Player 1) */}
              <div className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex flex-col items-center text-center gap-2 border border-light-primary/35 dark:border-dark-primary/35">
                <PlayerAvatar
                  src={isLocalMatch ? room.hostPhoto || STITCH_AVATAR_URL : bottomPhoto}
                  name={isLocalMatch ? room.hostName : bottomName}
                  sizeClass="w-14 h-14"
                  fallbackToStitch
                  className="ring-2 ring-light-primary dark:ring-dark-primary"
                />
                <div className="flex flex-col min-w-0 w-full">
                  <span className="font-label text-label-sm text-light-primary dark:text-dark-primary">
                    {isLocalMatch ? 'PLAYER 1' : 'YOU'}
                  </span>
                  <span className="font-title text-title-md truncate">
                    {isLocalMatch ? room.hostName : bottomName}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container shadow-xs">
                  <span
                    className={`w-4 h-4 rounded-full border-2 shrink-0 ${
                      (isLocalMatch ? hostColor : bottomColor) === 'white'
                        ? 'bg-[#FFFDF8] border-[#B29B7E]'
                        : 'bg-[#1D211F] border-[#585D59]'
                    }`}
                  />
                  <span className="font-label text-label-md font-bold">
                    {(isLocalMatch ? hostColor : bottomColor) === 'white' ? 'White' : 'Black'}
                  </span>
                </div>
                {(isLocalMatch ? room.currentTurn === 'host' : room.currentTurn === bottomRole) && (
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

              {/* Right Card (Top player / Player 2) */}
              <div className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex flex-col items-center text-center gap-2 border border-light-secondary/35 dark:border-dark-secondary/35">
                <PlayerAvatar
                  src={isLocalMatch ? room.guestPhoto || STITCH_AVATAR_URL : topPhoto}
                  name={isLocalMatch ? room.guestName : topName}
                  sizeClass="w-14 h-14"
                  fallbackToStitch
                  className="ring-2 ring-light-secondary dark:ring-dark-secondary"
                />
                <div className="flex flex-col min-w-0 w-full">
                  <span className="font-label text-label-sm text-light-secondary dark:text-dark-secondary">
                    {isLocalMatch ? 'PLAYER 2' : 'OPPONENT'}
                  </span>
                  <span className="font-title text-title-md truncate">
                    {isLocalMatch ? room.guestName : topName}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container shadow-xs">
                  <span
                    className={`w-4 h-4 rounded-full border-2 shrink-0 ${
                      (isLocalMatch ? guestColor : topColor) === 'white'
                        ? 'bg-[#FFFDF8] border-[#B29B7E]'
                        : 'bg-[#1D211F] border-[#585D59]'
                    }`}
                  />
                  <span className="font-label text-label-md font-bold">
                    {(isLocalMatch ? guestColor : topColor) === 'white' ? 'White' : 'Black'}
                  </span>
                </div>
                {(isLocalMatch ? room.currentTurn === 'guest' : room.currentTurn === topRole) && (
                  <span className="font-label text-[0.72rem] text-light-secondary dark:text-dark-secondary font-semibold">
                    Breaks First!
                  </span>
                )}
              </div>
            </div>

            <p className="text-center font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {isLocalMatch
                ? room.mode === 'freestyle'
                  ? `Coin toss complete! ${activeShooterName} breaks first! · Score 120 pts to win.`
                  : `${room.hostName} (${hostColor === 'white' ? 'White' : 'Black'}) vs ${
                      room.guestName
                    } (${guestColor === 'white' ? 'White' : 'Black'}). ${activeShooterName} breaks first!`
                : room.mode === 'freestyle'
                ? `Coin toss complete! ${
                    room.currentTurn === myRole ? 'You break first!' : `${topName} breaks first.`
                  } · Score 120 pts to win.`
                : `You have ${
                    bottomColor === 'white' ? 'White' : 'Black'
                  } discs. ${
                    room.currentTurn === myRole
                      ? 'You won the toss — break first!'
                      : `${topName} won the toss and breaks first.`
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
                  {isLocalMatch
                    ? room.turnCount > 0
                      ? 'End Offline Match?'
                      : 'Exit Offline Match?'
                    : 'Quit Match?'}
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  {isLocalMatch ? (
                    room.turnCount > 0 ? (
                      <>
                        If you end now,{' '}
                        <strong>
                          {activeShooter === 'host' ? room.guestName : room.hostName}
                        </strong>{' '}
                        wins this round and you&apos;ll see the Winner Celebration screen.
                      </>
                    ) : (
                      <>No shots have been played yet. Exit back to the lobby?</>
                    )
                  ) : (
                    <>
                      If you exit now, <strong>{topName}</strong> will win this match by default
                      and it will be recorded in match history.
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-gutter-sm pt-1">
              <button
                type="button"
                disabled={forfeiting}
                onClick={() => setShowExitConfirm(false)}
                className="px-4 py-2.5 rounded-md bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant disabled:opacity-50 whitespace-nowrap"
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
                className="px-4 py-2.5 rounded-md bg-light-error dark:bg-dark-error text-white font-label text-label-md hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
              >
                {forfeiting
                  ? 'Ending...'
                  : isLocalMatch
                  ? room.turnCount > 0
                    ? 'Declare Winner'
                    : 'Exit to Lobby'
                  : 'Quit & Forfeit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
