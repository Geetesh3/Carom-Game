import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { PlayerRole, RoomVoiceSignal, VoiceConnectionStatus } from '../types/carrom';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
};

interface UseWebRTCVoiceOptions {
  enabled: boolean;
  roomCode: string;
  myUid: string;
  myRole: PlayerRole;
  isBotOpponent: boolean;
  micActive: boolean;
  speakerMuted: boolean;
  noiseCancellation: boolean;
}

export interface WebRTCVoiceState {
  status: VoiceConnectionStatus;
  isLocalSpeaking: boolean;
  isRemoteSpeaking: boolean;
  remoteMicActive: boolean;
  hasMicStream: boolean;
  errorMessage: string;
  retryMic: () => void;
}

function makeSessionId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function useWebRTCVoice({
  enabled,
  roomCode,
  myUid,
  myRole,
  isBotOpponent,
  micActive,
  speakerMuted,
  noiseCancellation,
}: UseWebRTCVoiceOptions): WebRTCVoiceState {
  const [status, setStatus] = useState<VoiceConnectionStatus>('off');
  const [isLocalSpeaking, setIsLocalSpeaking] = useState(false);
  const [isRemoteSpeaking, setIsRemoteSpeaking] = useState(false);
  const [remoteMicActive, setRemoteMicActive] = useState(false);
  const [hasMicStream, setHasMicStream] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [micRetryTick, setMicRetryTick] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const sessionIdRef = useRef<string>(makeSessionId());
  const localCandidatesRef = useRef<string[]>([]);
  const addedRemoteCandidatesRef = useRef<Set<string>>(new Set());
  const appliedRemoteSdpRef = useRef<string>('');
  const lastRemoteSessionRef = useRef<string>('');
  const micActiveRef = useRef(micActive);
  const localSpeakingRef = useRef(false);
  const candidateFlushTimerRef = useRef<number | null>(null);

  micActiveRef.current = micActive;

  const retryMic = useCallback(() => {
    setErrorMessage('');
    setMicRetryTick((t) => t + 1);
  }, []);

  // Keep remote <audio> element mute state synced without tearing down connection
  useEffect(() => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = speakerMuted;
      if (!speakerMuted && remoteAudioRef.current.srcObject) {
        remoteAudioRef.current.play().catch(() => {});
      }
    }
  }, [speakerMuted]);

  // Toggle local audio track enabled & notify peer immediately
  useEffect(() => {
    const stream = localStreamRef.current;
    if (stream) {
      stream.getAudioTracks().forEach((track) => {
        track.enabled = micActive;
      });
    }
    if (!micActive) {
      setIsLocalSpeaking(false);
      localSpeakingRef.current = false;
    }

    if (enabled && !isBotOpponent && roomCode && myUid) {
      updateDoc(doc(db, 'rooms', roomCode, 'voice', myRole), {
        micActive,
        speaking: micActive ? localSpeakingRef.current : false,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }, [micActive, enabled, isBotOpponent, roomCode, myUid, myRole]);

  // Unlock audio autoplay on any pointer gesture if remote audio was paused by browser policy
  useEffect(() => {
    const unlock = () => {
      const audioEl = remoteAudioRef.current;
      if (audioEl && audioEl.srcObject && audioEl.paused && !speakerMuted) {
        audioEl.play().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, [speakerMuted]);

  useEffect(() => {
    if (!enabled || !roomCode || !myUid) {
      setStatus('off');
      setIsLocalSpeaking(false);
      setIsRemoteSpeaking(false);
      setRemoteMicActive(false);
      setHasMicStream(false);
      return;
    }

    // Bot rooms do not use remote WebRTC peers; capture local mic only for self-check if requested
    if (isBotOpponent) {
      setStatus('bot-ready');
      setRemoteMicActive(true);
      setIsRemoteSpeaking(false);
      if (!micActive) {
        setHasMicStream(false);
        return;
      }

      let cancelled = false;
      let stream: MediaStream | null = null;
      let audioCtx: AudioContext | null = null;
      let vadTimer: number | null = null;

      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        navigator.mediaDevices
          .getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: noiseCancellation,
              autoGainControl: true,
            },
          })
          .then((s) => {
            if (cancelled) {
              s.getTracks().forEach((t) => t.stop());
              return;
            }
            stream = s;
            localStreamRef.current = s;
            s.getAudioTracks().forEach((t) => {
              t.enabled = micActiveRef.current;
            });
            setHasMicStream(true);
            setErrorMessage('');

            try {
              const Ctx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext })
                  .webkitAudioContext;
              audioCtx = new Ctx();
              const src = audioCtx.createMediaStreamSource(s);
              const analyser = audioCtx.createAnalyser();
              analyser.fftSize = 256;
              src.connect(analyser);
              const data = new Uint8Array(analyser.frequencyBinCount);
              vadTimer = window.setInterval(() => {
                if (!micActiveRef.current) {
                  setIsLocalSpeaking(false);
                  return;
                }
                analyser.getByteTimeDomainData(data);
                let sum = 0;
                for (let i = 0; i < data.length; i++) {
                  const v = (data[i] - 128) / 128;
                  sum += v * v;
                }
                const rms = Math.sqrt(sum / data.length);
                setIsLocalSpeaking(rms > 0.035);
              }, 220);
            } catch {
              // ignore analyser fallback
            }
          })
          .catch(() => {
            if (!cancelled) {
              setHasMicStream(false);
              setErrorMessage('Microphone permission denied');
            }
          });
      }

      return () => {
        cancelled = true;
        if (vadTimer !== null) clearInterval(vadTimer);
        if (audioCtx) audioCtx.close().catch(() => {});
        if (stream) stream.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      };
    }

    if (
      typeof window === 'undefined' ||
      typeof RTCPeerConnection === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setStatus('unsupported');
      setErrorMessage('WebRTC voice is not supported in this browser.');
      return;
    }

    let cancelled = false;
    const oppRole: PlayerRole = myRole === 'host' ? 'guest' : 'host';
    const myVoiceDocRef = doc(db, 'rooms', roomCode, 'voice', myRole);
    const oppVoiceDocRef = doc(db, 'rooms', roomCode, 'voice', oppRole);

    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.setAttribute('playsinline', 'true');
    audioEl.muted = speakerMuted;
    remoteAudioRef.current = audioEl;

    let audioCtx: AudioContext | null = null;
    let vadTimer: number | null = null;
    let unsubRemote: (() => void) | null = null;
    let lastPublishedSpeaking = false;

    const closePeer = () => {
      if (candidateFlushTimerRef.current !== null) {
        clearTimeout(candidateFlushTimerRef.current);
        candidateFlushTimerRef.current = null;
      }
      if (pcRef.current) {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
        pcRef.current = null;
      }
      localCandidatesRef.current = [];
      addedRemoteCandidatesRef.current.clear();
      appliedRemoteSdpRef.current = '';
    };

    const startPeerSession = async () => {
      setStatus('connecting');
      setErrorMessage('');

      // 1. Capture microphone if possible; otherwise fall back to receive-only
      let localStream: MediaStream | null = null;
      try {
        localStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: noiseCancellation,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          localStream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = localStream;
        localStream.getAudioTracks().forEach((t) => {
          t.enabled = micActiveRef.current;
        });
        setHasMicStream(true);
      } catch {
        if (cancelled) return;
        setHasMicStream(false);
        setErrorMessage('Mic blocked — listening only');
      }

      const setupPeerConnection = (sessionId: string): RTCPeerConnection => {
        closePeer();
        sessionIdRef.current = sessionId;
        const pc = new RTCPeerConnection(RTC_CONFIG);
        pcRef.current = pc;

        if (localStream && localStream.getAudioTracks().length > 0) {
          localStream.getAudioTracks().forEach((track) => {
            pc.addTrack(track, localStream!);
          });
        } else {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        }

        pc.ontrack = (event) => {
          const remoteStream = event.streams[0] || new MediaStream([event.track]);
          remoteStreamRef.current = remoteStream;
          audioEl.srcObject = remoteStream;
          audioEl.muted = speakerMuted;
          audioEl.play().catch(() => {});
          setStatus('connected');
        };

        pc.onconnectionstatechange = () => {
          if (cancelled) return;
          if (pc.connectionState === 'connected') {
            setStatus(localStream ? 'connected' : 'mic-denied');
          } else if (
            pc.connectionState === 'connecting' ||
            pc.connectionState === 'new'
          ) {
            setStatus('connecting');
          }
        };

        pc.onicecandidate = (event) => {
          if (!event.candidate || cancelled) return;
          if (localCandidatesRef.current.length >= 30) return;
          const serialized = JSON.stringify(event.candidate.toJSON()).slice(0, 510);
          localCandidatesRef.current.push(serialized);
          if (candidateFlushTimerRef.current === null) {
            candidateFlushTimerRef.current = window.setTimeout(() => {
              candidateFlushTimerRef.current = null;
              if (cancelled) return;
              updateDoc(myVoiceDocRef, {
                candidates: localCandidatesRef.current.slice(0, 30),
                updatedAt: serverTimestamp(),
              }).catch(() => {});
            }, 250);
          }
        };

        return pc;
      };

      // Local & remote voice activity detection
      try {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        audioCtx = new Ctx();

        let localAnalyser: AnalyserNode | null = null;
        if (localStream && localStream.getAudioTracks().length > 0) {
          const src = audioCtx.createMediaStreamSource(localStream);
          localAnalyser = audioCtx.createAnalyser();
          localAnalyser.fftSize = 256;
          src.connect(localAnalyser);
        }

        let remoteAnalyserConnected = false;
        let remoteAnalyser: AnalyserNode | null = null;
        const sampleBuf = new Uint8Array(128);

        vadTimer = window.setInterval(() => {
          if (cancelled) return;

          if (localAnalyser && micActiveRef.current) {
            localAnalyser.getByteTimeDomainData(sampleBuf);
            let sum = 0;
            for (let i = 0; i < sampleBuf.length; i++) {
              const v = (sampleBuf[i] - 128) / 128;
              sum += v * v;
            }
            const speakingNow = Math.sqrt(sum / sampleBuf.length) > 0.032;
            localSpeakingRef.current = speakingNow;
            setIsLocalSpeaking(speakingNow);
            if (speakingNow !== lastPublishedSpeaking) {
              lastPublishedSpeaking = speakingNow;
              updateDoc(myVoiceDocRef, {
                speaking: speakingNow,
                updatedAt: serverTimestamp(),
              }).catch(() => {});
            }
          } else {
            setIsLocalSpeaking(false);
          }

          if (!remoteAnalyserConnected && remoteStreamRef.current && audioCtx) {
            try {
              const rSrc = audioCtx.createMediaStreamSource(remoteStreamRef.current);
              remoteAnalyser = audioCtx.createAnalyser();
              remoteAnalyser.fftSize = 256;
              rSrc.connect(remoteAnalyser);
              remoteAnalyserConnected = true;
            } catch {
              // stream not ready
            }
          }

          if (remoteAnalyser) {
            remoteAnalyser.getByteTimeDomainData(sampleBuf);
            let sum = 0;
            for (let i = 0; i < sampleBuf.length; i++) {
              const v = (sampleBuf[i] - 128) / 128;
              sum += v * v;
            }
            setIsRemoteSpeaking(Math.sqrt(sum / sampleBuf.length) > 0.025);
          }
        }, 280);
      } catch {
        // fallback cleanly
      }

      if (myRole === 'host') {
        const sid = makeSessionId();
        const pc = setupPeerConnection(sid);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        await setDoc(myVoiceDocRef, {
          uid: myUid,
          role: 'host',
          sessionId: sid,
          sdpType: 'offer',
          sdp: (offer.sdp || '').slice(0, 24576),
          candidates: [],
          micActive: micActiveRef.current,
          speaking: false,
          updatedAt: serverTimestamp(),
        }).catch(() => {});

        unsubRemote = onSnapshot(
          oppVoiceDocRef,
          async (snap) => {
            if (!snap.exists() || cancelled) return;
            const remote = snap.data() as RoomVoiceSignal;
            setRemoteMicActive(remote.micActive);
            if (remote.speaking) setIsRemoteSpeaking(true);

            const activePc = pcRef.current;
            if (!activePc) return;

            if (
              remote.sdpType === 'answer' &&
              remote.sdp &&
              remote.sessionId === sessionIdRef.current &&
              appliedRemoteSdpRef.current !== `${remote.sessionId}:${remote.sdp}`
            ) {
              appliedRemoteSdpRef.current = `${remote.sessionId}:${remote.sdp}`;
              try {
                await activePc.setRemoteDescription({
                  type: 'answer',
                  sdp: remote.sdp,
                });
              } catch {
                // ignore duplicate SDP state
              }
            }

            if (activePc.remoteDescription && Array.isArray(remote.candidates)) {
              for (const raw of remote.candidates) {
                if (addedRemoteCandidatesRef.current.has(raw)) continue;
                addedRemoteCandidatesRef.current.add(raw);
                try {
                  await activePc.addIceCandidate(JSON.parse(raw));
                } catch {
                  // ignore malformed candidate
                }
              }
            }
          },
          () => {}
        );
      } else {
        // Guest listens for host offer and answers it
        unsubRemote = onSnapshot(
          oppVoiceDocRef,
          async (snap) => {
            if (!snap.exists() || cancelled) return;
            const remote = snap.data() as RoomVoiceSignal;
            setRemoteMicActive(remote.micActive);
            if (remote.speaking) setIsRemoteSpeaking(true);

            if (
              remote.sdpType === 'offer' &&
              remote.sdp &&
              remote.sessionId !== lastRemoteSessionRef.current
            ) {
              lastRemoteSessionRef.current = remote.sessionId;
              const pc = setupPeerConnection(remote.sessionId);
              appliedRemoteSdpRef.current = `${remote.sessionId}:${remote.sdp}`;
              try {
                await pc.setRemoteDescription({ type: 'offer', sdp: remote.sdp });
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                await setDoc(myVoiceDocRef, {
                  uid: myUid,
                  role: 'guest',
                  sessionId: remote.sessionId,
                  sdpType: 'answer',
                  sdp: (answer.sdp || '').slice(0, 24576),
                  candidates: [],
                  micActive: micActiveRef.current,
                  speaking: false,
                  updatedAt: serverTimestamp(),
                }).catch(() => {});
              } catch {
                // ignore offer race
              }
            }

            const activePc = pcRef.current;
            if (
              activePc &&
              activePc.remoteDescription &&
              Array.isArray(remote.candidates)
            ) {
              for (const raw of remote.candidates) {
                if (addedRemoteCandidatesRef.current.has(raw)) continue;
                addedRemoteCandidatesRef.current.add(raw);
                try {
                  await activePc.addIceCandidate(JSON.parse(raw));
                } catch {
                  // ignore candidate failure
                }
              }
            }
          },
          () => {}
        );
      }
    };

    startPeerSession().catch(() => {});

    return () => {
      cancelled = true;
      if (unsubRemote) unsubRemote();
      if (vadTimer !== null) clearInterval(vadTimer);
      if (audioCtx) audioCtx.close().catch(() => {});
      closePeer();
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      audioEl.srcObject = null;
      remoteStreamRef.current = null;
      remoteAudioRef.current = null;
      deleteDoc(myVoiceDocRef).catch(() => {});
    };
  }, [enabled, roomCode, myUid, myRole, isBotOpponent, noiseCancellation, micRetryTick]);

  return {
    status: !micActive && status === 'mic-denied' ? 'off' : status,
    isLocalSpeaking: micActive && isLocalSpeaking,
    isRemoteSpeaking,
    remoteMicActive,
    hasMicStream,
    errorMessage,
    retryMic,
  };
}
