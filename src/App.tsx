import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { AudioSettingsView } from './components/AudioSettingsView';
import { CarromBoardCanvas } from './components/CarromBoardCanvas';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FriendCircleView } from './components/FriendCircleView';
import { HomeLobbyView } from './components/HomeLobbyView';
import { JoinRoomView } from './components/JoinRoomView';
import { LoginOnboardingView } from './components/LoginOnboardingView';
import { MatchHistoryView } from './components/MatchHistoryView';
import { PrivateRoomSetupView } from './components/PrivateRoomSetupView';
import { RulesModal } from './components/RulesModal';
import type { AppNavTab } from './components/StitchHeaderAndNav';
import { VictoryRematchView } from './components/VictoryRematchView';
import type { TurnResolution } from './engine/carromPhysics';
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
  createRoom,
  fetchLeaderboard,
  fetchMyFriends,
  fetchMyRecentMatches,
  fetchOpenWaitingRooms,
  forfeitRoomMatch,
  joinRoom,
  recordCompletedMatch,
  recordMyFinishedRoomStats,
  sendRoomCheer,
  submitShotResult,
  syncUserProfile,
  toggleRoomVoice,
  updatePlayerDisplayName,
  updatePlayerPhoto,
  updateRoomSetup,
  voteOrResetRematch,
} from './services/roomService';
import type {
  AudioSettingsPrefs,
  BoardStyle,
  CheerType,
  DiscStyle,
  FriendEntry,
  GameMode,
  MatchRecord,
  OpponentType,
  PlayerPublicStats,
  PlayerRole,
  RoomCheer,
  RoomDocument,
} from './types/carrom';

const DEFAULT_AUDIO_PREFS: AudioSettingsPrefs = {
  autoJoinVoice: true,
  noiseCancellation: true,
  sfxVolume: 85,
  hapticsEnabled: true,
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
  const [clubPlayers, setClubPlayers] = useState<PlayerPublicStats[]>([]);
  const [friends, setFriends] = useState<FriendEntry[]>([]);

  const [signingIn, setSigningIn] = useState(false);
  const [actionError, setActionError] = useState('');
  const [rematchPending, setRematchPending] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(loadInitialDarkMode);
  const [audioPrefs, setAudioPrefs] = useState<AudioSettingsPrefs>(loadInitialAudioPrefs);

  const recordedStatsKeyRef = useRef<string>('');
  const recordedMatchDocKeyRef = useRef<string>('');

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

  // Sync audio & haptic preferences to soundFX
  useEffect(() => {
    soundFX.volume = audioPrefs.sfxVolume / 100;
    soundFX.hapticsEnabled = audioPrefs.hapticsEnabled;
    soundFX.enabled =
      audioPrefs.sfxVolume > 0 && (activeRoom ? activeRoom.voiceLive : true);
    try {
      localStorage.setItem('boardroom_audio_prefs', JSON.stringify(audioPrefs));
    } catch {
      // ignore storage quota errors
    }
  }, [audioPrefs, activeRoom]);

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
        setSubScreen('none');
        setNavTab('lobby');
      }
    });
    return unsub;
  }, [loadLobbyData]);

  // Live Room Listener
  useEffect(() => {
    if (!authReady || !user || !activeRoomCode) {
      setActiveRoom(null);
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

  const handleCreateRoom = async (
    opponentType: OpponentType,
    overrideMode?: GameMode
  ) => {
    if (!user) return;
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
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not create room.');
    }
  };

  const handleUpdateRoomSetup = async (updates: {
    mode?: GameMode;
    boardStyle?: BoardStyle;
    discStyle?: DiscStyle;
    isPrivate?: boolean;
    styleFinalized?: boolean;
    opponentType?: OpponentType;
    status?: 'setup' | 'waiting' | 'playing';
  }) => {
    if (!activeRoom) return;
    setActionError('');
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

  const handleAddFriendByCode = async (code: string): Promise<FriendEntry> => {
    if (!user) {
      throw new Error('Sign in required to add friends.');
    }
    const added = await addFriendByCode(user.uid, code);
    setFriends((prev) => [added, ...prev.filter((f) => f.uid !== added.uid)]);
    return added;
  };

  const handleCommitShot = useCallback(
    async (resolution: TurnResolution) => {
      if (!activeRoom || !user) return;
      const nextTurnCount = Math.min(500, activeRoom.turnCount + 1);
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

  const handleToggleVoice = async () => {
    if (historyPreviewRoom) {
      const next = !historyPreviewRoom.voiceLive;
      setHistoryPreviewRoom({ ...historyPreviewRoom, voiceLive: next });
      return;
    }
    if (!activeRoom) return;
    await toggleRoomVoice(activeRoom.roomCode, !activeRoom.voiceLive);
  };

  const handleSendCheer = async (cheerType: CheerType, message: string) => {
    if (!activeRoom || !user) return;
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
  };

  const handlePlayRematch = async () => {
    if (!activeRoom || !user || rematchPending) return;
    const myRole: PlayerRole = activeRoom.hostUid === user.uid ? 'host' : 'guest';
    setRematchPending(true);
    try {
      await voteOrResetRematch({ room: activeRoom, myRole });
    } finally {
      setRematchPending(false);
    }
  };

  const handleBackToLobby = () => {
    setActiveRoomCode(null);
    setActiveRoom(null);
    setHistoryPreviewRoom(null);
    setSubScreen('none');
    if (user) {
      loadLobbyData(user.uid);
    }
  };

  const handleLeaveSetupRoom = async () => {
    if (!activeRoom) {
      handleBackToLobby();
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

  const handleForfeitMatch = async () => {
    if (!activeRoom || !user) {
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
  };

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

  let content: React.ReactNode;
  if (!user) {
    content = (
      <LoginOnboardingView
        actionError={actionError}
        signingIn={signingIn}
        onSignIn={handleSignIn}
      />
    );
  } else if (historyPreviewRoom) {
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
  } else if (activeRoom) {
    const myRole: PlayerRole = activeRoom.hostUid === user.uid ? 'host' : 'guest';
    if (activeRoom.status === 'finished') {
      content = (
        <VictoryRematchView
          room={activeRoom}
          myRole={myRole}
          cheers={cheers}
          rematchPending={rematchPending}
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
          myRole={myRole}
          cheers={cheers}
          onCommitShot={handleCommitShot}
          onToggleVoice={handleToggleVoice}
          onSendCheer={handleSendCheer}
          onOpenRules={() => setRulesOpen(true)}
          onForfeitMatch={handleForfeitMatch}
        />
      );
    } else {
      content = (
        <PrivateRoomSetupView
          room={activeRoom}
          myRole={myRole}
          onUpdateSetup={handleUpdateRoomSetup}
          onToggleVoice={handleToggleVoice}
          onBack={handleLeaveSetupRoom}
        />
      );
    }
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
        onChallenge={(opponentType) => handleCreateRoom(opponentType)}
        onOpenSettings={() => setSubScreen('settings')}
        onSelectNavTab={handleSelectNavTab}
      />
    );
  } else if (navTab === 'matches') {
    content = (
      <MatchHistoryView
        user={user}
        myStats={myStats}
        recentMatches={recentMatches}
        onRematchFromHistory={(opponentType, mode) =>
          handleCreateRoom(opponentType, mode)
        }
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
        onCreateRoom={(opponentType) => handleCreateRoom(opponentType)}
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
    user && !historyPreviewRoom && activeRoom?.status === 'playing'
  );

  return (
    <div
      className={`${
        isPlayingScreen
          ? 'h-[100dvh] max-h-[100dvh] overflow-hidden overscroll-none'
          : 'min-h-screen'
      } bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface`}
    >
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
