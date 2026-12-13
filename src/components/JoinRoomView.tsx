import { useEffect, useState } from 'react';
import {
  formatBoardStyleLabel,
  formatModeLabel,
  type RoomDocument,
} from '../types/carrom';
import { findRoomPreview, normalizeRoomCode } from '../services/roomService';
import { PlayerAvatar } from './PlayerAvatar';

interface JoinRoomViewProps {
  initialCode?: string;
  actionError: string;
  onBack: () => void;
  onJoinRoom: (roomCode: string) => Promise<void>;
}

export function JoinRoomView({
  initialCode = '',
  actionError,
  onBack,
  onJoinRoom,
}: JoinRoomViewProps) {
  const [codeInput, setCodeInput] = useState(initialCode);
  const [previewRoom, setPreviewRoom] = useState<RoomDocument | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [joining, setJoining] = useState(false);
  const [lookupError, setLookupError] = useState('');

  useEffect(() => {
    const normalized = normalizeRoomCode(codeInput);
    if (normalized.length < 4) {
      setPreviewRoom(null);
      setLookupError('');
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLookingUp(true);
      setLookupError('');
      try {
        const found = await findRoomPreview(normalized);
        if (!cancelled) {
          setPreviewRoom(found);
          if (!found) {
            setLookupError(`No active room found with code ${normalized}.`);
          }
        }
      } catch {
        if (!cancelled) {
          setPreviewRoom(null);
        }
      } finally {
        if (!cancelled) setLookingUp(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [codeInput]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeRoomCode(codeInput);
    if (!normalized || joining) return;
    setJoining(true);
    try {
      await onJoinRoom(normalized);
    } finally {
      setJoining(false);
    }
  };

  const seatCount = previewRoom
    ? previewRoom.guestUid
      ? '2 / 2 players'
      : '1 / 2 players'
    : 'Enter code';

  return (
    <div className="min-h-screen stitch-shell bg-light-surface dark:bg-dark-surface px-page-margin py-gutter-lg flex flex-col justify-between gap-gutter-lg">
      {/* Contextual Header */}
      <header className="flex items-center justify-between gap-gutter-sm">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to lobby"
          className="inline-flex items-center justify-center stitch-icon-btn rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors"
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            arrow_back
          </span>
        </button>

        <h1 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
          Join Private Room
        </h1>

        <span className="stitch-icon-btn" aria-hidden="true" />
      </header>

      <form onSubmit={handleJoin} className="flex-1 flex flex-col justify-between gap-gutter-lg">
        <div className="flex flex-col gap-gutter-lg">
          {actionError && (
            <div
              role="alert"
              className="rounded-lg bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container px-3 py-2 text-body-sm font-medium"
            >
              {actionError}
            </div>
          )}

          {/* Code Input Card */}
          <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex flex-col gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <label
                htmlFor="room-code-input"
                className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
              >
                Enter 6-Character Room Code
              </label>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Ask your friend for their private Carrom Strike invite code.
              </p>
            </div>

            <input
              id="room-code-input"
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(normalizeRoomCode(e.target.value))}
              maxLength={16}
              placeholder="KRM-482"
              className="w-full px-gutter-md py-3.5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-code text-center text-light-on-surface dark:text-dark-on-surface uppercase tracking-widest focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
            />
          </section>

          {/* Found Room Preview */}
          <section className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-gutter-md flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-light-primary dark:text-dark-primary font-label text-label-sm">
                <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                  lock
                </span>
                <span>
                  {lookingUp
                    ? 'Searching Room...'
                    : previewRoom
                    ? previewRoom.isPrivate
                      ? 'Private Room Found'
                      : 'Open Room Found'
                    : 'Room Preview'}
                </span>
              </span>
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {seatCount}
              </span>
            </div>

            {previewRoom ? (
              <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container p-3 flex items-center justify-between gap-gutter-sm">
                <div className="flex items-center gap-gutter-sm min-w-0">
                  <PlayerAvatar
                    src={previewRoom.hostPhoto}
                    name={previewRoom.hostName}
                    sizeClass="stitch-avatar-md"
                    className="ring-2 ring-light-primary dark:ring-dark-primary"
                  />
                  <div className="flex flex-col min-w-0">
                    <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                      {previewRoom.hostName}&apos;s Room
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                      {formatModeLabel(previewRoom.mode)} ·{' '}
                      {formatBoardStyleLabel(previewRoom.boardStyle)} Board
                    </span>
                  </div>
                </div>
                <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-variant dark:bg-dark-surface-variant text-light-primary dark:text-dark-primary font-label text-label-sm">
                  <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                    {previewRoom.voiceLive ? 'mic' : 'mic_off'}
                  </span>
                  <span>Voice</span>
                </span>
              </div>
            ) : (
              <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container p-3 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {lookupError ||
                  'Type a code like KRM-482 to preview the host, mode, and board theme.'}
              </div>
            )}
          </section>
        </div>

        {/* Join CTA */}
        <footer className="flex flex-col gap-gutter-sm pb-gutter-sm">
          <button
            type="submit"
            disabled={joining || normalizeRoomCode(codeInput).length < 4}
            className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3.5 rounded-md bg-light-primary text-light-on-primary font-label text-label-lg shadow-sm hover:bg-light-primary-container active:scale-95 disabled:opacity-55 transition-transform duration-state-change ease-state-change"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              login
            </span>
            <span>{joining ? 'Joining Room...' : 'Join Private Room'}</span>
          </button>
        </footer>
      </form>
    </div>
  );
}
