import { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  STITCH_TARA_AVATAR_URL,
  type FriendEntry,
  type OpponentType,
  type PlayerPublicStats,
} from '../types/carrom';
import { PlayerAvatar } from './PlayerAvatar';
import { StitchBottomNav, StitchTopHeader, type AppNavTab } from './StitchHeaderAndNav';

interface FriendCircleViewProps {
  user: User;
  myStats: PlayerPublicStats | null;
  friends: FriendEntry[];
  clubPlayers: PlayerPublicStats[];
  onAddFriendByCode: (
    code: string,
    optimisticMember?: PlayerPublicStats
  ) => Promise<FriendEntry>;
  onChallenge: (opponentType: OpponentType) => Promise<void>;
  onInviteFriend: (friend: FriendEntry) => Promise<void>;
  onOpenSettings: () => void;
  onSelectNavTab: (tab: AppNavTab) => void;
}

export function FriendCircleView({
  user,
  myStats,
  friends,
  clubPlayers,
  onAddFriendByCode,
  onChallenge,
  onInviteFriend,
  onOpenSettings,
  onSelectNavTab,
}: FriendCircleViewProps) {
  const [uidInput, setUidInput] = useState('');
  const [uidStatus, setUidStatus] = useState('');
  const [uidError, setUidError] = useState(false);
  const [adding, setAdding] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [sharedLink, setSharedLink] = useState(false);
  const [recentlyAddedName, setRecentlyAddedName] = useState('');
  const [sentChallengeId, setSentChallengeId] = useState<string | null>(null);
  const uidInputRef = useRef<HTMLInputElement | null>(null);

  const displayName = myStats?.displayName || user.displayName || 'Vikram Rao';
  const myFriendCode = myStats?.friendCode || 'BR-8492';

  const handleCopyUid = () => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(myFriendCode).catch(() => {});
    }
    setCopiedUid(true);
    setTimeout(() => setCopiedUid(false), 1500);
  };

  const handleShareFriendInvite = () => {
    const url = `${window.location.origin}?friend=${encodeURIComponent(myFriendCode)}`;
    if (navigator.share) {
      navigator
        .share({
          title: 'Add me on Carrom Strike',
          text: `Add me to your Carrom Strike Friend Circle! UID: ${myFriendCode}`,
          url,
        })
        .catch(() => {});
    } else if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    setSharedLink(true);
    setTimeout(() => setSharedLink(false), 2000);
  };

  const markFriendAddedNow = (name: string, code: string) => {
    setUidError(false);
    setUidStatus(`Friend Added: ${name} (${code}) is now in Your Circle!`);
    setRecentlyAddedName(name);
    setTimeout(() => {
      setRecentlyAddedName((curr) => (curr === name ? '' : curr));
    }, 3500);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = uidInput.trim().toUpperCase();
    if (!raw) {
      setUidError(true);
      setUidStatus('Enter a player UID like BR-5049 to add to your circle.');
      return;
    }
    setAdding(true);
    setUidError(false);
    try {
      const added = await onAddFriendByCode(raw);
      markFriendAddedNow(added.displayName, added.friendCode);
      setUidInput('');
    } catch (err) {
      setUidError(true);
      setUidStatus(
        err instanceof Error ? err.message : 'Unable to add player with that UID.'
      );
    } finally {
      setAdding(false);
    }
  };

  const handleChallengeClick = async (
    id: string,
    opponentType: OpponentType,
    friend?: FriendEntry
  ) => {
    setSentChallengeId(id);
    if (friend) {
      await onInviteFriend(friend);
    } else {
      await onChallenge(opponentType);
    }
    setTimeout(() => setSentChallengeId(null), 1500);
  };

  // Merge added friends + other registered club members not yet in friends list
  const otherClubMembers = clubPlayers.filter(
    (p) => p.uid !== user.uid && !friends.some((f) => f.uid === p.uid)
  );

  return (
    <div className="min-h-screen stitch-shell bg-light-surface dark:bg-dark-surface flex flex-col justify-between">
      <StitchTopHeader
        displayName={displayName}
        photoURL={myStats?.photoURL || user.photoURL || undefined}
        onOpenSettings={onOpenSettings}
      />

      <main className="flex-1 px-page-margin py-gutter-sm flex flex-col gap-gutter-lg pb-gutter-lg">
        {/* Voice Lounge Banner */}
        <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex flex-col gap-gutter-md">
          <div className="flex items-start justify-between gap-gutter-sm">
            <div className="flex flex-col gap-gutter-xs">
              <span className="inline-flex items-center gap-1 text-light-primary dark:text-dark-primary font-label text-label-sm">
                <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                  graphic_eq
                </span>
                <span>Circle Voice Lounge</span>
              </span>
              <h1 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                Friends online now
              </h1>
            </div>
            <span className="shrink-0 px-2.5 py-1 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-label-sm">
              {friends.length + 1} Active
            </span>
          </div>

          <div className="flex items-center gap-gutter-sm">
            <button
              type="button"
              onClick={() => uidInputRef.current?.focus()}
              className="flex-1 inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-3 rounded-md bg-light-primary text-light-on-primary font-label text-label-lg shadow-sm hover:bg-light-primary-container active:scale-95 transition-transform duration-state-change ease-state-change"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                person_add
              </span>
              <span>Add Google Friend</span>
            </button>
          </div>
        </section>

        {/* Add Friend by Unique UID */}
        <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-1.5">
              <span
                className="material-symbols-outlined text-title-md text-light-primary dark:text-dark-primary"
                aria-hidden="true"
              >
                badge
              </span>
              <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                Add by Unique UID
              </h2>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCopyUid}
                className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono text-label-sm hover:text-light-primary dark:hover:text-dark-primary transition-colors"
              >
                <span>{copiedUid ? 'Copied!' : `UID: ${myFriendCode}`}</span>
                <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                  content_copy
                </span>
              </button>
              <button
                type="button"
                onClick={handleShareFriendInvite}
                className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-label-sm hover:bg-light-primary/20 transition-colors"
              >
                <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                  share
                </span>
                <span>{sharedLink ? 'Link Copied!' : 'Invite Link'}</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleAddSubmit} className="flex items-center gap-gutter-sm">
            <label htmlFor="uid-input" className="sr-only">
              Enter player unique UID
            </label>
            <input
              ref={uidInputRef}
              id="uid-input"
              type="text"
              maxLength={12}
              value={uidInput}
              onChange={(e) => setUidInput(e.target.value.toUpperCase())}
              placeholder="e.g. BR-5049"
              className="flex-1 min-w-0 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-2.5 font-mono text-body-md text-light-on-surface dark:text-dark-on-surface uppercase placeholder:normal-case placeholder:text-light-on-surface-variant/70 focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
            />
            <button
              type="submit"
              disabled={adding}
              className="shrink-0 inline-flex items-center gap-1 px-4 py-2.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container active:scale-95 disabled:opacity-60 transition-transform duration-state-change ease-state-change"
            >
              <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                person_add
              </span>
              <span>{adding ? 'Adding...' : 'Add UID'}</span>
            </button>
          </form>

          {uidStatus && (
            <p
              className={`font-body text-body-sm ${
                uidError
                  ? 'text-light-error dark:text-dark-error'
                  : 'text-light-primary dark:text-dark-primary font-medium'
              }`}
            >
              {uidStatus}
            </p>
          )}
        </section>

        {/* Circle List */}
        <section className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              Your Circle
            </h2>
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {friends.length + 1} friends
            </span>
          </div>

          <div className="flex flex-col gap-gutter-sm">
            {recentlyAddedName && (
              <div
                role="status"
                className="rounded-lg bg-light-primary/15 dark:bg-dark-primary/20 border border-light-primary/40 dark:border-dark-primary/40 px-3 py-2 flex items-center gap-2 text-light-primary dark:text-dark-primary font-label text-label-md"
              >
                <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                  check_circle
                </span>
                <span>Friend Added: {recentlyAddedName} is ready to play!</span>
              </div>
            )}

            {/* Tara AI */}
            <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex items-center justify-between gap-gutter-sm">
              <div className="flex items-center gap-gutter-sm min-w-0">
                <div className="relative shrink-0">
                  <img
                    src={STITCH_TARA_AVATAR_URL}
                    alt="Tara"
                    className="stitch-avatar-md rounded-full object-cover"
                  />
                  <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-success ring-2 ring-light-surface-container-lowest dark:ring-dark-surface-container" />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                    Tara (Club AI)
                  </span>
                  <span className="font-body text-body-sm text-light-primary dark:text-dark-primary truncate">
                    Voice ready · Practice Partner
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleChallengeClick('tara', 'bot')}
                className="shrink-0 px-3.5 py-1.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition-colors duration-state-change ease-state-change"
              >
                <span>{sentChallengeId === 'tara' ? 'Opening...' : 'Challenge'}</span>
              </button>
            </div>

            {/* Real Added Friends */}
            {friends.map((friend) => (
              <div
                key={friend.uid}
                className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex items-center justify-between gap-gutter-sm"
              >
                <div className="flex items-center gap-gutter-sm min-w-0">
                  <div className="relative shrink-0">
                    <PlayerAvatar
                      src={friend.photoURL}
                      name={friend.displayName}
                      sizeClass="stitch-avatar-md"
                    />
                    <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-success ring-2 ring-light-surface-container-lowest dark:ring-dark-surface-container" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                      {friend.displayName}
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                      Friend Added · {friend.friendCode}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleChallengeClick(friend.uid, 'pvp', friend)}
                  className="shrink-0 px-3.5 py-1.5 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-variant dark:hover:bg-dark-surface-variant transition-colors duration-state-change ease-state-change"
                >
                  <span>{sentChallengeId === friend.uid ? 'Invited!' : 'Challenge'}</span>
                </button>
              </div>
            ))}

            {/* Club Members Directory for quick adding */}
            {otherClubMembers.length > 0 && (
              <div className="pt-2 flex flex-col gap-gutter-sm">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Club Players (Add by UID)
                </span>
                {otherClubMembers.slice(0, 5).map((member) => (
                  <div
                    key={member.uid}
                    className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-gutter-md flex items-center justify-between gap-gutter-sm"
                  >
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <PlayerAvatar
                        src={member.photoURL}
                        name={member.displayName}
                        sizeClass="stitch-avatar-md"
                      />
                      <div className="flex flex-col min-w-0">
                        <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                          {member.displayName}
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                          {member.wins}W – {member.losses ?? Math.max(0, member.matchesPlayed - member.wins)}L · {member.friendCode}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        markFriendAddedNow(member.displayName, member.friendCode);
                        onAddFriendByCode(member.friendCode, member).catch((err) => {
                          setUidError(true);
                          setUidStatus(
                            err instanceof Error ? err.message : 'Unable to add.'
                          );
                        });
                      }}
                      className="shrink-0 px-3 py-1 rounded-full bg-light-primary/15 text-light-primary dark:text-dark-primary font-label text-label-sm hover:bg-light-primary/25"
                    >
                      Add
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>

      <StitchBottomNav activeTab="circle" onSelectTab={onSelectNavTab} />
    </div>
  );
}
