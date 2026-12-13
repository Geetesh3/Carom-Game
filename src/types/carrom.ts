export type PieceType = 'white' | 'black' | 'queen';

export interface BoardPiece {
  id: string;
  type: PieceType;
  x: number;
  y: number;
  pocketed: boolean;
}

export type GameMode = 'classic' | 'disc-pool' | 'freestyle';
export type BoardStyle = 'classic' | 'emerald' | 'royal';
export type DiscStyle = 'wood' | 'pearl' | 'tourney';
export type OpponentType = 'pvp' | 'bot' | 'local';
export type RoomStatus = 'setup' | 'waiting' | 'playing' | 'finished';
export type PlayerRole = 'host' | 'guest';
export type PlayerColor = 'white' | 'black';
export type QueenStatus =
  | 'on_board'
  | 'pending_host'
  | 'pending_guest'
  | 'covered_host'
  | 'covered_guest';

export type CheerType = 'gg' | 'queen' | 'glitter' | 'rematch' | 'emoji';

export interface RoomDocument {
  roomCode: string;
  mode: GameMode;
  boardStyle: BoardStyle;
  discStyle: DiscStyle;
  isPrivate: boolean;
  styleFinalized: boolean;
  opponentType: OpponentType;
  status: RoomStatus;
  hostUid: string;
  hostName: string;
  hostPhoto?: string;
  guestUid: string;
  guestName: string;
  guestPhoto?: string;
  hostColor?: PlayerColor;
  currentTurn: PlayerRole;
  hostScore: number;
  guestScore: number;
  hostPocketed: number;
  guestPocketed: number;
  queenStatus: QueenStatus;
  winnerRole: '' | PlayerRole;
  winReason: string;
  lastShotSummary: string;
  turnCount: number;
  voiceLive: boolean;
  rematchHostReady: boolean;
  rematchGuestReady: boolean;
  boardState: BoardPiece[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RoomCheer {
  id?: string;
  senderUid: string;
  senderName: string;
  targetName: string;
  cheerType: CheerType;
  message: string;
  createdAt?: unknown;
}

export interface MatchRecord {
  id?: string;
  roomCode: string;
  mode: GameMode;
  opponentType: OpponentType;
  hostUid: string;
  hostName: string;
  hostPhoto?: string;
  guestUid: string;
  guestName: string;
  guestPhoto?: string;
  hostScore: number;
  guestScore: number;
  hostPocketed: number;
  guestPocketed: number;
  queenStatus: QueenStatus;
  winnerRole: PlayerRole;
  winnerName: string;
  loserRole?: PlayerRole;
  loserName?: string;
  finishType?: 'normal' | 'forfeit';
  winReason: string;
  recordedBy: string;
  createdAt?: unknown;
}

export interface PlayerPublicStats {
  uid: string;
  displayName: string;
  photoURL?: string;
  friendCode: string;
  wins: number;
  losses?: number;
  matchesPlayed: number;
  queensCovered: number;
  totalPoints: number;
  updatedAt?: unknown;
}

export interface FriendEntry {
  uid: string;
  friendCode: string;
  displayName: string;
  photoURL?: string;
  createdAt?: unknown;
}

export interface AudioSettingsPrefs {
  autoJoinVoice: boolean;
  noiseCancellation: boolean;
  sfxVolume: number; // 0..100
  hapticsEnabled: boolean;
  ambientSoundsEnabled: boolean;
  victoryFanfareEnabled: boolean;
}

export interface RoomLiveTurn {
  actorUid: string;
  actorRole: PlayerRole;
  turnCount: number;
  strikerX: number;
  aimAngleRad: number;
  aimPowerPct: number;
  isAiming: boolean;
  shotSeq: number;
  shotVx: number;
  shotVy: number;
  shotStrikerX: number;
  shotStrikerY: number;
  shotTurnCount: number;
  updatedAt?: unknown;
}

export interface RoomVoiceSignal {
  uid: string;
  role: PlayerRole;
  sessionId: string;
  sdpType: '' | 'offer' | 'answer';
  sdp: string;
  candidates: string[];
  micActive: boolean;
  speaking: boolean;
  updatedAt?: unknown;
}

export type VoiceConnectionStatus =
  | 'off'
  | 'bot-ready'
  | 'connecting'
  | 'connected'
  | 'mic-denied'
  | 'unsupported';

export interface GameInvite {
  inviteId: string;
  kind: 'match' | 'friend';
  roomCode: string;
  mode: GameMode;
  fromUid: string;
  fromName: string;
  fromPhoto?: string;
  toUid: string;
  toName: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function formatModeLabel(mode: GameMode): string {
  if (mode === 'disc-pool') return 'Disc Pool';
  if (mode === 'freestyle') return 'Freestyle';
  return 'Classic';
}

export function formatBoardStyleLabel(style: BoardStyle): string {
  if (style === 'emerald') return 'Emerald';
  if (style === 'royal') return 'Royal';
  return 'Maple';
}

export function formatDiscStyleLabel(style: DiscStyle): string {
  if (style === 'pearl') return 'Pearl';
  if (style === 'tourney') return 'Tourney';
  return 'Wood';
}

export const STITCH_HERO_BOARD_URL =
  'https://lh3.googleusercontent.com/aida/ALJJyrDSK0gKJ6pCe6QaE1eK_Jve8ql0wJPCaoaQILohgbgdyhcwVy-0cZ3dVvZJy-iRk_0ft4pND6vXAYnyF8LdJu3yQM1mkrBSWqBhhY-23OD7kskNNjh_GLRElM6sXex2_pG9a0LG5VRJvkWQ9pkv0lD025Td_mnj3OB6pSDBjmyEIUKGkNXV8FJrDx9d4EmQcGolz8YZSltVgjpP-E3xKjHpr1Vv16JkaTw-j_NzcAUiekxxhARdXY8whpu7';

export const STITCH_AVATAR_URL =
  'https://lh3.googleusercontent.com/aida/ALJJyrB7vUsg92G42j0Uao0Dy9eOJn2-yKEpwQx5rKwnbDrxmj6C86jy9aS3vMWsAOFl3Ium-eMd5mtvfZPg68MioUCSQYAurOzHY2fCJQLZqTqNLo03pwmXz1KmneWSbMEmYfdjrUIQJR8t7npsowCU-n8n-VBRKKwzR1PhUlX0_6U5Fl8flIFre5Jz1mB6RsJByvC7BOu1Jsu-9qkDIm7hVYAUdIDbRixInsHuXmSc64b-52T1mfvoKw';

export const STITCH_TARA_AVATAR_URL =
  'https://lh3.googleusercontent.com/aida/ALJJyrCgvzoLxfP2RCWz1zwYaOKu6_UhgSqtXpn75usfWTLZlTdeMw4OEh2XmIJDeT0_AyG3MVGmQ-Y0328CCrKPEN7IIrxC1Rcbh6PunqggvGdq_91MFxaI7ipbyx0hTasLMngAUqTsI-WL2lcRvb9zvYMgpPSymgtDDfsBGJzntSvUYFAJKAGjGt-2NPiWRmykmtMPRjEzg0N3RaAACX8K3F8WuNHxUPKuEDwP4ueCbuDYQLNGqQ';

export const STITCH_NEIL_AVATAR_URL =
  'https://lh3.googleusercontent.com/aida/ALJJyrCl42GzqvXgpGhdqRc2hDty96_jl9hPo2I0dszHh3dlzMH51oZ2Z9ptn5gXMdxm2BLqSxS-C4dkHTamhpJUDB0mayQ__B8VjVah6_4XAPb0ymarI8GSXemgJMIs57H74L8ZJm56mTKSvTXZ_LaqCHK6mXGf0dUDSp1YgQebMGK7t3x9NIa4DsYnb2Ba-geCnV5GFQaRu3LeCc5cfRw1JtMtNfMNg2TK7ke4-J55AYfCCpjQGZY';
