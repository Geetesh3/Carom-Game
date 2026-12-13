import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { updateProfile, type User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { createInitialBoard, type TurnResolution } from '../engine/carromPhysics';
import {
  STITCH_TARA_AVATAR_URL,
  type BoardStyle,
  type CheerType,
  type DiscStyle,
  type FriendEntry,
  type GameInvite,
  type GameMode,
  type MatchRecord,
  type OpponentType,
  type PlayerColor,
  type PlayerPublicStats,
  type PlayerRole,
  type RoomDocument,
  type RoomLiveTurn,
} from '../types/carrom';

function sanitizeName(name: string | null | undefined, fallback = 'Player'): string {
  const cleaned = (name || fallback).trim().slice(0, 60);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizePhoto(url: string | null | undefined): string {
  return (url || '').trim().slice(0, 32768);
}

const LAST_COLOR_KEY_PREFIX = 'carrom_last_color_';

export function saveLastAssignedColor(uid: string, color: PlayerColor) {
  if (!uid) return;
  try {
    localStorage.setItem(`${LAST_COLOR_KEY_PREFIX}${uid}`, color);
  } catch {
    // ignore storage quota errors
  }
}

export function pickNextHostColorForNewGame(uid: string): PlayerColor {
  let prev: string | null = null;
  try {
    prev = localStorage.getItem(`${LAST_COLOR_KEY_PREFIX}${uid}`);
  } catch {
    prev = null;
  }
  const next: PlayerColor =
    prev === 'white'
      ? 'black'
      : prev === 'black'
      ? 'white'
      : Math.random() < 0.5
      ? 'white'
      : 'black';
  saveLastAssignedColor(uid, next);
  return next;
}

const LOCAL_2P_PREFS_KEY = 'carrom_local_2p_prefs';
const LOCAL_2P_HISTORY_KEY = 'carrom_local_2p_history';

export interface Local2PPrefs {
  hostName: string;
  guestName: string;
  boardStyle: BoardStyle;
  discStyle: DiscStyle;
}

export function loadLocal2PPrefs(defaultHostName?: string | null): Local2PPrefs {
  const fallbackHost = sanitizeName(defaultHostName, 'Player 1');
  try {
    const raw = localStorage.getItem(LOCAL_2P_PREFS_KEY);
    if (!raw) {
      return {
        hostName: fallbackHost,
        guestName: 'Player 2',
        boardStyle: 'classic',
        discStyle: 'wood',
      };
    }
    const parsed = JSON.parse(raw) as Partial<Local2PPrefs>;
    return {
      hostName: sanitizeName(parsed.hostName || fallbackHost, 'Player 1'),
      guestName: sanitizeName(parsed.guestName, 'Player 2'),
      boardStyle:
        parsed.boardStyle === 'emerald' || parsed.boardStyle === 'royal'
          ? parsed.boardStyle
          : 'classic',
      discStyle:
        parsed.discStyle === 'pearl' || parsed.discStyle === 'tourney'
          ? parsed.discStyle
          : 'wood',
    };
  } catch {
    return {
      hostName: fallbackHost,
      guestName: 'Player 2',
      boardStyle: 'classic',
      discStyle: 'wood',
    };
  }
}

export function saveLocal2PPrefs(prefs: Partial<Local2PPrefs>) {
  try {
    const curr = loadLocal2PPrefs();
    const merged: Local2PPrefs = {
      hostName: sanitizeName(prefs.hostName ?? curr.hostName, 'Player 1'),
      guestName: sanitizeName(prefs.guestName ?? curr.guestName, 'Player 2'),
      boardStyle: prefs.boardStyle ?? curr.boardStyle,
      discStyle: prefs.discStyle ?? curr.discStyle,
    };
    localStorage.setItem(LOCAL_2P_PREFS_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage errors
  }
}

export function loadLocalMatchHistory(): MatchRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_2P_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MatchRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalMatchRecord(params: {
  room: RoomDocument;
  resolution: TurnResolution;
  finishType?: 'normal' | 'forfeit';
}): MatchRecord[] {
  const { room, resolution, finishType = 'normal' } = params;
  if (resolution.status !== 'finished' || !resolution.winnerRole) {
    return loadLocalMatchHistory();
  }
  const winnerRole = resolution.winnerRole;
  const loserRole: PlayerRole = winnerRole === 'host' ? 'guest' : 'host';
  const entry: MatchRecord = {
    id: `local_${Date.now()}`,
    roomCode: room.roomCode,
    mode: room.mode,
    opponentType: 'local',
    hostUid: room.hostUid,
    hostName: sanitizeName(room.hostName, 'Player 1'),
    hostPhoto: sanitizePhoto(room.hostPhoto),
    guestUid: room.guestUid || 'LOCAL_P2',
    guestName: sanitizeName(room.guestName, 'Player 2'),
    guestPhoto: sanitizePhoto(room.guestPhoto),
    hostScore: Math.round(resolution.hostScore),
    guestScore: Math.round(resolution.guestScore),
    hostPocketed: Math.round(resolution.hostPocketed),
    guestPocketed: Math.round(resolution.guestPocketed),
    queenStatus: resolution.nextQueenStatus,
    winnerRole,
    winnerName: sanitizeName(
      winnerRole === 'host' ? room.hostName : room.guestName,
      'Player'
    ),
    loserRole,
    loserName: sanitizeName(
      loserRole === 'host' ? room.hostName : room.guestName,
      'Player'
    ),
    finishType,
    winReason: resolution.winReason.slice(0, 140),
    recordedBy: room.hostUid || 'LOCAL_P1',
    createdAt: { seconds: Math.floor(Date.now() / 1000) },
  };
  const next = [entry, ...loadLocalMatchHistory()].slice(0, 20);
  try {
    localStorage.setItem(LOCAL_2P_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function createLocalOfflineRoom(params: {
  user?: User | null;
  photoURL?: string;
  mode: GameMode;
  startImmediately?: boolean;
}): RoomDocument {
  const { user, photoURL, mode, startImmediately = false } = params;
  const prefs = loadLocal2PPrefs(user?.displayName);
  const hostUid = user?.uid || 'LOCAL_P1';
  const hostColor: PlayerColor = pickNextHostColorForNewGame(hostUid);
  const openingTurn: PlayerRole = Math.random() < 0.5 ? 'host' : 'guest';
  const breakerName = openingTurn === 'host' ? prefs.hostName : prefs.guestName;

  return {
    roomCode: 'LOCAL-2P',
    mode,
    boardStyle: prefs.boardStyle,
    discStyle: prefs.discStyle,
    isPrivate: true,
    styleFinalized: true,
    opponentType: 'local',
    status: startImmediately ? 'playing' : 'setup',
    hostUid,
    hostName: prefs.hostName,
    hostPhoto: sanitizePhoto(photoURL || user?.photoURL),
    guestUid: 'LOCAL_P2',
    guestName: prefs.guestName,
    guestPhoto: '',
    hostColor,
    currentTurn: openingTurn,
    hostScore: 0,
    guestScore: 0,
    hostPocketed: 0,
    guestPocketed: 0,
    queenStatus: 'on_board',
    winnerRole: '',
    winReason: '',
    lastShotSummary: `${breakerName} won the toss & breaks first!`,
    turnCount: 0,
    voiceLive: false,
    rematchHostReady: false,
    rematchGuestReady: false,
    boardState: createInitialBoard(mode),
  };
}

export function generateFriendCode(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) % 9000;
  }
  const num = 1000 + Math.abs(hash);
  return `BR-${num}`;
}

export function normalizeFriendCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (/^\d{4,6}$/.test(cleaned)) {
    return `BR-${cleaned}`;
  }
  return cleaned.slice(0, 12);
}

export function generateRoomCode(): string {
  const num = Math.floor(100 + Math.random() * 900);
  return `KRM-${num}`;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 16);
}

export async function updatePlayerDisplayName(
  user: User,
  rawName: string
): Promise<string> {
  const displayName = sanitizeName(rawName, 'Carrom Player');
  await updateProfile(user, { displayName });

  const uid = user.uid;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }

  try {
    await updateDoc(doc(db, 'players', uid), {
      displayName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `players/${uid}`);
  }

  return displayName;
}

export async function updatePlayerPhoto(
  user: User,
  photoDataUrl: string
): Promise<string> {
  const photoURL = sanitizePhoto(photoDataUrl);
  if (!photoURL) {
    throw new Error('Please choose a valid image to save.');
  }

  const uid = user.uid;
  try {
    await updateDoc(doc(db, 'users', uid), {
      photoURL,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }

  try {
    await updateDoc(doc(db, 'players', uid), {
      photoURL,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `players/${uid}`);
  }

  return photoURL;
}

export async function syncUserProfile(user: User): Promise<PlayerPublicStats> {
  const uid = user.uid;
  const displayName = sanitizeName(user.displayName, 'Carrom Player');
  const authPhotoURL = sanitizePhoto(user.photoURL);
  const email = (user.email || `${uid}@users.carromstrike.local`).slice(0, 254);
  const defaultFriendCode = generateFriendCode(uid);

  const userRef = doc(db, 'users', uid);
  const playerRef = doc(db, 'players', uid);

  let existingUserSnap;
  let existingPlayerSnap;
  try {
    existingUserSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
  try {
    existingPlayerSnap = await getDoc(playerRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `players/${uid}`);
  }

  const existingUserPhoto = existingUserSnap.exists()
    ? (existingUserSnap.data().photoURL as string | undefined)
    : undefined;
  const existingPlayerData = existingPlayerSnap.exists()
    ? (existingPlayerSnap.data() as Partial<PlayerPublicStats>)
    : undefined;

  const customUploadedPhoto = [existingPlayerData?.photoURL, existingUserPhoto].find(
    (p) => typeof p === 'string' && p.startsWith('data:image/')
  );
  const resolvedPhotoURL = customUploadedPhoto
    ? sanitizePhoto(customUploadedPhoto)
    : authPhotoURL;

  try {
    if (!existingUserSnap.exists()) {
      await setDoc(userRef, {
        uid,
        email,
        displayName,
        photoURL: resolvedPhotoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName,
        photoURL: resolvedPhotoURL,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }

  try {
    if (!existingPlayerSnap.exists()) {
      const initialStats: PlayerPublicStats = {
        uid,
        displayName,
        photoURL: resolvedPhotoURL,
        friendCode: defaultFriendCode,
        wins: 0,
        losses: 0,
        matchesPlayed: 0,
        queensCovered: 0,
        totalPoints: 0,
      };
      await setDoc(playerRef, {
        ...initialStats,
        updatedAt: serverTimestamp(),
      });
      return initialStats;
    } else {
      const friendCode = existingPlayerData?.friendCode || defaultFriendCode;
      const wins = existingPlayerData?.wins ?? 0;
      const matchesPlayed = existingPlayerData?.matchesPlayed ?? 0;
      const losses =
        existingPlayerData?.losses ?? Math.max(0, matchesPlayed - wins);
      await updateDoc(playerRef, {
        displayName,
        photoURL: resolvedPhotoURL,
        friendCode,
        losses,
        updatedAt: serverTimestamp(),
      });
      return {
        uid,
        displayName,
        photoURL: resolvedPhotoURL,
        friendCode,
        wins,
        losses,
        matchesPlayed,
        queensCovered: existingPlayerData?.queensCovered ?? 0,
        totalPoints: existingPlayerData?.totalPoints ?? 0,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `players/${uid}`);
  }
}

export async function createRoom(params: {
  user: User;
  photoURL?: string;
  mode: GameMode;
  boardStyle?: BoardStyle;
  discStyle?: DiscStyle;
  isPrivate?: boolean;
  opponentType: OpponentType;
  startImmediately?: boolean;
  customCode?: string;
}): Promise<RoomDocument> {
  const {
    user,
    photoURL,
    mode,
    boardStyle = 'classic',
    discStyle = 'wood',
    isPrivate = true,
    opponentType,
    startImmediately = false,
    customCode,
  } = params;

  let roomCode = customCode ? normalizeRoomCode(customCode) : generateRoomCode();
  if (roomCode.length < 4) {
    roomCode = generateRoomCode();
  }

  const existingRef = doc(db, 'rooms', roomCode);
  try {
    const existingSnap = await getDoc(existingRef);
    if (existingSnap.exists()) {
      if (customCode) {
        throw new Error(`Room ${roomCode} already exists. Join it or pick another code.`);
      }
      roomCode = `${roomCode.slice(0, 8)}-${Math.floor(10 + Math.random() * 89)}`;
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('already exists')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, `rooms/${roomCode}`);
  }

  const hostName = sanitizeName(user.displayName, 'Vikram');
  const hostPhoto = sanitizePhoto(photoURL || user.photoURL);
  const hostColor: PlayerColor = pickNextHostColorForNewGame(user.uid);
  const openingTurn: PlayerRole = Math.random() < 0.5 ? 'host' : 'guest';
  const initialBoard = createInitialBoard(mode);
  const status =
    opponentType === 'bot' && startImmediately
      ? ('playing' as const)
      : opponentType === 'bot'
      ? ('setup' as const)
      : ('waiting' as const);

  const payload = {
    roomCode,
    mode,
    boardStyle,
    discStyle,
    isPrivate,
    styleFinalized: true,
    opponentType,
    status,
    hostUid: user.uid,
    hostName,
    hostPhoto,
    guestUid: opponentType === 'bot' ? 'BOT_TARA' : '',
    guestName: opponentType === 'bot' ? 'Tara' : 'Open Seat',
    guestPhoto: opponentType === 'bot' ? STITCH_TARA_AVATAR_URL : '',
    hostColor,
    currentTurn: openingTurn,
    hostScore: 0,
    guestScore: 0,
    hostPocketed: 0,
    guestPocketed: 0,
    queenStatus: 'on_board' as const,
    winnerRole: '' as const,
    winReason: '',
    lastShotSummary:
      opponentType === 'bot'
        ? openingTurn === 'host'
          ? 'You won the toss — break shot ready!'
          : 'Tara won the toss — Tara breaks first!'
        : 'Waiting for opponent to join room',
    turnCount: 0,
    voiceLive: true,
    rematchHostReady: false,
    rematchGuestReady: false,
    boardState: initialBoard,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'rooms', roomCode), payload);
    return payload as unknown as RoomDocument;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomCode}`);
  }
}

export async function updateRoomSetup(
  roomCode: string,
  updates: {
    mode?: GameMode;
    boardStyle?: BoardStyle;
    discStyle?: DiscStyle;
    isPrivate?: boolean;
    styleFinalized?: boolean;
    opponentType?: OpponentType;
    status?: 'setup' | 'waiting' | 'playing';
  }
) {
  const ref = doc(db, 'rooms', roomCode);
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.mode) {
    patch.mode = updates.mode;
    patch.boardState = createInitialBoard(updates.mode);
  }
  if (updates.boardStyle) patch.boardStyle = updates.boardStyle;
  if (updates.discStyle) patch.discStyle = updates.discStyle;
  if (typeof updates.isPrivate === 'boolean') patch.isPrivate = updates.isPrivate;
  if (typeof updates.styleFinalized === 'boolean') {
    patch.styleFinalized = updates.styleFinalized;
  }
  if (updates.opponentType) {
    patch.opponentType = updates.opponentType;
    if (updates.opponentType === 'bot') {
      patch.guestUid = 'BOT_TARA';
      patch.guestName = 'Tara';
      patch.guestPhoto = STITCH_TARA_AVATAR_URL;
      patch.lastShotSummary = 'Tara joined — break shot ready';
    } else {
      patch.guestUid = '';
      patch.guestName = 'Open Seat';
      patch.guestPhoto = '';
      patch.lastShotSummary = 'Waiting for opponent to join room';
    }
  }
  if (updates.status) {
    patch.status = updates.status;
    if (updates.status === 'playing') {
      try {
        const currentSnap = await getDoc(ref);
        const existingRoom = currentSnap.exists()
          ? (currentSnap.data() as Partial<RoomDocument>)
          : undefined;
        const resolvedHostColor: PlayerColor =
          existingRoom?.hostColor ||
          pickNextHostColorForNewGame(existingRoom?.hostUid || '');
        const openingTurn: PlayerRole = Math.random() < 0.5 ? 'host' : 'guest';
        const breakerName =
          openingTurn === 'host'
            ? existingRoom?.hostName || 'Host'
            : existingRoom?.guestName || 'Challenger';
        patch.hostColor = resolvedHostColor;
        patch.currentTurn = openingTurn;
        patch.lastShotSummary = `${breakerName} won the toss & breaks first!`;
      } catch {
        // fallback if room read fails
      }
    }
  }

  try {
    await updateDoc(ref, patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomCode}`);
  }
}

export async function findRoomPreview(roomCode: string): Promise<RoomDocument | null> {
  const code = normalizeRoomCode(roomCode);
  if (!/^[A-Z0-9-]{4,16}$/.test(code)) return null;
  try {
    const snap = await getDoc(doc(db, 'rooms', code));
    if (!snap.exists()) return null;
    return snap.data() as RoomDocument;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `rooms/${code}`);
  }
}

export async function joinRoom(params: {
  roomCode: string;
  user: User;
  photoURL?: string;
}): Promise<RoomDocument> {
  const code = normalizeRoomCode(params.roomCode);
  if (!/^[A-Z0-9-]{4,16}$/.test(code)) {
    throw new Error('Enter a valid room code (4–16 letters, numbers, or hyphens).');
  }

  const ref = doc(db, 'rooms', code);
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `rooms/${code}`);
  }

  if (!snap.exists()) {
    throw new Error(`Room ${code} was not found.`);
  }

  const room = snap.data() as RoomDocument;
  if (room.hostUid === params.user.uid || room.guestUid === params.user.uid) {
    return room;
  }

  if (
    !['setup', 'waiting'].includes(room.status) ||
    room.opponentType !== 'pvp' ||
    room.guestUid !== ''
  ) {
    throw new Error(`Room ${code} is already full or in progress.`);
  }

  const guestName = sanitizeName(params.user.displayName, 'Tara');
  const guestPhoto = sanitizePhoto(params.photoURL || params.user.photoURL);

  try {
    await updateDoc(ref, {
      guestUid: params.user.uid,
      guestName,
      guestPhoto,
      status: 'waiting',
      lastShotSummary: `${guestName} joined the table — customize board & start!`,
      updatedAt: serverTimestamp(),
    });
    return {
      ...room,
      guestUid: params.user.uid,
      guestName,
      guestPhoto,
      status: 'waiting',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${code}`);
  }
}

export async function submitShotResult(
  roomCode: string,
  resolution: TurnResolution,
  nextTurnCount: number
) {
  const ref = doc(db, 'rooms', roomCode);
  try {
    await updateDoc(ref, {
      boardState: resolution.nextBoard,
      currentTurn: resolution.nextTurn,
      hostScore: Math.round(resolution.hostScore),
      guestScore: Math.round(resolution.guestScore),
      hostPocketed: Math.round(resolution.hostPocketed),
      guestPocketed: Math.round(resolution.guestPocketed),
      queenStatus: resolution.nextQueenStatus,
      status: resolution.status,
      winnerRole: resolution.winnerRole,
      winReason: resolution.winReason.slice(0, 140),
      lastShotSummary: resolution.summary.slice(0, 140),
      turnCount: Math.round(nextTurnCount),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomCode}`);
  }
}

export async function forfeitRoomMatch(params: {
  room: RoomDocument;
  myRole: PlayerRole;
  myUid: string;
}) {
  const { room, myRole, myUid } = params;
  const oppRole: PlayerRole = myRole === 'host' ? 'guest' : 'host';
  const myName = sanitizeName(
    myRole === 'host' ? room.hostName : room.guestName,
    'Player'
  );
  const oppName = sanitizeName(
    oppRole === 'host' ? room.hostName : room.guestName,
    'Opponent'
  );
  const winReason = `${myName} exited the match — ${oppName} wins by default.`.slice(0, 140);
  const lastShotSummary = `${myName} quit — ${oppName} wins by default`.slice(0, 140);
  const nextTurnCount = Math.min(500, room.turnCount + 1);

  try {
    await updateDoc(doc(db, 'rooms', room.roomCode), {
      status: 'finished',
      winnerRole: oppRole,
      winReason,
      lastShotSummary,
      turnCount: nextTurnCount,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }

  const resolution: TurnResolution = {
    nextBoard: room.boardState,
    nextTurn: oppRole,
    nextQueenStatus: room.queenStatus,
    hostScore: room.hostScore,
    guestScore: room.guestScore,
    hostPocketed: room.hostPocketed,
    guestPocketed: room.guestPocketed,
    status: 'finished',
    winnerRole: oppRole,
    winReason,
    summary: lastShotSummary,
    foul: false,
    queenEvent: 'none',
  };

  await recordCompletedMatch({
    room,
    resolution,
    myUid,
    finishType: 'forfeit',
  });
}

export async function toggleRoomVoice(roomCode: string, voiceLive: boolean) {
  const ref = doc(db, 'rooms', roomCode);
  try {
    await updateDoc(ref, {
      voiceLive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomCode}`);
  }
}

export async function voteOrResetRematch(params: {
  room: RoomDocument;
  myRole: PlayerRole;
}) {
  const { room, myRole } = params;
  const ref = doc(db, 'rooms', room.roomCode);

  const otherReady =
    room.opponentType === 'bot' ||
    (myRole === 'host' ? room.rematchGuestReady : room.rematchHostReady);

  try {
    if (otherReady) {
      const prevHostColor: PlayerColor = room.hostColor || 'white';
      const nextHostColor: PlayerColor = prevHostColor === 'white' ? 'black' : 'white';
      const openingTurn: PlayerRole = Math.random() < 0.5 ? 'host' : 'guest';
      const breakerName = openingTurn === 'host' ? room.hostName : room.guestName;
      await updateDoc(ref, {
        status: 'playing',
        hostColor: nextHostColor,
        currentTurn: openingTurn,
        hostScore: 0,
        guestScore: 0,
        hostPocketed: 0,
        guestPocketed: 0,
        queenStatus: 'on_board',
        winnerRole: '',
        winReason: '',
        lastShotSummary: `Rematch! ${breakerName} won the toss and breaks first`,
        turnCount: 0,
        rematchHostReady: false,
        rematchGuestReady: false,
        boardState: createInitialBoard(room.mode),
        updatedAt: serverTimestamp(),
      });
    } else if (myRole === 'host') {
      await updateDoc(ref, {
        rematchHostReady: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        rematchGuestReady: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function cancelWaitingRoom(roomCode: string) {
  try {
    await deleteDoc(doc(db, 'rooms', roomCode));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${roomCode}`);
  }
}

export async function sendRoomCheer(params: {
  roomCode: string;
  senderUid: string;
  senderName: string;
  targetName: string;
  cheerType: CheerType;
  message: string;
}) {
  const path = `rooms/${params.roomCode}/cheers`;
  try {
    await addDoc(collection(db, 'rooms', params.roomCode, 'cheers'), {
      senderUid: params.senderUid,
      senderName: sanitizeName(params.senderName, 'Player'),
      targetName: sanitizeName(params.targetName, 'Opponent'),
      cheerType: params.cheerType,
      message: params.message.slice(0, 80),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function recordCompletedMatch(params: {
  room: RoomDocument;
  resolution: TurnResolution;
  myUid: string;
  finishType?: 'normal' | 'forfeit';
}) {
  const { room, resolution, myUid, finishType = 'normal' } = params;
  if (resolution.status !== 'finished' || !resolution.winnerRole) return;

  const matchId = `${room.roomCode}_${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, '');
  const winnerRole = resolution.winnerRole;
  const loserRole: PlayerRole = winnerRole === 'host' ? 'guest' : 'host';
  const winnerName =
    winnerRole === 'host' ? room.hostName : room.guestName;
  const loserName =
    loserRole === 'host' ? room.hostName : room.guestName;

  try {
    await setDoc(doc(db, 'matches', matchId), {
      roomCode: room.roomCode,
      mode: room.mode,
      opponentType: room.opponentType,
      hostUid: room.hostUid,
      hostName: sanitizeName(room.hostName),
      hostPhoto: sanitizePhoto(room.hostPhoto),
      guestUid: room.guestUid,
      guestName: sanitizeName(room.guestName),
      guestPhoto: sanitizePhoto(room.guestPhoto),
      hostScore: Math.round(resolution.hostScore),
      guestScore: Math.round(resolution.guestScore),
      hostPocketed: Math.round(resolution.hostPocketed),
      guestPocketed: Math.round(resolution.guestPocketed),
      queenStatus: resolution.nextQueenStatus,
      winnerRole,
      winnerName: sanitizeName(winnerName),
      loserRole,
      loserName: sanitizeName(loserName),
      finishType,
      winReason: resolution.winReason.slice(0, 140),
      recordedBy: myUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `matches/${matchId}`);
  }

  await recordMyFinishedRoomStats({
    myUid,
    isHost: myUid === room.hostUid,
    winnerRole: resolution.winnerRole,
    queenStatus: resolution.nextQueenStatus,
    myScore: myUid === room.hostUid ? resolution.hostScore : resolution.guestScore,
  });
}

export async function recordMyFinishedRoomStats(params: {
  myUid: string;
  isHost: boolean;
  winnerRole: PlayerRole;
  queenStatus: RoomDocument['queenStatus'];
  myScore: number;
}) {
  const { myUid, isHost, winnerRole, queenStatus, myScore } = params;
  const iWon = (isHost && winnerRole === 'host') || (!isHost && winnerRole === 'guest');
  const iCoveredQueen =
    (isHost && queenStatus === 'covered_host') ||
    (!isHost && queenStatus === 'covered_guest');

  try {
    await updateDoc(doc(db, 'players', myUid), {
      wins: increment(iWon ? 1 : 0),
      losses: increment(iWon ? 0 : 1),
      matchesPlayed: increment(1),
      queensCovered: increment(iCoveredQueen ? 1 : 0),
      totalPoints: increment(Math.round(myScore)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `players/${myUid}`);
  }
}

export async function fetchOpenWaitingRooms(): Promise<RoomDocument[]> {
  try {
    const q = query(
      collection(db, 'rooms'),
      where('status', '==', 'waiting'),
      limit(16)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as RoomDocument)
      .filter((r) => !r.isPrivate)
      .sort((a, b) => {
        const at = (a.createdAt as { seconds?: number })?.seconds || 0;
        const bt = (b.createdAt as { seconds?: number })?.seconds || 0;
        return bt - at;
      })
      .slice(0, 8);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'rooms');
  }
}

export async function fetchMyRecentMatches(uid: string): Promise<MatchRecord[]> {
  try {
    const qHost = query(
      collection(db, 'matches'),
      where('hostUid', '==', uid),
      limit(50)
    );
    const qGuest = query(
      collection(db, 'matches'),
      where('guestUid', '==', uid),
      limit(50)
    );
    const [hostSnap, guestSnap] = await Promise.all([getDocs(qHost), getDocs(qGuest)]);
    const map = new Map<string, MatchRecord>();
    hostSnap.docs.forEach((d) => map.set(d.id, { id: d.id, ...(d.data() as MatchRecord) }));
    guestSnap.docs.forEach((d) => map.set(d.id, { id: d.id, ...(d.data() as MatchRecord) }));
    return Array.from(map.values())
      .sort((a, b) => {
        const at = (a.createdAt as { seconds?: number })?.seconds || 0;
        const bt = (b.createdAt as { seconds?: number })?.seconds || 0;
        return bt - at;
      })
      .slice(0, 30);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'matches');
  }
}

export async function fetchLeaderboard(): Promise<PlayerPublicStats[]> {
  try {
    const q = query(
      collection(db, 'players'),
      orderBy('wins', 'desc'),
      limit(12)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PlayerPublicStats);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'players');
  }
}

export async function fetchMyFriends(uid: string): Promise<FriendEntry[]> {
  try {
    const q = query(
      collection(db, 'players', uid, 'friends'),
      orderBy('createdAt', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FriendEntry);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `players/${uid}/friends`);
  }
}

export async function addFriendByCode(
  myUid: string,
  rawFriendCode: string
): Promise<FriendEntry> {
  const code = normalizeFriendCode(rawFriendCode);
  if (!/^BR-[A-Z0-9]{4,8}$/.test(code)) {
    throw new Error('Enter a valid UID like BR-5049.');
  }

  try {
    const q = query(
      collection(db, 'players'),
      where('friendCode', '==', code),
      limit(1)
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      throw new Error(`No Carrom Strike player found with UID ${code}.`);
    }
    const target = snap.docs[0].data() as PlayerPublicStats;
    if (target.uid === myUid) {
      throw new Error('That is your own Unique UID.');
    }

    const entry: FriendEntry = {
      uid: target.uid,
      friendCode: target.friendCode || code,
      displayName: sanitizeName(target.displayName, 'Player'),
      photoURL: sanitizePhoto(target.photoURL),
    };

    await setDoc(doc(db, 'players', myUid, 'friends', target.uid), {
      ...entry,
      createdAt: serverTimestamp(),
    });

    return entry;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Enter a valid UID') ||
        error.message.includes('No Carrom Strike player') ||
        error.message.includes('your own Unique UID'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `players/${myUid}/friends`);
  }
}

export async function ensureFriendAddedByUid(params: {
  myUid: string;
  friendUid: string;
  fallbackName?: string;
  fallbackPhoto?: string;
}): Promise<FriendEntry | null> {
  const { myUid, friendUid, fallbackName, fallbackPhoto } = params;
  if (!myUid || !friendUid || friendUid === myUid || friendUid === 'BOT_TARA') {
    return null;
  }

  try {
    const existingFriend = await getDoc(
      doc(db, 'players', myUid, 'friends', friendUid)
    );
    if (existingFriend.exists()) {
      return existingFriend.data() as FriendEntry;
    }

    const playerSnap = await getDoc(doc(db, 'players', friendUid));
    const playerData = playerSnap.exists()
      ? (playerSnap.data() as Partial<PlayerPublicStats>)
      : null;

    const friendCode =
      playerData?.friendCode || generateFriendCode(friendUid);
    const displayName = sanitizeName(
      playerData?.displayName || fallbackName,
      'Carrom Player'
    );
    const photoURL = sanitizePhoto(playerData?.photoURL || fallbackPhoto);

    const entry: FriendEntry = {
      uid: friendUid,
      friendCode,
      displayName,
      photoURL,
    };

    await setDoc(doc(db, 'players', myUid, 'friends', friendUid), {
      ...entry,
      createdAt: serverTimestamp(),
    });

    return entry;
  } catch {
    return null;
  }
}

export async function publishLiveTurnState(
  roomCode: string,
  state: Omit<RoomLiveTurn, 'updatedAt'>
): Promise<void> {
  try {
    await setDoc(doc(db, 'rooms', roomCode, 'live', 'turn'), {
      actorUid: state.actorUid,
      actorRole: state.actorRole,
      turnCount: Math.max(0, Math.min(500, Math.round(state.turnCount))),
      strikerX: Math.max(100, Math.min(500, Math.round(state.strikerX * 100) / 100)),
      aimAngleRad: Math.max(-7, Math.min(7, Math.round(state.aimAngleRad * 1000) / 1000)),
      aimPowerPct: Math.max(0, Math.min(100, Math.round(state.aimPowerPct))),
      isAiming: Boolean(state.isAiming),
      shotSeq: Math.max(0, Math.min(100000, Math.round(state.shotSeq))),
      shotVx: Math.max(-40, Math.min(40, Math.round(state.shotVx * 1000) / 1000)),
      shotVy: Math.max(-40, Math.min(40, Math.round(state.shotVy * 1000) / 1000)),
      shotStrikerX: Math.max(100, Math.min(500, Math.round(state.shotStrikerX * 100) / 100)),
      shotStrikerY: Math.max(80, Math.min(520, Math.round(state.shotStrikerY * 100) / 100)),
      shotTurnCount: Math.max(0, Math.min(500, Math.round(state.shotTurnCount))),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal transient live sync failure
  }
}

export async function sendGameInvite(params: {
  kind: 'match' | 'friend';
  roomCode?: string;
  mode: GameMode;
  fromUid: string;
  fromName: string;
  fromPhoto?: string;
  toUid: string;
  toName: string;
}): Promise<GameInvite> {
  const { kind, roomCode = '', mode, fromUid, fromName, fromPhoto, toUid, toName } = params;
  if (!fromUid || !toUid || fromUid === toUid || toUid === 'BOT_TARA') {
    throw new Error('Select a valid player to invite.');
  }

  const inviteId = `inv_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`.replace(/[^a-zA-Z0-9_-]/g, '');

  const payload = {
    inviteId,
    kind,
    roomCode: kind === 'match' ? normalizeRoomCode(roomCode) : '',
    mode,
    fromUid,
    fromName: sanitizeName(fromName, 'Player'),
    fromPhoto: sanitizePhoto(fromPhoto),
    toUid,
    toName: sanitizeName(toName, 'Friend'),
    status: 'pending' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'invites', inviteId), payload);
    return payload as unknown as GameInvite;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `invites/${inviteId}`);
  }
}

export async function respondToInvite(
  inviteId: string,
  status: 'accepted' | 'declined' | 'cancelled'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'invites', inviteId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invites/${inviteId}`);
  }
}
