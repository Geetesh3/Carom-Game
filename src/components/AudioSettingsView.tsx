import { useEffect, useRef, useState } from 'react';
import { soundFX } from '../lib/sound';
import type { User } from 'firebase/auth';
import type { AudioSettingsPrefs, PlayerPublicStats } from '../types/carrom';
import { AvatarCropModal } from './AvatarCropModal';
import { PlayerAvatar } from './PlayerAvatar';
import { PWAInstallButton } from './PWAInstallButton';

interface AudioSettingsViewProps {
  user: User;
  myStats: PlayerPublicStats | null;
  prefs: AudioSettingsPrefs;
  darkMode: boolean;
  onChangePrefs: (next: AudioSettingsPrefs) => void;
  onToggleDarkMode: () => void;
  onUpdateDisplayName: (newName: string) => Promise<void>;
  onUpdateProfilePhoto: (croppedDataUrl: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onBack: () => void;
}

export function AudioSettingsView({
  user,
  myStats,
  prefs,
  darkMode,
  onChangePrefs,
  onToggleDarkMode,
  onUpdateDisplayName,
  onUpdateProfilePhoto,
  onSignOut,
  onBack,
}: AudioSettingsViewProps) {
  const activeName = myStats?.displayName || user.displayName || 'Vikram Rao';
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(activeName);
  const [savingName, setSavingName] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setNameInput(activeName);
  }, [activeName]);

  const handleRequestNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const res = await Notification.requestPermission();
      setNotifPerm(res);
    } catch {
      // ignore unsupported permission contexts
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim() || savingName) return;
    setSavingName(true);
    try {
      await onUpdateDisplayName(nameInput.trim());
      setEditingName(false);
      setSavedMsg('Name saved');
      setTimeout(() => setSavedMsg(''), 2000);
    } finally {
      setSavingName(false);
    }
  };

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
          Audio &amp; Settings
        </h1>

        <span className="stitch-icon-btn" aria-hidden="true" />
      </header>

      <main className="flex-1 flex flex-col gap-gutter-lg">
        {/* Google Account Identity + Set Name + Upload & Crop Photo */}
        <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-md shadow-sm flex flex-col gap-gutter-sm">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const selected = e.target.files?.[0] ?? null;
              if (selected) {
                setCropFile(selected);
              }
              e.target.value = '';
            }}
          />

          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm min-w-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Upload and crop profile picture"
                className="relative shrink-0 group rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
              >
                <PlayerAvatar
                  src={myStats?.photoURL || user.photoURL || undefined}
                  name={activeName}
                  sizeClass="w-[clamp(2.5rem,2.2rem+1.2vw,3.3rem)] h-[clamp(2.5rem,2.2rem+1.2vw,3.3rem)]"
                  fallbackToStitch
                  className="ring-2 ring-light-primary dark:ring-dark-primary"
                />
                <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center shadow-sm ring-2 ring-light-surface-container-lowest dark:ring-dark-surface-container">
                  <span className="material-symbols-outlined !text-[12px] leading-none" aria-hidden="true">
                    photo_camera
                  </span>
                </span>
              </button>
              <div className="flex flex-col min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                    {activeName}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingName((v) => !v)}
                    className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary font-label text-label-sm hover:bg-light-surface-variant"
                  >
                    <span className="material-symbols-outlined text-xs" aria-hidden="true">
                      edit
                    </span>
                    <span>Set Name</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary font-label text-label-sm hover:bg-light-surface-variant"
                  >
                    <span className="material-symbols-outlined text-xs" aria-hidden="true">
                      add_a_photo
                    </span>
                    <span>Change Photo</span>
                  </button>
                </div>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                  {user.email || myStats?.friendCode}
                </span>
              </div>
            </div>
            <span className="shrink-0 px-2.5 py-1 rounded-full bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary font-label text-label-sm">
              Google
            </span>
          </div>

          {editingName && (
            <form onSubmit={handleSaveName} className="flex items-center gap-2 pt-1">
              <input
                type="text"
                maxLength={60}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                aria-label="Player display name"
                placeholder="Enter display name"
                className="flex-1 min-w-0 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-2 text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingName || !nameInput.trim()}
                className="px-3.5 py-2 rounded-md bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
              >
                {savingName ? 'Saving...' : 'Save'}
              </button>
            </form>
          )}

          {savedMsg && (
            <span className="font-label text-label-sm text-light-primary dark:text-dark-primary">
              {savedMsg}
            </span>
          )}
        </section>

        {/* Live Voice Chat Controls */}
        <section className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-gutter-md flex flex-col gap-gutter-md">
          <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
            Live Voice Chat
          </h2>

          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex flex-col">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Auto-join voice in rooms
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Connect mic when match starts
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.autoJoinVoice}
              aria-label="Auto-join voice"
              onClick={() =>
                onChangePrefs({ ...prefs, autoJoinVoice: !prefs.autoJoinVoice })
              }
              className={`w-12 h-7 rounded-full p-1 flex items-center transition-colors ${
                prefs.autoJoinVoice
                  ? 'bg-light-primary justify-end'
                  : 'bg-light-outline justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-light-on-primary shadow-sm" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <div className="flex flex-col">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Noise cancellation
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Filter room background noise
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.noiseCancellation}
              aria-label="Noise cancellation"
              onClick={() =>
                onChangePrefs({
                  ...prefs,
                  noiseCancellation: !prefs.noiseCancellation,
                })
              }
              className={`w-12 h-7 rounded-full p-1 flex items-center transition-colors ${
                prefs.noiseCancellation
                  ? 'bg-light-primary justify-end'
                  : 'bg-light-outline justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-light-on-primary shadow-sm" />
            </button>
          </div>
        </section>

        {/* Board & Table Audio */}
        <section className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-gutter-md flex flex-col gap-gutter-md">
          <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
            Game Sound &amp; Haptics
          </h2>

          <div className="flex flex-col gap-gutter-xs">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Wood clack &amp; striker SFX
              </span>
              <span className="font-mono text-label-md text-light-primary dark:text-dark-primary tabular-nums">
                {prefs.sfxVolume}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={prefs.sfxVolume}
              onChange={(e) =>
                onChangePrefs({ ...prefs, sfxVolume: Number(e.target.value) })
              }
              aria-label="Sound effects volume"
              className="w-full accent-light-primary cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <div className="flex flex-col">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Background ambient sounds
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Subtle club room &amp; table ambience
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.ambientSoundsEnabled}
              aria-label="Background ambient sounds"
              onClick={() => {
                const next = !prefs.ambientSoundsEnabled;
                onChangePrefs({ ...prefs, ambientSoundsEnabled: next });
                soundFX.setAmbientEnabled(next && prefs.sfxVolume > 0);
              }}
              className={`w-12 h-7 rounded-full p-1 flex items-center transition-colors ${
                prefs.ambientSoundsEnabled
                  ? 'bg-light-primary justify-end'
                  : 'bg-light-outline justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-light-on-primary shadow-sm" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <div className="flex flex-col">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Victory fanfares
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Celebration chime when a match ends
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.victoryFanfareEnabled}
              aria-label="Victory fanfares"
              onClick={() => {
                const next = !prefs.victoryFanfareEnabled;
                soundFX.victoryFanfareEnabled = next;
                onChangePrefs({ ...prefs, victoryFanfareEnabled: next });
                if (next) {
                  soundFX.playVictory();
                }
              }}
              className={`w-12 h-7 rounded-full p-1 flex items-center transition-colors ${
                prefs.victoryFanfareEnabled
                  ? 'bg-light-primary justify-end'
                  : 'bg-light-outline justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-light-on-primary shadow-sm" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <div className="flex flex-col">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Haptic striker feedback
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Vibrate on disc collision
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.hapticsEnabled}
              aria-label="Haptic feedback"
              onClick={() =>
                onChangePrefs({
                  ...prefs,
                  hapticsEnabled: !prefs.hapticsEnabled,
                })
              }
              className={`w-12 h-7 rounded-full p-1 flex items-center transition-colors ${
                prefs.hapticsEnabled
                  ? 'bg-light-primary justify-end'
                  : 'bg-light-outline justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-light-on-primary shadow-sm" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <div className="flex flex-col">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Dark club table theme
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Switch between warm daylight and evening dark
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={darkMode}
              aria-label="Toggle dark mode"
              onClick={onToggleDarkMode}
              className={`w-12 h-7 rounded-full p-1 flex items-center transition-colors ${
                darkMode
                  ? 'bg-light-primary justify-end'
                  : 'bg-light-outline justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-light-on-primary shadow-sm" />
            </button>
          </div>
        </section>

        {/* PWA App Install & Invite Notifications */}
        <section className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low p-gutter-md flex flex-col gap-gutter-md">
          <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
            App &amp; Join Alerts
          </h2>

          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex flex-col">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Install Carrom Strike App
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Full-screen PWA on home screen &amp; offline ready
              </span>
            </div>
            <PWAInstallButton showUnavailableHint />
          </div>

          <div className="flex items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40">
            <div className="flex flex-col">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Background Invite Alerts
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {notifPerm === 'granted'
                  ? 'Push notifications enabled for friend invites'
                  : notifPerm === 'denied'
                  ? 'Blocked in browser settings (in-app banner stays active)'
                  : notifPerm === 'unsupported'
                  ? 'In-app live notification banners active'
                  : 'Notify when friends invite you to a match'}
              </span>
            </div>
            {notifPerm === 'default' ? (
              <button
                type="button"
                onClick={handleRequestNotifications}
                className="shrink-0 px-3 py-1.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container"
              >
                Enable
              </button>
            ) : (
              <span
                className={`shrink-0 px-2.5 py-1 rounded-full font-label text-label-sm ${
                  notifPerm === 'granted'
                    ? 'bg-light-primary/15 text-light-primary dark:text-dark-primary'
                    : 'bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface-variant'
                }`}
              >
                {notifPerm === 'granted' ? 'Enabled' : notifPerm === 'denied' ? 'Blocked' : 'In-App'}
              </span>
            )}
          </div>
        </section>
      </main>

      {/* Sign Out */}
      <footer className="pb-gutter-sm">
        <button
          type="button"
          onClick={onSignOut}
          className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 rounded-md bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container font-label text-label-lg hover:opacity-90 transition-opacity"
        >
          <span className="material-symbols-outlined text-title-md" aria-hidden="true">
            logout
          </span>
          <span>Sign Out of Google</span>
        </button>
      </footer>

      <AvatarCropModal
        file={cropFile}
        onCancel={() => setCropFile(null)}
        onConfirm={async (croppedDataUrl) => {
          await onUpdateProfilePhoto(croppedDataUrl);
          setCropFile(null);
          setSavedMsg('Profile photo updated');
          setTimeout(() => setSavedMsg(''), 2500);
        }}
      />
    </div>
  );
}
