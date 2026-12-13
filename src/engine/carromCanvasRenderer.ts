import {
  BASELINE_GUEST_Y,
  BASELINE_HOST_Y,
  BASELINE_X_MAX,
  BASELINE_X_MIN,
  BOARD_SIZE,
  CENTER_X,
  CENTER_Y,
  FRAME_WIDTH,
  INNER_MAX,
  INNER_MIN,
  PIECE_RADIUS,
  POCKETS,
  POCKET_RADIUS,
  STRIKER_RADIUS,
} from './carromPhysics';
import type { BoardPiece, BoardStyle, DiscStyle } from '../types/carrom';

export interface BoardThemeSpec {
  woodInner: string;
  woodOuter: string;
  frame: string;
  stroke: string;
  dotFill: string;
  ringFill: string;
}

export const BOARD_THEMES: Record<BoardStyle, BoardThemeSpec> = {
  classic: {
    woodInner: '#F6E5C8',
    woodOuter: '#DFBE92',
    frame: '#4A2C1D',
    stroke: '#7A4426',
    dotFill: '#C42B3B',
    ringFill: '#005235',
  },
  emerald: {
    woodInner: '#EFE0C2',
    woodOuter: '#D2BC93',
    frame: '#005235',
    stroke: '#1A6B4A',
    dotFill: '#1A6B4A',
    ringFill: '#1A6B4A',
  },
  royal: {
    woodInner: '#F1DDC2',
    woodOuter: '#D4B596',
    frame: '#432859',
    stroke: '#5E3A78',
    dotFill: '#D4892A',
    ringFill: '#5E3A78',
  },
};

export interface DiscSpriteSet {
  white: HTMLCanvasElement;
  black: HTMLCanvasElement;
  queen: HTMLCanvasElement;
  striker: HTMLCanvasElement;
  pieceLogicalSize: number;
  strikerLogicalSize: number;
}

const SPRITE_PAD = 4;

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }
}

export function createBoardCacheCanvas(
  boardStyle: BoardStyle,
  dpr: number
): HTMLCanvasElement {
  const theme = BOARD_THEMES[boardStyle] || BOARD_THEMES.classic;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(BOARD_SIZE * dpr);
  canvas.height = Math.round(BOARD_SIZE * dpr);

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Playing Surface Radial Wood Gradient
  const woodGrad = ctx.createRadialGradient(
    CENTER_X,
    CENTER_Y,
    0,
    CENTER_X,
    CENTER_Y,
    BOARD_SIZE * 0.7
  );
  woodGrad.addColorStop(0, theme.woodInner);
  woodGrad.addColorStop(1, theme.woodOuter);
  ctx.fillStyle = woodGrad;
  ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);

  // Subtle Inner Cushion Border
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = theme.stroke;
  ctx.lineWidth = 2;
  drawRoundedRectPath(
    ctx,
    INNER_MIN,
    INNER_MIN,
    INNER_MAX - INNER_MIN,
    INNER_MAX - INNER_MIN,
    16
  );
  ctx.stroke();
  ctx.restore();

  // 4 Corner Pockets
  for (const p of POCKETS) {
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = '#2A1D16';
    ctx.beginPath();
    ctx.arc(p.x, p.y, POCKET_RADIUS + 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#181D1A';
    ctx.beginPath();
    ctx.arc(p.x, p.y, POCKET_RADIUS, 0, Math.PI * 2);
    ctx.fill();
  }

  // Authentic Board Markings per Theme
  ctx.save();
  ctx.strokeStyle = theme.stroke;
  ctx.fillStyle = theme.stroke;

  if (boardStyle === 'classic') {
    const corners = [
      { x1: 74, y1: 74, x2: 169, y2: 169, cx: 173, cy: 173 },
      { x1: 526, y1: 74, x2: 431, y2: 169, cx: 427, cy: 173 },
      { x1: 74, y1: 526, x2: 169, y2: 431, cx: 173, cy: 427 },
      { x1: 526, y1: 526, x2: 431, y2: 431, cx: 427, cy: 427 },
    ];
    ctx.globalAlpha = 0.58;
    for (const c of corners) {
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(c.x1, c.y1);
      ctx.lineTo(c.x2, c.y2);
      ctx.stroke();

      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(c.cx, c.cy, 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#E3C89E';
    ctx.beginPath();
    ctx.arc(CENTER_X, CENTER_Y, 86, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(CENTER_X, CENTER_Y, 96, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    const starPts = [
      [300, 212],
      [319, 276],
      [382, 300],
      [319, 324],
      [300, 388],
      [281, 324],
      [218, 300],
      [281, 276],
    ];
    ctx.moveTo(starPts[0][0], starPts[0][1]);
    for (let i = 1; i < starPts.length; i++) {
      ctx.lineTo(starPts[i][0], starPts[i][1]);
    }
    ctx.closePath();
    ctx.stroke();

    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(CENTER_X, CENTER_Y, 27, 0, Math.PI * 2);
    ctx.stroke();
  } else if (boardStyle === 'emerald') {
    const corners = [
      [74, 74, 173, 173],
      [526, 74, 427, 173],
      [74, 526, 173, 427],
      [526, 526, 427, 427],
    ];
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = 2.2;
    for (const [x1, y1, x2, y2] of corners) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(CENTER_X, CENTER_Y, 96, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(CENTER_X, CENTER_Y, 80, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 2;
    ctx.strokeRect(242, 242, 116, 116);
    ctx.save();
    ctx.translate(CENTER_X, CENTER_Y);
    ctx.rotate(Math.PI / 4);
    ctx.strokeRect(-58, -58, 116, 116);
    ctx.restore();

    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(CENTER_X, CENTER_Y, 44, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(CENTER_X, CENTER_Y, 25, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Royal
    const arrows = [
      { x1: 74, y1: 74, x2: 173, y2: 173, poly: [[178, 178], [160, 172], [172, 160]] },
      { x1: 526, y1: 74, x2: 427, y2: 173, poly: [[422, 178], [440, 172], [428, 160]] },
      { x1: 74, y1: 526, x2: 173, y2: 427, poly: [[178, 422], [160, 428], [172, 440]] },
      { x1: 526, y1: 526, x2: 427, y2: 427, poly: [[422, 422], [440, 428], [428, 440]] },
    ];
    for (const a of arrows) {
      ctx.globalAlpha = 0.62;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(a.x1, a.y1);
      ctx.lineTo(a.x2, a.y2);
      ctx.stroke();

      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.moveTo(a.poly[0][0], a.poly[0][1]);
      ctx.lineTo(a.poly[1][0], a.poly[1][1]);
      ctx.lineTo(a.poly[2][0], a.poly[2][1]);
      ctx.closePath();
      ctx.fill();
    }

    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(CENTER_X, CENTER_Y, 96, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.translate(CENTER_X, CENTER_Y);
      ctx.rotate((i * Math.PI) / 4);
      ctx.beginPath();
      ctx.moveTo(0, -92);
      ctx.quadraticCurveTo(24, -46, 0, 0);
      ctx.quadraticCurveTo(-24, -46, 0, -92);
      ctx.stroke();
      ctx.restore();
    }

    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(CENTER_X, CENTER_Y, 27, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Top & Bottom Baselines
  for (const baseY of [BASELINE_GUEST_Y, BASELINE_HOST_Y]) {
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = theme.stroke;
    drawRoundedRectPath(
      ctx,
      BASELINE_X_MIN,
      baseY - 14,
      BASELINE_X_MAX - BASELINE_X_MIN,
      28,
      14
    );
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.fillStyle = theme.dotFill;
    ctx.lineWidth = 2;
    for (const bx of [BASELINE_X_MIN, BASELINE_X_MAX]) {
      ctx.beginPath();
      ctx.arc(bx, baseY, 12.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Left & Right Baselines
  for (const baseX of [FRAME_WIDTH + 44, BOARD_SIZE - FRAME_WIDTH - 70]) {
    ctx.globalAlpha = 0.52;
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.stroke;
    drawRoundedRectPath(
      ctx,
      baseX,
      BASELINE_X_MIN,
      26,
      BASELINE_X_MAX - BASELINE_X_MIN,
      13
    );
    ctx.stroke();

    const dotX = baseX + 13;
    ctx.globalAlpha = 1;
    ctx.fillStyle = theme.dotFill;
    ctx.lineWidth = 1.8;
    for (const by of [BASELINE_X_MIN, BASELINE_X_MAX]) {
      ctx.beginPath();
      ctx.arc(dotX, by, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore();
  return canvas;
}

function buildPieceSprite(
  type: 'white' | 'black' | 'queen',
  discStyle: DiscStyle,
  dpr: number
): HTMLCanvasElement {
  const logicalSize = (PIECE_RADIUS + SPRITE_PAD) * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(logicalSize * dpr);
  canvas.height = Math.round(logicalSize * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cx = logicalSize / 2;
  const cy = logicalSize / 2;

  let fill: string | CanvasGradient = '';
  let stroke = '';
  let strokeWidth = 1.8;
  let r1Stroke = '';
  let r2Stroke = '';

  if (discStyle === 'wood') {
    const grad = ctx.createRadialGradient(
      cx - PIECE_RADIUS * 0.3,
      cy - PIECE_RADIUS * 0.3,
      0,
      cx,
      cy,
      PIECE_RADIUS * 1.3
    );
    if (type === 'queen') {
      grad.addColorStop(0, '#E54354');
      grad.addColorStop(0.7, '#B82232');
      grad.addColorStop(1, '#78101B');
      stroke = '#690D17';
      r1Stroke = '#FF9AA4';
      r2Stroke = '#FFCCCC';
    } else if (type === 'white') {
      grad.addColorStop(0, '#FFFDF8');
      grad.addColorStop(0.7, '#F2E7D2');
      grad.addColorStop(1, '#CBB89D');
      stroke = '#B29B7E';
      r1Stroke = '#D6C3A8';
      r2Stroke = '#C7B295';
    } else {
      grad.addColorStop(0, '#4A4E4B');
      grad.addColorStop(0.7, '#222523');
      grad.addColorStop(1, '#0E100F');
      stroke = '#080A09';
      r1Stroke = '#585D59';
      r2Stroke = '#6F7570';
    }
    fill = grad;
  } else if (discStyle === 'pearl') {
    fill = type === 'queen' ? '#D92638' : type === 'white' ? '#FFFFFF' : '#1E2421';
    stroke = type === 'queen' ? '#8A111E' : type === 'white' ? '#CBD5CE' : '#0B0E0C';
    strokeWidth = 2.1;
    r1Stroke = type === 'queen' ? '#FFD6DA' : type === 'white' ? '#E2EAE4' : '#4B5550';
    r2Stroke = r1Stroke;
  } else {
    fill = type === 'queen' ? '#C42B3B' : type === 'white' ? '#FAFDF8' : '#181D1A';
    stroke = type === 'queen' ? '#FFC72C' : type === 'white' ? '#005235' : '#A23E18';
    strokeWidth = 2.4;
    r1Stroke = type === 'queen' ? '#FFE082' : type === 'white' ? '#1A6B4A' : '#E46F45';
    r2Stroke = type === 'queen' ? '#FFFFFF' : type === 'white' ? '#8AD6AE' : '#FFB59C';
  }

  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = strokeWidth;
  ctx.beginPath();
  ctx.arc(cx, cy, PIECE_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.globalAlpha = 0.8;
  ctx.strokeStyle = r1Stroke;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, PIECE_RADIUS * 0.66, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = 0.7;
  ctx.strokeStyle = r2Stroke;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, PIECE_RADIUS * 0.33, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  return canvas;
}

function buildStrikerSprite(dpr: number): HTMLCanvasElement {
  const logicalSize = (STRIKER_RADIUS + SPRITE_PAD + 4) * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(logicalSize * dpr);
  canvas.height = Math.round(logicalSize * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cx = logicalSize / 2;
  const cy = logicalSize / 2;

  ctx.fillStyle = '#FAFDF8';
  ctx.strokeStyle = '#005235';
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.arc(cx, cy, STRIKER_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#C85A32';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(cx, cy, STRIKER_RADIUS * 0.68, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#1A6B4A';
  ctx.beginPath();
  ctx.arc(cx, cy, STRIKER_RADIUS * 0.32, 0, Math.PI * 2);
  ctx.fill();

  return canvas;
}

export function createDiscSpriteSet(
  discStyle: DiscStyle,
  dpr: number
): DiscSpriteSet {
  return {
    white: buildPieceSprite('white', discStyle, dpr),
    black: buildPieceSprite('black', discStyle, dpr),
    queen: buildPieceSprite('queen', discStyle, dpr),
    striker: buildStrikerSprite(dpr),
    pieceLogicalSize: (PIECE_RADIUS + SPRITE_PAD) * 2,
    strikerLogicalSize: (STRIKER_RADIUS + SPRITE_PAD + 4) * 2,
  };
}

export interface AimOverlayDrawState {
  dragging: boolean;
  angleRad: number;
  powerPct: number;
  isOpponent: boolean;
}

export function drawCarromBoardFrame(params: {
  ctx: CanvasRenderingContext2D;
  dpr: number;
  boardCache: HTMLCanvasElement;
  sprites: DiscSpriteSet;
  theme: BoardThemeSpec;
  pieces: ReadonlyArray<{ type: BoardPiece['type']; x: number; y: number; pocketed: boolean }>;
  striker: { x: number; y: number; pocketed?: boolean };
  showStrikerHalo: boolean;
  aim: AimOverlayDrawState;
  flipForGuest: boolean;
  cancelPullDist: number;
}) {
  const {
    ctx,
    dpr,
    boardCache,
    sprites,
    theme,
    pieces,
    striker,
    showStrikerHalo,
    aim,
    flipForGuest,
    cancelPullDist,
  } = params;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.drawImage(boardCache, 0, 0, BOARD_SIZE, BOARD_SIZE);

  const halfPiece = sprites.pieceLogicalSize / 2;
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (p.pocketed) continue;
    const vx = flipForGuest ? BOARD_SIZE - p.x : p.x;
    const vy = flipForGuest ? BOARD_SIZE - p.y : p.y;
    const sprite =
      p.type === 'queen'
        ? sprites.queen
        : p.type === 'white'
        ? sprites.white
        : sprites.black;
    ctx.drawImage(
      sprite,
      vx - halfPiece,
      vy - halfPiece,
      sprites.pieceLogicalSize,
      sprites.pieceLogicalSize
    );
  }

  const svX = flipForGuest ? BOARD_SIZE - striker.x : striker.x;
  const svY = flipForGuest ? BOARD_SIZE - striker.y : striker.y;

  // Aiming Overlay (Local or Live Spectated Opponent)
  if (aim.dragging) {
    if (aim.powerPct < 8) {
      if (!aim.isOpponent) {
        ctx.save();
        ctx.strokeStyle = '#A23E18';
        ctx.fillStyle = 'rgba(162, 62, 24, 0.1)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(svX, svY, cancelPullDist + 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    } else {
      const powerRingRadius = 46 + (aim.powerPct / 100) * 74;
      const tailLen = 26 + (aim.powerPct / 100) * 60;
      const trajLen = 140 + (aim.powerPct / 100) * 195;
      const arrowScale = 0.78 + (aim.powerPct / 100) * 0.56;
      const sinA = Math.sin(aim.angleRad);
      const cosA = Math.cos(aim.angleRad);

      ctx.save();
      if (aim.isOpponent) ctx.globalAlpha = 0.88;

      // Power Ring
      ctx.save();
      ctx.fillStyle = theme.ringFill;
      ctx.globalAlpha = (aim.isOpponent ? 0.88 : 1) * 0.12;
      ctx.beginPath();
      ctx.arc(svX, svY, powerRingRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = '#181D1A';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(svX, svY, powerRingRadius, 0, Math.PI * 2);
      ctx.stroke();

      // Pull-back tail dotted line
      ctx.save();
      ctx.globalAlpha = (aim.isOpponent ? 0.88 : 1) * 0.55;
      ctx.strokeStyle = '#181D1A';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.setLineDash([2, 9]);
      ctx.beginPath();
      ctx.moveTo(svX, svY);
      ctx.lineTo(svX - sinA * tailLen, svY + cosA * tailLen);
      ctx.stroke();
      ctx.restore();

      // Forward trajectory dotted line
      ctx.save();
      ctx.globalAlpha = (aim.isOpponent ? 0.88 : 1) * 0.92;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.setLineDash([2, 12]);
      ctx.beginPath();
      ctx.moveTo(svX, svY);
      ctx.lineTo(svX + sinA * trajLen, svY - cosA * trajLen);
      ctx.stroke();
      ctx.restore();

      // Gradient Force Arrow
      ctx.save();
      ctx.translate(svX, svY);
      ctx.rotate(aim.angleRad);
      ctx.scale(1, arrowScale);
      ctx.setLineDash([]);
      const arrowGrad = ctx.createLinearGradient(0, -24, 0, -98);
      arrowGrad.addColorStop(0, '#FF5E1A');
      arrowGrad.addColorStop(1, '#FFC72C');
      ctx.fillStyle = arrowGrad;
      ctx.strokeStyle = '#5C1900';
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-5, -24);
      ctx.lineTo(-5, -78);
      ctx.lineTo(-12, -78);
      ctx.lineTo(0, -98);
      ctx.lineTo(12, -78);
      ctx.lineTo(5, -78);
      ctx.lineTo(5, -24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    }
  }

  // Interactive Striker
  if (!striker.pocketed) {
    if (showStrikerHalo) {
      ctx.save();
      ctx.fillStyle = 'rgba(255, 199, 44, 0.38)';
      ctx.beginPath();
      ctx.arc(svX, svY, STRIKER_RADIUS + 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const halfStriker = sprites.strikerLogicalSize / 2;
    ctx.drawImage(
      sprites.striker,
      svX - halfStriker,
      svY - halfStriker,
      sprites.strikerLogicalSize,
      sprites.strikerLogicalSize
    );
  }
}
