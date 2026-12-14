import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { AudioSettingsView } from './components/AudioSettingsView';
import { CarromBoardCanvas } from './components/CarromBoardCanvas';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FriendCircleView } from './components/FriendCircleView';
import { HomeLobbyView } from './components/HomeLobbyView';
import { JoinRoomView } from './components/JoinRoomView';
import { LoginOnboardingView } from './components/LoginOnboardingView';
import { MatchHistoryView } from './components/MatchHistoryView';
import { PlayerAvatar } from './components/PlayerAvatar';
import { PrivateRoomSetupView } from './components/PrivateRoomSetupView';
import { RulesModal } from './components/RulesModal';
import type { AppNavTab } from './components/StitchHeaderAndNav';
import { VictoryRematchView } from './components/VictoryRematchView';
import { createInitialBoard, type TurnResolution } from './engine/carromPhysics';
import { useWebRTCVoice } from './hooks/useWebRTCVoice';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './lib/firebase';
import { soundFX } from './lib/sound';
import {
  addFriendByCode,
  cancelWaitingRoom,
  createLocalOfflineRoom,
  createRoom,
  ensureFriendAddedByUid,
  fetchLeaderboard,
  fetchMyFriends,
  fetchMyRecentMatches,
  fetchOpenWaitingRooms,
  forfeitRoomMatch,
  joinRoom,
  loadLocalMatchHistory,
  pickNextHostColorForNewGame,
  recordCompletedMatch,
  recordMyFinishedRoomStats,
  respondToInvite,
  saveLocal2PPrefs,
  saveLocalMatchRecord,
  sendGameInvite,
  sendRoomCheer,
  submitShotResult,
  syncUserProfile,
  toggleRoomVoice,
  updatePlayerDisplayName,
  updatePlayerPhoto,
  updateRoomSetup,
  voteOrResetRematch,
} from './services/roomService';
import {
  formatModeLabel,
  type AudioSettingsPrefs,
  type BoardStyle,
  type CheerType,
  type DiscStyle,
  type FriendEntry,
  type GameInvite,
  type GameMode,
  type MatchRecord,
  type OpponentType,
  type PlayerPublicStats,
  type PlayerRole,
  type RoomCheer,
  type RoomDocument,
} from './types/carrom';

const DEFAULT_AUDIO_PREFS: AudioSettingsPrefs = {
  autoJoinVoice: true,
  noiseCancellation: true,
  sfxVolume: 85,
  hapticsEnabled: true,
  ambientSoundsEnabled: true,
  victoryFanfareEnabled: true,
};

function loadInitialAudioPrefs(): AudioSettingsPrefs {
  try {
    const raw = localStorage.getItem('boardroom_audio_prefs');
    if (!raw) return DEFAULT_AUDIO_PREFS;
    const parsed = JSON.parse(raw) as Partial<AudioSettingsPrefs>;
    return {
      autoJoinVoice: parsed.autoJoinVoice ?? DEFAULT_AUDIO_PREFS.autoJoinVoice,
      noiseCancellation: parsed.noiseCancellation ?? DEFAULT_AUDIO_PREFS.noiseCancellation,
      sfxVolume:
        typeof parsed.sfxVolume === 'number'
          ? Math.max(0, Math.min(100, parsed.sfxVolume))
          : DEFAULT_AUDIO_PREFS.sfxVolume,
      hapticsEnabled: parsed.hapticsEnabled ?? DEFAULT_AUDIO_PREFS.hapticsEnabled,
      ambientSoundsEnabled:
        parsed.ambientSoundsEnabled ?? DEFAULT_AUDIO_PREFS.ambientSoundsEnabled,
      victoryFanfareEnabled:
        parsed.victoryFanfareEnabled ?? DEFAULT_AUDIO_PREFS.victoryFanfareEnabled,
    };
  } catch {
    return DEFAULT_AUDIO_PREFS;
  }
}

function loadInitialDarkMode(): boolean {
  try {
    return localStorage.getItem('boardroom_dark_mode') === 'true';
  } catch {
    return false;
  }
}

type SubScreen = 'none' | 'join' | 'settings';

interface ToastNotice {
  id: number;
  title: string;
  subtitle?: string;
  kind: 'friend' | 'invite' | 'room';
}

function BoardRoomApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [myStats, setMyStats] = useState<PlayerPublicStats | null>(null);

  const [navTab, setNavTab] = useState<AppNavTab>('lobby');
  const [subScreen, setSubScreen] = useState<SubScreen>('none');
  const [selectedMode, setSelectedMode] = useState<GameMode>('classic');
  const [joinInitialCode, setJoinInitialCode] = useState('');

  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<RoomDocument | null>(null);
  const [cheers, setCheers] = useState<RoomCheer[]>([]);
  const [historyPreviewRoom, setHistoryPreviewRoom] = useState<RoomDocument | null>(null);

  const [openRooms, setOpenRooms] = useState<RoomDocument[]>([]);
  const [recentMatches, setRecentMatches] = useState<MatchRecord[]>([]);
  const [localMatches, setLocalMatches] = useState<MatchRecord[]>(() =>
    loadLocalMatchHistory()
  );
  const [clubPlayers, setClubPlayers] = useState<PlayerPublicStats[]>([]);
  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [incomingInvites, setIncomingInvites] = useState<GameInvite[]>([]);
  const [respondingInviteId, setRespondingInviteId] = useState<string | null>(null);
  const [toastNotice, setToastNotice] = useState<ToastNotice | null>(null);

  const [signingIn, setSigningIn] = useState(false);
  const [actionError, setActionError] = useState('');
  const [rematchPending, setRematchPending] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(loadInitialDarkMode);
  const [audioPrefs, setAudioPrefs] = useState<AudioSettingsPrefs>(loadInitialAudioPrefs);
  const [micActive, setMicActive] = useState<boolean>(() => loadInitialAudioPrefs().autoJoinVoice);
  const [speakerMuted, setSpeakerMuted] = useState<boolean>(false);

  const recordedStatsKeyRef = useRef<string>('');
  const recordedMatchDocKeyRef = useRef<string>('');
  const seenInviteIdsRef = useRef<Set<string>>(new Set());
  const syncedAcceptedInvitesRef = useRef<Set<string>>(new Set());
  const pendingRoomParamRef = useRef<string>('');
  const pendingFriendParamRef = useRef<string>('');

  const showToast = useCallback(
    (title: string, subtitle: string | undefined, kind: ToastNotice['kind'] = 'friend') => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToastNotice({ id, title, subtitle, kind });
      window.setTimeout(() => {
        setToastNotice((curr) => (curr?.id === id ? null : curr));
      }, 4200);
    },
    []
  );

  // Capture ?room=CODE or ?friend=BR-XXXX deep links on initial load
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const roomParam = params.get('room');
      const friendParam = params.get('friend');
      if (roomParam) {
        pendingRoomParamRef.current = roomParam.trim().toUpperCase();
      }
      if (friendParam) {
        pendingFriendParamRef.current = friendParam.trim().toUpperCase();
      }
    } catch {
      // ignore invalid URL params
    }
  }, []);

  // Startup Firestore connection validation
  useEffect(() => {
    testConnection();
  }, []);

  // Sync theme class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('boardroom_dark_mode', String(darkMode));
    } catch {
      // ignore storage quota errors
    }
  }, [darkMode]);

  const shouldPlayAmbient = Boolean(
    (user || activeRoom?.opponentType === 'local') &&
      !historyPreviewRoom &&
      audioPrefs.ambientSoundsEnabled &&
      audioPrefs.sfxVolume > 0 &&
      (activeRoom?.status === 'playing' || subScreen === 'settings')
  );

  // Sync audio & haptic preferences to soundFX (never muted by mic toggle)
  useEffect(() => {
    soundFX.volume = audioPrefs.sfxVolume / 100;
    soundFX.hapticsEnabled = audioPrefs.hapticsEnabled;
    soundFX.victoryFanfareEnabled = audioPrefs.victoryFanfareEnabled;
    soundFX.enabled = audioPrefs.sfxVolume > 0;
    soundFX.syncVolume();
    try {
      localStorage.setItem('boardroom_audio_prefs', JSON.stringify(audioPrefs));
    } catch {
      // ignore storage quota errors
    }
  }, [audioPrefs]);

  // Manage background ambient club room sound when playing or previewing audio settings
  useEffect(() => {
    soundFX.setAmbientEnabled(shouldPlayAmbient);
    if (!shouldPlayAmbient) return;
    const unlock = () => {
      soundFX.unlockAndSyncAmbient();
    };
    window.addEventListener('pointerdown', unlock, { passive: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
    };
  }, [shouldPlayAmbient]);

  // Reset mic & speaker state when switching rooms
  useEffect(() => {
    if (activeRoomCode) {
      setMicActive(audioPrefs.autoJoinVoice);
      setSpeakerMuted(false);
    }
  }, [activeRoomCode, audioPrefs.autoJoinVoice]);

  const voiceRole: PlayerRole =
    user && activeRoom && activeRoom.hostUid === user.uid ? 'host' : 'guest';
  const voiceEnabled = Boolean(
    user &&
      !historyPreviewRoom &&
      activeRoom &&
      activeRoom.opponentType !== 'local' &&
      (activeRoom.status === 'playing' ||
        activeRoom.status === 'finished' ||
        (activeRoom.opponentType === 'pvp' && Boolean(activeRoom.guestUid)))
  );

  const voiceState = useWebRTCVoice({
    enabled: voiceEnabled,
    roomCode: activeRoom?.roomCode || '',
    myUid: user?.uid || '',
    myRole: voiceRole,
    isBotOpponent: activeRoom?.opponentType === 'bot',
    micActive,
    speakerMuted,
    noiseCancellation: audioPrefs.noiseCancellation,
  });

  const loadLobbyData = useCallback(async (uid: string) => {
    try {
      const [rooms, matches, board, friendList] = await Promise.all([
        fetchOpenWaitingRooms(),
        fetchMyRecentMatches(uid),
        fetchLeaderboard(),
        fetchMyFriends(uid),
      ]);
      setOpenRooms(rooms);
      setRecentMatches(matches);
      setClubPlayers(board);
      setFriends(friendList);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load lobby data.');
    }
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        try {
          const stats = await syncUserProfile(nextUser);
          setMyStats(stats);
          await loadLobbyData(nextUser.uid);
        } catch (err) {
          setActionError(err instanceof Error ? err.message : 'Profile sync error.');
        }
      } else {
        setMyStats(null);
        setActiveRoomCode(null);
        setActiveRoom(null);
        setHistoryPreviewRoom(null);
        setOpenRooms([]);
        setRecentMatches([]);
        setClubPlayers([]);
        setFriends([]);
        setIncomingInvites([]);
        seenInviteIdsRef.current.clear();
        syncedAcceptedInvitesRef.current.clear();
        setSubScreen('none');
        setNavTab('lobby');
      }
    });
    return unsub;
  }, [loadLobbyData]);

  // Real-time Friends List Listener
  useEffect(() => {
    if (!authReady || !user) {
      setFriends([]);
      return;
    }
    const friendsPath = `players/${user.uid}/friends`;
    const q = query(
      collection(db, 'players', user.uid, 'friends'),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as FriendEntry);
        setFriends(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, friendsPath);
      }
    );
    return unsub;
  }, [authReady, user]);

  // Real-time Club Leaderboard Listener
  useEffect(() => {
    if (!authReady || !user) {
      setClubPlayers([]);
      return;
    }
    const q = query(
      collection(db, 'players'),
      orderBy('wins', 'desc'),
      limit(16)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setClubPlayers(snap.docs.map((d) => d.data() as PlayerPublicStats));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'players');
      }
    );
    return unsub;
  }, [authReady, user]);

  // Real-time Open Waiting Rooms Listener
  useEffect(() => {
    if (!authReady || !user) {
      setOpenRooms([]);
      return;
    }
    const q = query(
      collection(db, 'rooms'),
      where('status', '==', 'waiting'),
      limit(16)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as RoomDocument)
          .filter((r) => !r.isPrivate)
          .sort((a, b) => {
            const at = (a.createdAt as { seconds?: number })?.seconds || 0;
            const bt = (b.createdAt as { seconds?: number })?.seconds || 0;
            return bt - at;
          })
          .slice(0, 8);
        setOpenRooms(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'rooms');
      }
    );
    return unsub;
  }, [authReady, user]);

  // Real-time Incoming Invites Listener (Match & Friend Join Notifications)
  useEffect(() => {
    if (!authReady || !user) {
      setIncomingInvites([]);
      return;
    }
    const q = query(
      collection(db, 'invites'),
      where('toUid', '==', user.uid),
      where('status', '==', 'pending'),
      limit(12)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as GameInvite)
          .sort((a, b) => {
            const at = (a.createdAt as { seconds?: number })?.seconds || 0;
            const bt = (b.createdAt as { seconds?: number })?.seconds || 0;
            return bt - at;
          });
        setIncomingInvites(list);

        list.forEach((inv) => {
          if (seenInviteIdsRef.current.has(inv.inviteId)) return;
          seenInviteIdsRef.current.add(inv.inviteId);
          soundFX.playCheer();

          if (
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted' &&
            document.visibilityState === 'hidden'
          ) {
            try {
              const title =
                inv.kind === 'match'
                  ? `${inv.fromName} invited you to Carrom Strike!`
                  : `${inv.fromName} added you as a friend`;
              const body =
                inv.kind === 'match'
                  ? `Tap to join ${formatModeLabel(inv.mode)} Room ${inv.roomCode}`
                  : 'Open Carrom Strike to accept and play together.';
              new Notification(title, {
                body,
                icon: '/pwa-192x192.png',
              });
            } catch {
              // ignore restricted notification contexts
            }
          }
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'invites');
      }
    );
    return unsub;
  }, [authReady, user]);

  // Real-time Outgoing Invites Listener (Reciprocal Friend Add & Acceptance Alert)
  useEffect(() => {
    if (!authReady || !user) return;
    const q = query(
      collection(db, 'invites'),
      where('fromUid', '==', user.uid),
      limit(12)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        snap.docs.forEach((d) => {
          const inv = d.data() as GameInvite;
          if (
            inv.status === 'accepted' &&
            !syncedAcceptedInvitesRef.current.has(inv.inviteId)
          ) {
            syncedAcceptedInvitesRef.current.add(inv.inviteId);
            ensureFriendAddedByUid({
              myUid: user.uid,
              friendUid: inv.toUid,
              fallbackName: inv.toName,
            }).then((added) => {
              if (added) {
                setFriends((prev) => [added, ...prev.filter((f) => f.uid !== added.uid)]);
                showToast(
                  `${added.displayName} accepted your invite!`,
                  inv.kind === 'match'
                    ? `Joining ${formatModeLabel(inv.mode)} Room ${inv.roomCode}`
                    : 'Added to your Friend Circle',
                  inv.kind === 'match' ? 'invite' : 'friend'
                );
              }
            });
          }
        });
      },
      () => {
        // non-fatal background listener
      }
    );
    return unsub;
  }, [authReady, user, showToast]);

  // Handle ?room= and ?friend= deep links once signed in
  useEffect(() => {
    if (!authReady || !user || !myStats) return;

    const friendCodeParam = pendingFriendParamRef.current;
    if (friendCodeParam) {
      pendingFriendParamRef.current = '';
      window.history.replaceState({}, '', window.location.pathname);
      addFriendByCode(user.uid, friendCodeParam)
        .then((added) => {
          setFriends((prev) => [added, ...prev.filter((f) => f.uid !== added.uid)]);
          showToast(
            'Friend Added!',
            `${added.displayName} (${added.friendCode}) is now in your Circle`,
            'friend'
          );
          sendGameInvite({
            kind: 'friend',
            mode: selectedMode,
            fromUid: user.uid,
            fromName: myStats.displayName || user.displayName || 'Player',
            fromPhoto: myStats.photoURL || user.photoURL || undefined,
            toUid: added.uid,
            toName: added.displayName,
          }).catch(() => {});
          setNavTab('circle');
        })
        .catch((err) => {
          setActionError(err instanceof Error ? err.message : 'Unable to add friend from link.');
        });
      return;
    }

    const roomParam = pendingRoomParamRef.current;
    if (roomParam) {
      pendingRoomParamRef.current = '';
      window.history.replaceState({}, '', window.location.pathname);
      setJoinInitialCode(roomParam);
      joinRoom({
        roomCode: roomParam,
        user,
        photoURL: myStats.photoURL || user.photoURL || undefined,
      })
        .then((joined) => {
          setHistoryPreviewRoom(null);
          setSubScreen('none');
          setActiveRoom(joined);
          setActiveRoomCode(joined.roomCode);
          if (joined.hostUid && joined.hostUid !== user.uid) {
            ensureFriendAddedByUid({
              myUid: user.uid,
              friendUid: joined.hostUid,
              fallbackName: joined.hostName,
              fallbackPhoto: joined.hostPhoto,
            }).catch(() => {});
          }
        })
        .catch((err) => {
          setActionError(err instanceof Error ? err.message : 'Could not join invited room.');
          setSubScreen('join');
        });
    }
  }, [authReady, user, myStats, selectedMode, showToast]);

  // Live Room Listener (preserves local same-phone rooms)
  useEffect(() => {
    if (!authReady || !user || !activeRoomCode) {
      setActiveRoom((curr) => (curr?.opponentType === 'local' ? curr : null));
      return;
    }

    const roomPath = `rooms/${activeRoomCode}`;
    const unsub = onSnapshot(
      doc(db, 'rooms', activeRoomCode),
      (snap) => {
        if (!snap.exists()) {
          setActiveRoom(null);
          setActiveRoomCode(null);
          return;
        }
        const data = snap.data() as RoomDocument;
        setActiveRoom(data);

        if (data.status === 'playing') {
          recordedStatsKeyRef.current = '';
          recordedMatchDocKeyRef.current = '';
        }

        if (data.status === 'finished' && data.winnerRole) {
          const finishKey = `${data.roomCode}_${data.turnCount}`;
          if (recordedStatsKeyRef.current !== finishKey) {
            recordedStatsKeyRef.current = finishKey;
            const isHost = data.hostUid === user.uid;
            recordMyFinishedRoomStats({
              myUid: user.uid,
              isHost,
              winnerRole: data.winnerRole,
              queenStatus: data.queenStatus,
              myScore: isHost ? data.hostScore : data.guestScore,
            })
              .then(() => syncUserProfile(user))
              .then((stats) => {
                setMyStats(stats);
                return loadLobbyData(user.uid);
              })
              .catch(() => {});
          }
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, roomPath);
      }
    );

    return unsub;
  }, [authReady, user, activeRoomCode, loadLobbyData]);

  // Live Cheers Subcollection Listener
  useEffect(() => {
    if (!authReady || !user || !activeRoomCode || !activeRoom) {
      setCheers([]);
      return;
    }
    const isParticipant =
      activeRoom.hostUid === user.uid || activeRoom.guestUid === user.uid;
    if (!isParticipant) return;

    const cheersPath = `rooms/${activeRoomCode}/cheers`;
    const q = query(
      collection(db, 'rooms', activeRoomCode, 'cheers'),
      orderBy('createdAt', 'desc'),
      limit(12)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as RoomCheer) }));
        setCheers(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, cheersPath);
      }
    );

    return unsub;
  }, [authReady, user, activeRoomCode, activeRoom?.hostUid, activeRoom?.guestUid]);

  const handleSignIn = async () => {
    if (signingIn) return;
    setActionError('');
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setActiveRoomCode(null);
    setActiveRoom(null);
    setHistoryPreviewRoom(null);
    setSubScreen('none');
    await signOutUser();
  };

  const handlePlayOffline2P = useCallback(() => {
    setActionError('');
    setHistoryPreviewRoom(null);
    setSubScreen('none');
    setActiveRoomCode(null);
    setCheers([]);
    setActiveRoom(
      createLocalOfflineRoom({
        user,
        photoURL: myStats?.photoURL || user?.photoURL || undefined,
        mode: selectedMode,
      })
    );
  }, [myStats?.photoURL, selectedMode, user]);

  const handleCreateRoom = async (
    opponentType: OpponentType,
    overrideMode?: GameMode
  ): Promise<RoomDocument | undefined> => {
    if (opponentType === 'local') {
      const localRoom = createLocalOfflineRoom({
        user,
        photoURL: myStats?.photoURL || user?.photoURL || undefined,
        mode: overrideMode ?? selectedMode,
      });
      setActionError('');
      setHistoryPreviewRoom(null);
      setSubScreen('none');
      setActiveRoomCode(null);
      setCheers([]);
      setActiveRoom(localRoom);
      return localRoom;
    }

    if (!user) return undefined;
    setActionError('');
    try {
      const created = await createRoom({
        user,
        photoURL: myStats?.photoURL || user.photoURL || undefined,
        mode: overrideMode ?? selectedMode,
        opponentType,
        boardStyle: 'classic',
        discStyle: 'wood',
        isPrivate: true,
      });
      setHistoryPreviewRoom(null);
      setSubScreen('none');
      setActiveRoom(created);
      setActiveRoomCode(created.roomCode);
      return created;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not create room.');
      return undefined;
    }
  };

  const handleInviteFriendToMatch = async (friend: FriendEntry) => {
    if (!user) return;
    setActionError('');
    const created = await handleCreateRoom('pvp');
    if (!created) return;
    try {
      await sendGameInvite({
        kind: 'match',
        roomCode: created.roomCode,
        mode: created.mode,
        fromUid: user.uid,
        fromName: myStats?.displayName || user.displayName || created.hostName,
        fromPhoto: myStats?.photoURL || user.photoURL || undefined,
        toUid: friend.uid,
        toName: friend.displayName,
      });
      showToast(
        `Match Invite Sent to ${friend.displayName}!`,
        `Room ${created.roomCode} · ${formatModeLabel(created.mode)}`,
        'invite'
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not send invite notification.');
    }
  };

  const handleInviteFriendToCurrentRoom = async (friend: FriendEntry) => {
    if (!user || !activeRoom) return;
    await sendGameInvite({
      kind: 'match',
      roomCode: activeRoom.roomCode,
      mode: activeRoom.mode,
      fromUid: user.uid,
      fromName: myStats?.displayName || user.displayName || activeRoom.hostName,
      fromPhoto: myStats?.photoURL || user.photoURL || undefined,
      toUid: friend.uid,
      toName: friend.displayName,
    });
    showToast(
      `Invite Sent to ${friend.displayName}!`,
      `Waiting at Room ${activeRoom.roomCode}`,
      'invite'
    );
  };

  const handleUpdateRoomSetup = async (updates: {
    mode?: GameMode;
    boardStyle?: BoardStyle;
    discStyle?: DiscStyle;
    isPrivate?: boolean;
    styleFinalized?: boolean;
    opponentType?: OpponentType;
    hostName?: string;
    guestName?: string;
    status?: 'setup' | 'waiting' | 'playing';
  }) => {
    if (!activeRoom) return;
    setActionError('');

    if (activeRoom.opponentType === 'local') {
      saveLocal2PPrefs({
        hostName: updates.hostName,
        guestName: updates.guestName,
        boardStyle: updates.boardStyle,
        discStyle: updates.discStyle,
      });
      setActiveRoom((prev) => {
        if (!prev || prev.opponentType !== 'local') return prev;
        const nextMode = updates.mode ?? prev.mode;
        const nextHostName = (updates.hostName ?? prev.hostName).trim() || 'Player 1';
        const nextGuestName = (updates.guestName ?? prev.guestName).trim() || 'Player 2';
        const nextStatus = updates.status ?? prev.status;

        let nextHostColor = prev.hostColor || pickNextHostColorForNewGame(prev.hostUid);
        let nextCurrentTurn = prev.currentTurn;
        let nextSummary = prev.lastShotSummary;
        let nextBoard = updates.mode ? createInitialBoard(nextMode) : prev.boardState;
        let nextTurnCount = prev.turnCount;

        if (updates.status === 'playing') {
          nextHostColor = prev.hostColor || pickNextHostColorForNewGame(prev.hostUid);
          nextCurrentTurn = Math.random() < 0.5 ? 'host' : 'guest';
          const breakerName =
            nextCurrentTurn === 'host' ? nextHostName : nextGuestName;
          nextSummary = `${breakerName} won the toss & breaks first!`;
          nextBoard = createInitialBoard(nextMode);
          nextTurnCount = 0;
        }

        return {
          ...prev,
          mode: nextMode,
          boardStyle: updates.boardStyle ?? prev.boardStyle,
          discStyle: updates.discStyle ?? prev.discStyle,
          hostName: nextHostName,
          guestName: nextGuestName,
          status: nextStatus,
          hostColor: nextHostColor,
          currentTurn: nextCurrentTurn,
          lastShotSummary: nextSummary,
          boardState: nextBoard,
          turnCount: nextTurnCount,
        };
      });
      return;
    }

    try {
      await updateRoomSetup(activeRoom.roomCode, updates);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update room setup.');
    }
  };

  const handleJoinRoom = async (roomCode: string) => {
    if (!user) return;
    setActionError('');
    try {
      const joined = await joinRoom({
        roomCode,
        user,
        photoURL: myStats?.photoURL || user.photoURL || undefined,
      });
      setHistoryPreviewRoom(null);
      setSubScreen('none');
      setActiveRoom(joined);
      setActiveRoomCode(joined.roomCode);
      if (joined.hostUid && joined.hostUid !== user.uid) {
        ensureFriendAddedByUid({
          myUid: user.uid,
          friendUid: joined.hostUid,
          fallbackName: joined.hostName,
          fallbackPhoto: joined.hostPhoto,
        }).catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not join room.';
      setActionError(msg);
      throw err instanceof Error ? err : new Error(msg);
    }
  };

  const handleUpdateDisplayName = async (newName: string) => {
    if (!user) return;
    setActionError('');
    try {
      const updated = await updatePlayerDisplayName(user, newName);
      setMyStats((prev) => (prev ? { ...prev, displayName: updated } : prev));
      await loadLobbyData(user.uid);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update display name.');
    }
  };

  const handleUpdateProfilePhoto = async (croppedDataUrl: string) => {
    if (!user) return;
    setActionError('');
    try {
      const updatedPhoto = await updatePlayerPhoto(user, croppedDataUrl);
      setMyStats((prev) => (prev ? { ...prev, photoURL: updatedPhoto } : prev));
      await loadLobbyData(user.uid);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update profile photo.';
      setActionError(msg);
      throw err instanceof Error ? err : new Error(msg);
    }
  };

  const handleAddFriendByCode = async (
    code: string,
    optimisticMember?: PlayerPublicStats
  ): Promise<FriendEntry> => {
    if (!user) {
      throw new Error('Sign in required to add friends.');
    }

    // Show immediate optimistic entry & "Friend Added!" feedback
    if (optimisticMember) {
      const optimisticEntry: FriendEntry = {
        uid: optimisticMember.uid,
        friendCode: optimisticMember.friendCode,
        displayName: optimisticMember.displayName,
        photoURL: optimisticMember.photoURL,
      };
      setFriends((prev) => [
        optimisticEntry,
        ...prev.filter((f) => f.uid !== optimisticEntry.uid),
      ]);
      showToast(
        'Friend Added!',
        `${optimisticEntry.displayName} (${optimisticEntry.friendCode}) added to Your Circle`,
        'friend'
      );
      soundFX.playCheer();
    }

    try {
      const added = await addFriendByCode(user.uid, code);
      setFriends((prev) => [added, ...prev.filter((f) => f.uid !== added.uid)]);
      if (!optimisticMember) {
        showToast(
          'Friend Added!',
          `${added.displayName} (${added.friendCode}) added to Your Circle`,
          'friend'
        );
        soundFX.playCheer();
      }
      // Notify the friend in real time so they can accept/sync back immediately
      sendGameInvite({
        kind: 'friend',
        mode: selectedMode,
        fromUid: user.uid,
        fromName: myStats?.displayName || user.displayName || 'Player',
        fromPhoto: myStats?.photoURL || user.photoURL || undefined,
        toUid: added.uid,
        toName: added.displayName,
      }).catch(() => {});

      return added;
    } catch (err) {
      if (optimisticMember) {
        setFriends((prev) => prev.filter((f) => f.uid !== optimisticMember.uid));
      }
      throw err;
    }
  };

  const handleAcceptInvite = async (invite: GameInvite) => {
    if (!user || respondingInviteId) return;
    setRespondingInviteId(invite.inviteId);
    setActionError('');
    try {
      await respondToInvite(invite.inviteId, 'accepted');
      setIncomingInvites((prev) => prev.filter((i) => i.inviteId !== invite.inviteId));

      const added = await ensureFriendAddedByUid({
        myUid: user.uid,
        friendUid: invite.fromUid,
        fallbackName: invite.fromName,
        fallbackPhoto: invite.fromPhoto,
      });
      if (added) {
        setFriends((prev) => [added, ...prev.filter((f) => f.uid !== added.uid)]);
      }

      if (invite.kind === 'match' && invite.roomCode) {
        await handleJoinRoom(invite.roomCode);
      } else {
        showToast(
          'Friend Added!',
          `${invite.fromName} is now in Your Circle`,
          'friend'
        );
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to join invited match.');
    } finally {
      setRespondingInviteId(null);
    }
  };

  const handleDeclineInvite = async (invite: GameInvite) => {
    if (respondingInviteId) return;
    setRespondingInviteId(invite.inviteId);
    try {
      setIncomingInvites((prev) => prev.filter((i) => i.inviteId !== invite.inviteId));
      await respondToInvite(invite.inviteId, 'declined');
    } finally {
      setRespondingInviteId(null);
    }
  };

  const handleCommitShot = useCallback(
    async (resolution: TurnResolution) => {
      if (!activeRoom) return;
      const nextTurnCount = Math.min(500, activeRoom.turnCount + 1);

      if (activeRoom.opponentType === 'local') {
        const nextRoom: RoomDocument = {
          ...activeRoom,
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
          turnCount: nextTurnCount,
        };
        setActiveRoom(nextRoom);
        if (resolution.status === 'finished') {
          setLocalMatches(
            saveLocalMatchRecord({
              room: nextRoom,
              resolution,
              finishType: 'normal',
            })
          );
        }
        return;
      }

      if (!user) return;
      const key = `${activeRoom.roomCode}_${nextTurnCount}`;
      const isFinishing = resolution.status === 'finished';

      if (isFinishing) {
        recordedStatsKeyRef.current = key;
      }

      try {
        await submitShotResult(activeRoom.roomCode, resolution, nextTurnCount);
      } catch (err) {
        if (isFinishing) {
          recordedStatsKeyRef.current = '';
        }
        throw err;
      }

      if (isFinishing && recordedMatchDocKeyRef.current !== key) {
        recordedMatchDocKeyRef.current = key;
        await recordCompletedMatch({
          room: activeRoom,
          resolution,
          myUid: user.uid,
          finishType: 'normal',
        });
        const refreshedStats = await syncUserProfile(user);
        setMyStats(refreshedStats);
        await loadLobbyData(user.uid);
      }
    },
    [activeRoom, loadLobbyData, user]
  );

  const handleToggleMic = useCallback(() => {
    setMicActive((prev) => {
      const next = !prev;
      if (next && voiceState.status === 'mic-denied') {
        voiceState.retryMic();
      }
      if (activeRoom && activeRoom.opponentType !== 'local') {
        toggleRoomVoice(activeRoom.roomCode, next).catch(() => {});
      }
      return next;
    });
  }, [activeRoom, voiceState]);

  const handleToggleSpeaker = useCallback(() => {
    setSpeakerMuted((prev) => !prev);
  }, []);

  const handleToggleVoice = async () => {
    if (historyPreviewRoom) {
      const next = !historyPreviewRoom.voiceLive;
      setHistoryPreviewRoom({ ...historyPreviewRoom, voiceLive: next });
      return;
    }
    handleToggleMic();
  };

  const handleSendCheer = useCallback(
    async (cheerType: CheerType, message: string) => {
      if (!activeRoom) return;
      if (activeRoom.opponentType === 'local') {
        const senderRole = activeRoom.currentTurn;
        const senderName =
          senderRole === 'host' ? activeRoom.hostName : activeRoom.guestName;
        const targetName =
          senderRole === 'host' ? activeRoom.guestName : activeRoom.hostName;
        const localCheer: RoomCheer = {
          id: `local_${Date.now()}`,
          senderUid: senderRole === 'host' ? activeRoom.hostUid : activeRoom.guestUid,
          senderName,
          targetName,
          cheerType,
          message,
        };
        setCheers((prev) => [localCheer, ...prev].slice(0, 12));
        return;
      }

      if (!user) return;
      const myRole: PlayerRole = activeRoom.hostUid === user.uid ? 'host' : 'guest';
      const senderName =
        myStats?.displayName ||
        user.displayName ||
        (myRole === 'host' ? activeRoom.hostName : activeRoom.guestName);
      const targetName = myRole === 'host' ? activeRoom.guestName : activeRoom.hostName;
      await sendRoomCheer({
        roomCode: activeRoom.roomCode,
        senderUid: user.uid,
        senderName,
        targetName,
        cheerType,
        message,
      });
    },
    [activeRoom, myStats?.displayName, user]
  );

  const handlePlayRematch = async () => {
    if (!activeRoom || rematchPending) return;
    if (activeRoom.opponentType === 'local') {
      const prevHostColor = activeRoom.hostColor || 'white';
      const nextHostColor = prevHostColor === 'white' ? 'black' : 'white';
      const openingTurn: PlayerRole = Math.random() < 0.5 ? 'host' : 'guest';
      const breakerName =
        openingTurn === 'host' ? activeRoom.hostName : activeRoom.guestName;
      setCheers([]);
      setActiveRoom({
        ...activeRoom,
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
        lastShotSummary: `${breakerName} won the toss & breaks first! (Colors swapped)`,
        turnCount: 0,
        rematchHostReady: false,
        rematchGuestReady: false,
        boardState: createInitialBoard(activeRoom.mode),
      });
      return;
    }

    if (!user) return;
    const myRole: PlayerRole = activeRoom.hostUid === user.uid ? 'host' : 'guest';
    setRematchPending(true);
    try {
      await voteOrResetRematch({ room: activeRoom, myRole });
    } finally {
      setRematchPending(false);
    }
  };

  const handleBackToLobby = useCallback(() => {
    setActiveRoomCode(null);
    setActiveRoom(null);
    setHistoryPreviewRoom(null);
    setSubScreen('none');
    if (user) {
      loadLobbyData(user.uid);
    }
  }, [loadLobbyData, user]);

  const handleLeaveSetupRoom = async () => {
    if (!activeRoom) {
      handleBackToLobby();
      return;
    }
    if (activeRoom.opponentType === 'local') {
      setActiveRoom(null);
      setSubScreen('none');
      return;
    }

    const isHost = user?.uid === activeRoom.hostUid;
    const shouldCleanup =
      isHost &&
      activeRoom.turnCount === 0 &&
      (activeRoom.opponentType === 'bot' || activeRoom.guestUid === '');

    const code = activeRoom.roomCode;
    setActiveRoomCode(null);
    setActiveRoom(null);
    setSubScreen('none');

    if (shouldCleanup) {
      await cancelWaitingRoom(code).catch(() => {});
    }
    if (user) {
      await loadLobbyData(user.uid);
    }
  };

  const handleForfeitMatch = useCallback(async () => {
    if (!activeRoom) {
      handleBackToLobby();
      return;
    }
    if (activeRoom.opponentType === 'local') {
      if (activeRoom.turnCount > 0) {
        const forfeiter = activeRoom.currentTurn;
        const winnerRole: PlayerRole = forfeiter === 'host' ? 'guest' : 'host';
        const forfeiterName =
          forfeiter === 'host' ? activeRoom.hostName : activeRoom.guestName;
        const winnerName =
          winnerRole === 'host' ? activeRoom.hostName : activeRoom.guestName;
        const winReason = `${forfeiterName} exited the match — ${winnerName} wins by default.`.slice(
          0,
          140
        );
        const resolution: TurnResolution = {
          nextBoard: activeRoom.boardState,
          nextTurn: winnerRole,
          nextQueenStatus: activeRoom.queenStatus,
          hostScore: activeRoom.hostScore,
          guestScore: activeRoom.guestScore,
          hostPocketed: activeRoom.hostPocketed,
          guestPocketed: activeRoom.guestPocketed,
          status: 'finished',
          winnerRole,
          winReason,
          summary: winReason,
          foul: false,
          queenEvent: 'none',
        };
        setLocalMatches(
          saveLocalMatchRecord({
            room: activeRoom,
            resolution,
            finishType: 'forfeit',
          })
        );
        setCheers([]);
        setActiveRoom({
          ...activeRoom,
          status: 'finished',
          winnerRole,
          winReason,
          lastShotSummary: winReason,
          currentTurn: winnerRole,
          rematchHostReady: false,
          rematchGuestReady: false,
        });
        return;
      }
      handleBackToLobby();
      return;
    }

    if (!user) {
      handleBackToLobby();
      return;
    }
    const myRole: PlayerRole = activeRoom.hostUid === user.uid ? 'host' : 'guest';
    const nextTurnCount = Math.min(500, activeRoom.turnCount + 1);
    const key = `${activeRoom.roomCode}_${nextTurnCount}`;
    recordedStatsKeyRef.current = key;
    recordedMatchDocKeyRef.current = key;
    try {
      await forfeitRoomMatch({
        room: activeRoom,
        myRole,
        myUid: user.uid,
      });
      const refreshedStats = await syncUserProfile(user);
      setMyStats(refreshedStats);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not exit match cleanly.');
    } finally {
      handleBackToLobby();
    }
  }, [activeRoom, handleBackToLobby, user]);

  const handleOpenRules = useCallback(() => {
    setRulesOpen(true);
  }, []);

  const handleInspectMatchVictory = (m: MatchRecord) => {
    const preview: RoomDocument = {
      roomCode: m.roomCode,
      mode: m.mode,
      boardStyle: 'classic',
      discStyle: 'wood',
      isPrivate: true,
      styleFinalized: true,
      opponentType: m.opponentType,
      status: 'finished',
      hostUid: m.hostUid,
      hostName: m.hostName,
      hostPhoto: m.hostPhoto,
      guestUid: m.guestUid,
      guestName: m.guestName,
      guestPhoto: m.guestPhoto,
      currentTurn: m.winnerRole,
      hostScore: m.hostScore,
      guestScore: m.guestScore,
      hostPocketed: m.hostPocketed,
      guestPocketed: m.guestPocketed,
      queenStatus: m.queenStatus,
      winnerRole: m.winnerRole,
      winReason: m.winReason,
      lastShotSummary: m.winReason,
      turnCount: 1,
      voiceLive: true,
      rematchHostReady: false,
      rematchGuestReady: false,
      boardState: [],
    };
    setHistoryPreviewRoom(preview);
  };

  const handleSelectNavTab = (tab: AppNavTab) => {
    setSubScreen('none');
    setNavTab(tab);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-light-surface dark:bg-dark-surface flex items-center justify-center">
        <p className="font-display text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Loading Carrom Strike...
        </p>
      </div>
    );
  }

  const mergedMatches = [...recentMatches, ...localMatches].sort((a, b) => {
    const at = (a.createdAt as { seconds?: number })?.seconds || 0;
    const bt = (b.createdAt as { seconds?: number })?.seconds || 0;
    return bt - at;
  });

  let content: React.ReactNode;
  if (historyPreviewRoom && user) {
    const myRole: PlayerRole = historyPreviewRoom.hostUid === user.uid ? 'host' : 'guest';
    content = (
      <VictoryRematchView
        room={historyPreviewRoom}
        myRole={myRole}
        cheers={[]}
        isHistoryPreview
        rematchPending={false}
        onSendCheer={async () => {}}
        onToggleVoice={handleToggleVoice}
        onPlayRematch={async () => {}}
        onBackToLobby={handleBackToLobby}
      />
    );
  } else if (activeRoom && (user || activeRoom.opponentType === 'local')) {
    const myRole: PlayerRole =
      activeRoom.opponentType === 'local'
        ? 'host'
        : user && activeRoom.hostUid === user.uid
        ? 'host'
        : 'guest';
    const effectiveUid = user?.uid || activeRoom.hostUid || 'LOCAL_P1';

    if (activeRoom.status === 'finished') {
      content = (
        <VictoryRematchView
          room={activeRoom}
          myRole={myRole}
          cheers={cheers}
          rematchPending={rematchPending}
          micActive={micActive}
          voiceState={voiceState}
          onSendCheer={handleSendCheer}
          onToggleVoice={handleToggleVoice}
          onPlayRematch={handlePlayRematch}
          onBackToLobby={handleBackToLobby}
        />
      );
    } else if (activeRoom.status === 'playing') {
      content = (
        <CarromBoardCanvas
          room={activeRoom}
          myUid={effectiveUid}
          myRole={myRole}
          cheers={cheers}
          micActive={micActive}
          speakerMuted={speakerMuted}
          voiceState={voiceState}
          onCommitShot={handleCommitShot}
          onToggleMic={handleToggleMic}
          onToggleSpeaker={handleToggleSpeaker}
          onSendCheer={handleSendCheer}
          onOpenRules={handleOpenRules}
          onForfeitMatch={handleForfeitMatch}
        />
      );
    } else {
      content = (
        <PrivateRoomSetupView
          room={activeRoom}
          myRole={myRole}
          friends={friends}
          micActive={micActive}
          voiceState={voiceState}
          onUpdateSetup={handleUpdateRoomSetup}
          onToggleVoice={handleToggleVoice}
          onInviteFriendToRoom={handleInviteFriendToCurrentRoom}
          onBack={handleLeaveSetupRoom}
        />
      );
    }
  } else if (!user) {
    content = (
      <LoginOnboardingView
        actionError={actionError}
        signingIn={signingIn}
        onSignIn={handleSignIn}
        onPlayOffline2P={handlePlayOffline2P}
      />
    );
  } else if (subScreen === 'join') {
    content = (
      <JoinRoomView
        initialCode={joinInitialCode}
        actionError={actionError}
        onBack={() => {
          setActionError('');
          setSubScreen('none');
        }}
        onJoinRoom={handleJoinRoom}
      />
    );
  } else if (subScreen === 'settings') {
    content = (
      <AudioSettingsView
        user={user}
        myStats={myStats}
        prefs={audioPrefs}
        darkMode={darkMode}
        onChangePrefs={setAudioPrefs}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onUpdateDisplayName={handleUpdateDisplayName}
        onUpdateProfilePhoto={handleUpdateProfilePhoto}
        onSignOut={handleSignOut}
        onBack={() => setSubScreen('none')}
      />
    );
  } else if (navTab === 'circle') {
    content = (
      <FriendCircleView
        user={user}
        myStats={myStats}
        friends={friends}
        clubPlayers={clubPlayers}
        onAddFriendByCode={handleAddFriendByCode}
        onChallenge={async (opponentType) => {
          await handleCreateRoom(opponentType);
        }}
        onInviteFriend={handleInviteFriendToMatch}
        onOpenSettings={() => setSubScreen('settings')}
        onSelectNavTab={handleSelectNavTab}
      />
    );
  } else if (navTab === 'matches') {
    content = (
      <MatchHistoryView
        user={user}
        myStats={myStats}
        recentMatches={mergedMatches}
        onRematchFromHistory={async (opponentType, mode) => {
          await handleCreateRoom(opponentType, mode);
        }}
        onInspectVictory={handleInspectMatchVictory}
        onOpenSettings={() => setSubScreen('settings')}
        onSelectNavTab={handleSelectNavTab}
      />
    );
  } else {
    content = (
      <HomeLobbyView
        user={user}
        myStats={myStats}
        selectedMode={selectedMode}
        friends={friends}
        openRooms={openRooms}
        actionError={actionError}
        onSelectMode={setSelectedMode}
        onCreateRoom={async (opponentType) => {
          await handleCreateRoom(opponentType);
        }}
        onInviteFriend={handleInviteFriendToMatch}
        onOpenJoinRoom={() => {
          setActionError('');
          setJoinInitialCode('');
          setSubScreen('join');
        }}
        onJoinOpenRoom={handleJoinRoom}
        onOpenSettings={() => setSubScreen('settings')}
        onSelectNavTab={handleSelectNavTab}
      />
    );
  }

  const isPlayingScreen = Boolean(
    !historyPreviewRoom &&
      activeRoom?.status === 'playing' &&
      (user || activeRoom.opponentType === 'local')
  );
  const topInvite = user && !isPlayingScreen ? incomingInvites[0] : undefined;

  return (
    <div
      className={`${
        isPlayingScreen
          ? 'h-[100dvh] max-h-[100dvh] overflow-hidden overscroll-none'
          : 'min-h-screen'
      } bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface`}
    >
      {/* Live Incoming Match / Friend Invite Join Notification Banner */}
      {topInvite && (
        <div
          role="region"
          aria-live="polite"
          aria-label="Incoming invite notification"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[min(94vw,430px)] rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border-2 border-light-primary dark:border-dark-primary shadow-xl p-3 flex flex-col gap-2.5 animate-in fade-in slide-in-from-top-3 duration-200"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative shrink-0">
              <PlayerAvatar
                src={topInvite.fromPhoto}
                name={topInvite.fromName}
                sizeClass="w-10 h-10"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center">
                <span className="material-symbols-outlined !text-[10px]" aria-hidden="true">
                  {topInvite.kind === 'match' ? 'sports_esports' : 'person_add'}
                </span>
              </span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-light-primary/15 text-light-primary dark:text-dark-primary font-label text-[10px] uppercase tracking-wider">
                  {topInvite.kind === 'match' ? 'Match Invite' : 'Friend Invite'}
                </span>
                {incomingInvites.length > 1 && (
                  <span className="font-mono text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    +{incomingInvites.length - 1} more
                  </span>
                )}
              </div>
              <p className="font-title text-title-sm text-light-on-surface dark:text-dark-on-surface truncate">
                {topInvite.fromName}{' '}
                {topInvite.kind === 'match'
                  ? `invited you to Room ${topInvite.roomCode}`
                  : 'added you to Friend Circle'}
              </p>
              {topInvite.kind === 'match' && (
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                  {formatModeLabel(topInvite.mode)} · 2-Player Live Match
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={respondingInviteId === topInvite.inviteId}
              onClick={() => handleDeclineInvite(topInvite)}
              className="py-2 px-3 rounded-md bg-light-surface-container-highest dark:bg-dark-surface-container-highest text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-variant disabled:opacity-50"
            >
              Decline
            </button>
            <button
              type="button"
              disabled={respondingInviteId === topInvite.inviteId}
              onClick={() => handleAcceptInvite(topInvite)}
              className="py-2 px-3 rounded-md bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60 inline-flex items-center justify-center gap-1"
            >
              <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                {topInvite.kind === 'match' ? 'login' : 'check'}
              </span>
              <span>
                {respondingInviteId === topInvite.inviteId
                  ? 'Joining...'
                  : topInvite.kind === 'match'
                  ? 'Join Match'
                  : 'Accept Friend'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Immediate Friend Added / Invite Sent Toast */}
      {toastNotice && !topInvite && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,390px)] rounded-xl bg-light-primary text-light-on-primary shadow-lg px-3.5 py-2.5 flex items-center gap-2.5"
        >
          <span className="material-symbols-outlined text-title-md shrink-0" aria-hidden="true">
            {toastNotice.kind === 'friend' ? 'how_to_reg' : 'notifications_active'}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-label text-label-md truncate">{toastNotice.title}</p>
            {toastNotice.subtitle && (
              <p className="font-body text-body-sm opacity-90 truncate">
                {toastNotice.subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setToastNotice(null)}
            aria-label="Dismiss notification"
            className="shrink-0 opacity-80 hover:opacity-100"
          >
            <span className="material-symbols-outlined text-body-md" aria-hidden="true">
              close
            </span>
          </button>
        </div>
      )}

      {content}
      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BoardRoomApp />
    </ErrorBoundary>
  );
}
