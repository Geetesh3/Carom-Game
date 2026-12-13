# Security Specification — BoardRoom Carrom

## 1. Data Invariants

1. **PII Isolation**: `/users/{userId}` holds user email and private identity fields and may only be read, created, or updated by `request.auth.uid == userId` with verified email. `/players/{playerId}` contains only non-PII public leaderboard stats (`uid`, `displayName`, `photoURL`, `wins`, `matchesPlayed`, `queensCovered`, `totalPoints`, `updatedAt`).
2. **Room Ownership & Membership**: Only authenticated, email-verified users can create `/rooms/{roomId}` with `hostUid == request.auth.uid`. Only room participants (`hostUid` or `guestUid`) may play shots, toggle table voice status, send cheers in `/rooms/{roomId}/cheers/{cheerId}`, or vote/trigger a rematch.
3. **Terminal State Locking**: Once a room reaches `status == 'finished'`, scores (`hostScore`, `guestScore`), pocket counts, `queenStatus`, `winnerRole`, and `winReason` cannot be altered directly. Only `rematchHostReady` / `rematchGuestReady` votes or a full `isRematchResetAction` (which zeroes scores and sets `status = 'playing'`) are permitted.
4. **Master Gate on Subcollections**: `/rooms/{roomId}/cheers/{cheerId}`, `/rooms/{roomId}/live/{liveId}`, and `/rooms/{roomId}/voice/{peerRole}` require `get(/databases/$(database)/documents/rooms/$(roomId))` to verify the actor is currently either `hostUid` or `guestUid` (and matching `peerRole` for voice signaling) of that room.
5. **Invite Isolation & State Integrity**: `/invites/{inviteId}` can only be read by `fromUid` or `toUid`, created only by verified `fromUid` for an existing room/player, and transitioned from `'pending'` only by `toUid` (`accepted`/`declined`) or `fromUid` (`cancelled`).
6. **Immutable Match Records**: `/matches/{matchId}` records can only be created by a participant (`hostUid` or `guestUid`), read by a participant (`hostUid` or `guestUid`), and never updated or deleted.
7. **Temporal Integrity & Bounded Payloads**: All `createdAt` and `updatedAt` timestamps must equal `request.time`. All strings, IDs, scores, SDP payloads, ICE candidate lists, and `boardState` arrays (max 19 pieces) are strictly bounded.

## 2. Dirty Dozen Attack Payloads

1. **Identity Spoofing on User Private Profile**: Create `/users/victim_uid` while signed in as `attacker_uid` (`uid: "victim_uid"`). Expected: `PERMISSION_DENIED`.
2. **Shadow Field Injection on Player Public Stats**: Create `/players/attacker_uid` with extra ghost field `isAdmin: true`. Expected: `PERMISSION_DENIED`.
3. **Unverified Email Write**: Write to `/rooms/KRM-999` with `request.auth.token.email_verified == false`. Expected: `PERMISSION_DENIED`.
4. **ID Poisoning on Room Path**: Create `/rooms/invalid room id with spaces and $$$` (> 128 chars or invalid regex). Expected: `PERMISSION_DENIED`.
5. **Non-Participant Shot Hijack**: Update `boardState` and `hostScore` on `/rooms/KRM-482` while signed in as a 3rd user neither `hostUid` nor `guestUid`. Expected: `PERMISSION_DENIED`.
6. **Post-Victory Score Tampering (Terminal State Bypass)**: Update `hostScore` or `winnerRole` on `/rooms/KRM-482` while `status == 'finished'`. Expected: `PERMISSION_DENIED`.
7. **Timestamp Backdating**: Create `/rooms/KRM-777` with `createdAt` set to a client-chosen past timestamp instead of `request.time`. Expected: `PERMISSION_DENIED`.
8. **Unbounded Board State DoS**: Update `boardState` with 500 pieces instead of max 19 pieces. Expected: `PERMISSION_DENIED`.
9. **Unauthorized Cheer Injection (Master Gate Bypass)**: Create `/rooms/KRM-482/cheers/c1` as an outsider who is neither `hostUid` nor `guestUid`. Expected: `PERMISSION_DENIED`.
10. **Match History Forgery**: Create `/matches/m1` where `recordedBy == request.auth.uid` but neither `hostUid` nor `guestUid` matches `request.auth.uid`. Expected: `PERMISSION_DENIED`.
11. **Match History Mutation**: Update `winnerRole` on an existing `/matches/m1` document. Expected: `PERMISSION_DENIED`.
12. **Blanket List Scraping on Private Users / Matches**: Run `list` query on `/users` or `/matches` without filtering to own participant UID. Expected: `PERMISSION_DENIED`.
