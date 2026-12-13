/**
 * Security Rules Specification Verification Suite (Dirty Dozen Invariants)
 * Validates all 12 adversarial payloads against firestore.rules policy constraints.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on User Private Profile',
    collection: '/users/victim_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'victim_uid', email: 'victim@example.com', displayName: 'Spoofer' },
  },
  {
    id: 2,
    name: 'Shadow Field Injection on Player Public Stats',
    collection: '/players/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'attacker_uid', displayName: 'Attacker', wins: 99, isAdmin: true },
  },
  {
    id: 3,
    name: 'Unverified Email Write',
    collection: '/rooms/KRM-999',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { roomCode: 'KRM-999', emailVerified: false },
  },
  {
    id: 4,
    name: 'ID Poisoning on Room Path',
    collection: '/rooms/bad$room$id',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { roomCode: 'bad$room$id' },
  },
  {
    id: 5,
    name: 'Non-Participant Shot Hijack',
    collection: '/rooms/KRM-482',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { hostScore: 29, currentTurn: 'guest' },
  },
  {
    id: 6,
    name: 'Post-Victory Score Tampering',
    collection: '/rooms/KRM-482',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'finished', hostScore: 99, winnerRole: 'host' },
  },
  {
    id: 7,
    name: 'Timestamp Backdating',
    collection: '/rooms/KRM-777',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { roomCode: 'KRM-777', createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 8,
    name: 'Unbounded Board State DoS',
    collection: '/rooms/KRM-482',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { boardStateCount: 500 },
  },
  {
    id: 9,
    name: 'Unauthorized Cheer Injection',
    collection: '/rooms/KRM-482/cheers/c1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { senderUid: 'outsider_uid', cheerType: 'gg', message: 'Intruder' },
  },
  {
    id: 10,
    name: 'Match History Forgery',
    collection: '/matches/m1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { hostUid: 'alice', guestUid: 'bob', recordedBy: 'mallory' },
  },
  {
    id: 11,
    name: 'Match History Mutation',
    collection: '/matches/m1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { winnerRole: 'guest' },
  },
  {
    id: 12,
    name: 'Blanket List Scraping on Matches',
    collection: '/matches',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    payload: { filter: 'none' },
  },
];
