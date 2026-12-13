import type { BoardPiece, GameMode, PlayerColor, PlayerRole, QueenStatus } from '../types/carrom';

export const BOARD_SIZE = 600;
export const FRAME_WIDTH = 28;
export const INNER_MIN = FRAME_WIDTH;
export const INNER_MAX = BOARD_SIZE - FRAME_WIDTH;
export const POCKET_OFFSET = 24;
export const POCKET_RADIUS = 25;
export const PIECE_RADIUS = 15.8;
export const STRIKER_RADIUS = 21;
export const BASELINE_HOST_Y = 492;
export const BASELINE_GUEST_Y = 108;
export const BASELINE_X_MIN = 116;
export const BASELINE_X_MAX = 484;
export const CENTER_X = BOARD_SIZE / 2;
export const CENTER_Y = BOARD_SIZE / 2;

export const POCKETS = [
  { x: INNER_MIN + POCKET_OFFSET, y: INNER_MIN + POCKET_OFFSET },
  { x: INNER_MAX - POCKET_OFFSET, y: INNER_MIN + POCKET_OFFSET },
  { x: INNER_MIN + POCKET_OFFSET, y: INNER_MAX - POCKET_OFFSET },
  { x: INNER_MAX - POCKET_OFFSET, y: INNER_MAX - POCKET_OFFSET },
] as const;

export interface SimBody {
  id: string;
  type: 'white' | 'black' | 'queen' | 'striker';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  pocketed: boolean;
}

export function createInitialBoard(mode: GameMode): BoardPiece[] {
  const pieces: BoardPiece[] = [];
  if (mode !== 'disc-pool') {
    pieces.push({ id: 'queen', type: 'queen', x: CENTER_X, y: CENTER_Y, pocketed: false });
  }

  const r1 = PIECE_RADIUS * 2 + 1.4;
  let whiteIdx = 1;
  let blackIdx = 1;

  // Inner ring: 6 alternating pieces
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    const type = i % 2 === 0 ? 'white' : 'black';
    const id = type === 'white' ? `w${whiteIdx++}` : `b${blackIdx++}`;
    pieces.push({
      id,
      type,
      x: Math.round((CENTER_X + Math.cos(angle) * r1) * 100) / 100,
      y: Math.round((CENTER_Y + Math.sin(angle) * r1) * 100) / 100,
      pocketed: false,
    });
  }

  // Outer ring: 12 pieces (6 white, 6 black in authentic Y-pattern)
  const r2 = r1 * 2 - 1.2;
  const r2Mid = r1 * Math.sqrt(3);
  for (let i = 0; i < 12; i++) {
    const angle = (Math.PI / 6) * i - Math.PI / 2;
    const dist = i % 2 === 0 ? r2 : r2Mid;
    const type = i % 2 === 0 ? 'white' : 'black';
    const id = type === 'white' ? `w${whiteIdx++}` : `b${blackIdx++}`;
    pieces.push({
      id,
      type,
      x: Math.round((CENTER_X + Math.cos(angle) * dist) * 100) / 100,
      y: Math.round((CENTER_Y + Math.sin(angle) * dist) * 100) / 100,
      pocketed: false,
    });
  }

  return pieces;
}

export function isStrikerPositionValid(
  x: number,
  y: number,
  pieces: BoardPiece[]
): boolean {
  for (const p of pieces) {
    if (p.pocketed) continue;
    const dx = p.x - x;
    const dy = p.y - y;
    const minDist = PIECE_RADIUS + STRIKER_RADIUS + 1;
    if (dx * dx + dy * dy < minDist * minDist) {
      return false;
    }
  }
  return true;
}

export function findNearestValidStrikerX(
  preferredX: number,
  y: number,
  pieces: BoardPiece[]
): number {
  const clamped = Math.max(BASELINE_X_MIN, Math.min(BASELINE_X_MAX, preferredX));
  if (isStrikerPositionValid(clamped, y, pieces)) return clamped;
  for (let offset = 4; offset <= 360; offset += 4) {
    const right = clamped + offset;
    if (right <= BASELINE_X_MAX && isStrikerPositionValid(right, y, pieces)) return right;
    const left = clamped - offset;
    if (left >= BASELINE_X_MIN && isStrikerPositionValid(left, y, pieces)) return left;
  }
  return clamped;
}

export function findCenterReturnSpot(pieces: BoardPiece[]): { x: number; y: number } {
  const candidates = [{ x: CENTER_X, y: CENTER_Y }];
  for (let ring = 1; ring <= 4; ring++) {
    const radius = ring * (PIECE_RADIUS * 2 + 2);
    for (let a = 0; a < 12; a++) {
      const ang = (Math.PI * 2 * a) / 12;
      candidates.push({
        x: Math.round((CENTER_X + Math.cos(ang) * radius) * 100) / 100,
        y: Math.round((CENTER_Y + Math.sin(ang) * radius) * 100) / 100,
      });
    }
  }
  for (const c of candidates) {
    const blocked = pieces.some(
      (p) => !p.pocketed && Math.hypot(p.x - c.x, p.y - c.y) < PIECE_RADIUS * 2 + 1
    );
    if (!blocked) return c;
  }
  return { x: CENTER_X, y: CENTER_Y };
}

export function createSimBodies(
  pieces: BoardPiece[],
  strikerX: number,
  strikerY: number,
  vx: number,
  vy: number
): SimBody[] {
  const bodies: SimBody[] = pieces.map((p) => ({
    id: p.id,
    type: p.type,
    x: p.x,
    y: p.y,
    vx: 0,
    vy: 0,
    radius: PIECE_RADIUS,
    mass: 1.0,
    pocketed: p.pocketed,
  }));

  bodies.push({
    id: 'striker',
    type: 'striker',
    x: strikerX,
    y: strikerY,
    vx,
    vy,
    radius: STRIKER_RADIUS,
    mass: 2.35,
    pocketed: false,
  });

  return bodies;
}

export interface PhysicsStepEvents {
  anyMoving: boolean;
  maxCollisionImpulse: number;
  newlyPocketed: ('white' | 'black' | 'queen' | 'striker')[];
}

export function stepPhysicsFrame(bodies: SimBody[]): PhysicsStepEvents {
  const SUBSTEPS = 5;
  const FRICTION_PER_SUBSTEP = Math.pow(0.984, 1 / SUBSTEPS);
  const RESTITUTION_BODY = 0.87;
  const RESTITUTION_WALL = 0.8;
  const STOP_SPEED_SQ = 0.015;

  let maxCollisionImpulse = 0;
  const newlyPocketed: ('white' | 'black' | 'queen' | 'striker')[] = [];

  for (let s = 0; s < SUBSTEPS; s++) {
    for (const b of bodies) {
      if (b.pocketed) continue;
      b.x += b.vx / SUBSTEPS;
      b.y += b.vy / SUBSTEPS;
      b.vx *= FRICTION_PER_SUBSTEP;
      b.vy *= FRICTION_PER_SUBSTEP;

      const minBound = INNER_MIN + b.radius;
      const maxBound = INNER_MAX - b.radius;

      if (b.x < minBound) {
        b.x = minBound;
        b.vx = Math.abs(b.vx) * RESTITUTION_WALL;
        maxCollisionImpulse = Math.max(maxCollisionImpulse, Math.abs(b.vx) * 0.08);
      } else if (b.x > maxBound) {
        b.x = maxBound;
        b.vx = -Math.abs(b.vx) * RESTITUTION_WALL;
        maxCollisionImpulse = Math.max(maxCollisionImpulse, Math.abs(b.vx) * 0.08);
      }

      if (b.y < minBound) {
        b.y = minBound;
        b.vy = Math.abs(b.vy) * RESTITUTION_WALL;
        maxCollisionImpulse = Math.max(maxCollisionImpulse, Math.abs(b.vy) * 0.08);
      } else if (b.y > maxBound) {
        b.y = maxBound;
        b.vy = -Math.abs(b.vy) * RESTITUTION_WALL;
        maxCollisionImpulse = Math.max(maxCollisionImpulse, Math.abs(b.vy) * 0.08);
      }

      for (const pocket of POCKETS) {
        const dx = b.x - pocket.x;
        const dy = b.y - pocket.y;
        const captureDist = POCKET_RADIUS * (b.type === 'striker' ? 0.86 : 0.96);
        if (dx * dx + dy * dy <= captureDist * captureDist) {
          b.pocketed = true;
          b.vx = 0;
          b.vy = 0;
          newlyPocketed.push(b.type);
          break;
        }
      }
    }

    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        if (b.pocketed) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.radius + b.radius;
        const distSq = dx * dx + dy * dy;

        if (distSq < minDist * minDist && distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;

          const overlap = minDist - dist;
          const totalInvMass = 1 / a.mass + 1 / b.mass;
          a.x -= nx * (overlap * (1 / a.mass / totalInvMass));
          a.y -= ny * (overlap * (1 / a.mass / totalInvMass));
          b.x += nx * (overlap * (1 / b.mass / totalInvMass));
          b.y += ny * (overlap * (1 / b.mass / totalInvMass));

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const velAlongNormal = rvx * nx + rvy * ny;

          if (velAlongNormal < 0) {
            const jImpulse =
              (-(1 + RESTITUTION_BODY) * velAlongNormal) / totalInvMass;
            const ix = jImpulse * nx;
            const iy = jImpulse * ny;

            a.vx -= ix / a.mass;
            a.vy -= iy / a.mass;
            b.vx += ix / b.mass;
            b.vy += iy / b.mass;

            maxCollisionImpulse = Math.max(
              maxCollisionImpulse,
              Math.abs(velAlongNormal) * 0.08
            );
          }
        }
      }
    }
  }

  let anyMoving = false;
  for (const b of bodies) {
    if (b.pocketed) continue;
    const speedSq = b.vx * b.vx + b.vy * b.vy;
    if (speedSq < STOP_SPEED_SQ) {
      b.vx = 0;
      b.vy = 0;
    } else {
      anyMoving = true;
    }
  }

  return { anyMoving, maxCollisionImpulse, newlyPocketed };
}

export interface TurnResolution {
  nextBoard: BoardPiece[];
  nextTurn: PlayerRole;
  nextQueenStatus: QueenStatus;
  hostPocketed: number;
  guestPocketed: number;
  hostScore: number;
  guestScore: number;
  status: 'playing' | 'finished';
  winnerRole: '' | PlayerRole;
  winReason: string;
  summary: string;
  foul: boolean;
  queenEvent: 'none' | 'pending' | 'covered' | 'returned';
}

export function evaluateTurnOutcome(params: {
  shooter: PlayerRole;
  hostColor?: PlayerColor;
  hostName: string;
  guestName: string;
  prevPieces: BoardPiece[];
  afterBodies: SimBody[];
  prevQueenStatus: QueenStatus;
  mode: GameMode;
  prevHostScore?: number;
  prevGuestScore?: number;
}): TurnResolution {
  const {
    shooter,
    hostColor = 'white',
    hostName,
    guestName,
    prevPieces,
    afterBodies,
    prevQueenStatus,
    mode,
    prevHostScore = 0,
    prevGuestScore = 0,
  } = params;
  const whiteRole: PlayerRole = hostColor === 'white' ? 'host' : 'guest';
  const blackRole: PlayerRole = hostColor === 'white' ? 'guest' : 'host';
  const ownType: PlayerColor = shooter === whiteRole ? 'white' : 'black';
  const opponent: PlayerRole = shooter === 'host' ? 'guest' : 'host';
  const shooterName = shooter === 'host' ? hostName : guestName;

  const strikerBody = afterBodies.find((b) => b.id === 'striker');
  const strikerPocketed = Boolean(strikerBody?.pocketed);

  const nextBoard: BoardPiece[] = prevPieces.map((prev) => {
    const body = afterBodies.find((b) => b.id === prev.id);
    if (!body) return prev;
    return {
      ...prev,
      x: Math.round(body.x * 100) / 100,
      y: Math.round(body.y * 100) / 100,
      pocketed: body.pocketed,
    };
  });

  const newlyPocketedWhite: BoardPiece[] = [];
  const newlyPocketedBlack: BoardPiece[] = [];
  let queenPocketedThisShot = false;

  for (const prev of prevPieces) {
    if (prev.pocketed) continue;
    const curr = nextBoard.find((p) => p.id === prev.id);
    if (!curr || !curr.pocketed) continue;
    if (curr.type === 'queen') queenPocketedThisShot = true;
    else if (curr.type === 'white') newlyPocketedWhite.push(curr);
    else newlyPocketedBlack.push(curr);
  }

  const newlyPocketedOwn =
    ownType === 'white' ? newlyPocketedWhite : newlyPocketedBlack;
  const newlyPocketedOpp =
    ownType === 'white' ? newlyPocketedBlack : newlyPocketedWhite;
  const anyDiscPocketedForCover =
    mode === 'freestyle'
      ? newlyPocketedWhite.length + newlyPocketedBlack.length > 0
      : newlyPocketedOwn.length > 0;

  let nextQueenStatus: QueenStatus = prevQueenStatus;
  let queenEvent: TurnResolution['queenEvent'] = 'none';
  let returnedCoinMessage = '';

  const returnPieceToCenter = (typeToReturn: 'white' | 'black' | 'queen') => {
    const target = nextBoard.find((p) => p.type === typeToReturn && p.pocketed);
    if (!target) return false;
    const spot = findCenterReturnSpot(nextBoard);
    target.pocketed = false;
    target.x = spot.x;
    target.y = spot.y;
    return true;
  };

  // Queen state machine (Classic & Freestyle)
  if (mode !== 'disc-pool') {
    const pendingForShooter: QueenStatus =
      shooter === 'host' ? 'pending_host' : 'pending_guest';
    const coveredForShooter: QueenStatus =
      shooter === 'host' ? 'covered_host' : 'covered_guest';

    if (prevQueenStatus === pendingForShooter) {
      if (!strikerPocketed && anyDiscPocketedForCover) {
        nextQueenStatus = coveredForShooter;
        queenEvent = 'covered';
      } else {
        returnPieceToCenter('queen');
        nextQueenStatus = 'on_board';
        queenEvent = 'returned';
      }
    } else if (queenPocketedThisShot) {
      if (strikerPocketed) {
        returnPieceToCenter('queen');
        nextQueenStatus = 'on_board';
        queenEvent = 'returned';
      } else if (anyDiscPocketedForCover) {
        nextQueenStatus = coveredForShooter;
        queenEvent = 'covered';
      } else {
        nextQueenStatus = pendingForShooter;
        queenEvent = 'pending';
      }
    }
  }

  // Striker Foul penalty
  if (strikerPocketed) {
    if (mode === 'freestyle') {
      const returned =
        returnPieceToCenter('white') || returnPieceToCenter('black');
      if (returned) {
        returnedCoinMessage = ' · -10 pts & 1 disc returned';
      } else {
        returnedCoinMessage = ' · -10 pts penalty';
      }
    } else {
      const returned = returnPieceToCenter(ownType);
      if (returned) {
        returnedCoinMessage = ' · 1 disc returned to center';
      }
    }
  }

  // Classic rule guard: cannot win by clearing your last disc while Queen is still on_board
  if (mode === 'classic') {
    const ownRemaining = nextBoard.filter(
      (p) => p.type === ownType && !p.pocketed
    ).length;
    if (ownRemaining === 0 && nextQueenStatus === 'on_board') {
      returnPieceToCenter(ownType);
      returnedCoinMessage = ' · Pocket & cover Queen before final disc';
    }
  }

  const totalWhite = nextBoard.filter((p) => p.type === 'white').length;
  const totalBlack = nextBoard.filter((p) => p.type === 'black').length;
  const whiteLeft = nextBoard.filter((p) => p.type === 'white' && !p.pocketed).length;
  const blackLeft = nextBoard.filter((p) => p.type === 'black' && !p.pocketed).length;
  const whitePocketed = totalWhite - whiteLeft;
  const blackPocketed = totalBlack - blackLeft;
  const hostPocketed = hostColor === 'white' ? whitePocketed : blackPocketed;
  const guestPocketed = hostColor === 'white' ? blackPocketed : whitePocketed;

  let hostScore = 0;
  let guestScore = 0;
  let status: 'playing' | 'finished' = 'playing';
  let winnerRole: '' | PlayerRole = '';
  let winReason = '';

  if (mode === 'freestyle') {
    const gainedPoints =
      newlyPocketedWhite.length * 20 +
      newlyPocketedBlack.length * 10 +
      (queenEvent === 'covered' ? 50 : 0) -
      (strikerPocketed ? 10 : 0);

    hostScore =
      shooter === 'host'
        ? Math.max(0, Math.min(500, prevHostScore + gainedPoints))
        : prevHostScore;
    guestScore =
      shooter === 'guest'
        ? Math.max(0, Math.min(500, prevGuestScore + gainedPoints))
        : prevGuestScore;

    if (hostScore >= 120) {
      status = 'finished';
      winnerRole = 'host';
      winReason = `Reached ${hostScore} Freestyle points (120 target).`;
    } else if (guestScore >= 120) {
      status = 'finished';
      winnerRole = 'guest';
      winReason = `Reached ${guestScore} Freestyle points (120 target).`;
    } else if (whiteLeft === 0 && blackLeft === 0 && nextQueenStatus !== 'pending_host' && nextQueenStatus !== 'pending_guest') {
      status = 'finished';
      winnerRole = hostScore >= guestScore ? 'host' : 'guest';
      winReason = `Cleared the Freestyle rack (${Math.max(hostScore, guestScore)} pts).`;
    }
  } else {
    // Classic & Disc Pool
    hostScore = hostPocketed * 2 + (nextQueenStatus === 'covered_host' ? 5 : 0);
    guestScore = guestPocketed * 2 + (nextQueenStatus === 'covered_guest' ? 5 : 0);

    const whitePending =
      (whiteRole === 'host' && nextQueenStatus === 'pending_host') ||
      (whiteRole === 'guest' && nextQueenStatus === 'pending_guest');
    const blackPending =
      (blackRole === 'host' && nextQueenStatus === 'pending_host') ||
      (blackRole === 'guest' && nextQueenStatus === 'pending_guest');
    const whiteCovered =
      (whiteRole === 'host' && nextQueenStatus === 'covered_host') ||
      (whiteRole === 'guest' && nextQueenStatus === 'covered_guest');
    const blackCovered =
      (blackRole === 'host' && nextQueenStatus === 'covered_host') ||
      (blackRole === 'guest' && nextQueenStatus === 'covered_guest');

    if (whiteLeft === 0 && !whitePending) {
      status = 'finished';
      winnerRole = whiteRole;
      if (whiteRole === 'host') {
        hostScore += blackLeft * 2;
      } else {
        guestScore += blackLeft * 2;
      }
      const queenPart =
        mode === 'classic' && whiteCovered
          ? ' and covered the Red Queen.'
          : '.';
      winReason =
        mode === 'disc-pool'
          ? `Won Disc Pool race by clearing all ${totalWhite} white discs.`
          : `Cleared all ${totalWhite} white pieces${queenPart}`;
    } else if (blackLeft === 0 && !blackPending) {
      status = 'finished';
      winnerRole = blackRole;
      if (blackRole === 'host') {
        hostScore += whiteLeft * 2;
      } else {
        guestScore += whiteLeft * 2;
      }
      const queenPart =
        mode === 'classic' && blackCovered
          ? ' and covered the Red Queen.'
          : '.';
      winReason =
        mode === 'disc-pool'
          ? `Won Disc Pool race by clearing all ${totalBlack} black discs.`
          : `Cleared all ${totalBlack} black pieces${queenPart}`;
    }
  }

  const keepTurn =
    status === 'playing' &&
    !strikerPocketed &&
    (mode === 'freestyle'
      ? anyDiscPocketedForCover || queenEvent === 'pending'
      : newlyPocketedOwn.length > 0 || queenEvent === 'pending');

  const nextTurn: PlayerRole = keepTurn ? shooter : opponent;

  let summary = '';
  if (status === 'finished') {
    const winName = winnerRole === 'host' ? hostName : guestName;
    summary = `${winName} wins the board!`;
  } else if (strikerPocketed) {
    summary = `${shooterName} fouled (striker pocketed)${returnedCoinMessage}`;
  } else if (queenEvent === 'covered') {
    const pts = mode === 'freestyle' ? '+50 pts' : '+5 pts';
    summary = `${shooterName} covered the Red Queen (${pts}) and keeps turn`;
  } else if (queenEvent === 'pending') {
    summary =
      mode === 'freestyle'
        ? `${shooterName} pocketed the Queen — sink any disc to cover!`
        : `${shooterName} pocketed the Red Queen — sink a ${ownType} disc to cover!`;
  } else if (queenEvent === 'returned') {
    summary = `${shooterName} missed the cover — Queen returned to center`;
  } else if (mode === 'freestyle' && anyDiscPocketedForCover) {
    const pts = newlyPocketedWhite.length * 20 + newlyPocketedBlack.length * 10;
    summary = `${shooterName} scored +${pts} Freestyle pts`;
  } else if (newlyPocketedOwn.length > 0) {
    summary = `${shooterName} pocketed ${newlyPocketedOwn.length} ${ownType} ${
      newlyPocketedOwn.length === 1 ? 'disc' : 'discs'
    }`;
  } else if (newlyPocketedOpp.length > 0) {
    summary = `${shooterName} sank opponent's disc — turn passes`;
  } else {
    summary = `${shooterName} played a safety shot`;
  }

  return {
    nextBoard,
    nextTurn,
    nextQueenStatus,
    hostPocketed,
    guestPocketed,
    hostScore,
    guestScore,
    status,
    winnerRole,
    winReason,
    summary,
    foul: strikerPocketed,
    queenEvent,
  };
}

export function computeAiShot(
  pieces: BoardPiece[],
  queenStatus: QueenStatus,
  mode: GameMode = 'classic',
  aiColor: PlayerColor = 'black'
): { strikerX: number; strikerY: number; vx: number; vy: number } {
  const strikerY = BASELINE_GUEST_Y;
  const blackPieces = pieces.filter((p) => p.type === 'black' && !p.pocketed);
  const whitePieces = pieces.filter((p) => p.type === 'white' && !p.pocketed);
  const queen = pieces.find((p) => p.type === 'queen' && !p.pocketed);
  const ownPieces = aiColor === 'white' ? whitePieces : blackPieces;

  const targets: BoardPiece[] =
    mode === 'freestyle' ? [...whitePieces, ...blackPieces] : [...ownPieces];
  if (
    mode !== 'disc-pool' &&
    queen &&
    (queenStatus === 'pending_guest' || targets.length >= 2)
  ) {
    targets.unshift(queen);
  }

  let bestScore = -Infinity;
  let bestShot = {
    strikerX: findNearestValidStrikerX(CENTER_X, strikerY, pieces),
    strikerY,
    vx: 0,
    vy: 15,
  };

  for (const target of targets) {
    for (const pocket of POCKETS) {
      const toPocketX = pocket.x - target.x;
      const toPocketY = pocket.y - target.y;
      const pocketDist = Math.hypot(toPocketX, toPocketY);
      if (pocketDist < 1) continue;

      const pDirX = toPocketX / pocketDist;
      const pDirY = toPocketY / pocketDist;

      const ghostX = target.x - pDirX * (PIECE_RADIUS + STRIKER_RADIUS);
      const ghostY = target.y - pDirY * (PIECE_RADIUS + STRIKER_RADIUS);

      for (let sx = BASELINE_X_MIN; sx <= BASELINE_X_MAX; sx += 22) {
        if (!isStrikerPositionValid(sx, strikerY, pieces)) continue;
        const dx = ghostX - sx;
        const dy = ghostY - strikerY;
        const strikeDist = Math.hypot(dx, dy);
        if (strikeDist < 12) continue;

        const sDirX = dx / strikeDist;
        const sDirY = dy / strikeDist;
        const alignment = sDirX * pDirX + sDirY * pDirY;
        if (alignment < 0.25) continue;

        let blocked = false;
        for (const other of pieces) {
          if (other.pocketed || other.id === target.id) continue;
          const ox = other.x - sx;
          const oy = other.y - strikerY;
          const proj = ox * sDirX + oy * sDirY;
          if (proj > 0 && proj < strikeDist) {
            const perp = Math.abs(ox * sDirY - oy * sDirX);
            if (perp < PIECE_RADIUS + STRIKER_RADIUS - 2) {
              blocked = true;
              break;
            }
          }
        }

        let score = alignment * 120 - pocketDist * 0.14 - strikeDist * 0.08;
        if (target.type === 'queen') {
          score += queenStatus === 'pending_guest' ? 75 : 22;
        } else if (mode === 'freestyle' && target.type === 'white') {
          score += 18;
        }
        if (blocked) score -= 95;

        if (score > bestScore) {
          bestScore = score;
          const power = Math.min(24, Math.max(13, 11 + (strikeDist + pocketDist) * 0.02));
          const jitter = (Math.random() - 0.5) * 0.035;
          const angle = Math.atan2(sDirY, sDirX) + jitter;
          bestShot = {
            strikerX: sx,
            strikerY,
            vx: Math.cos(angle) * power,
            vy: Math.sin(angle) * power,
          };
        }
      }
    }
  }

  return bestShot;
}
