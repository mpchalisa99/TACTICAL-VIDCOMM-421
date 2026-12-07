import { useCallback, useEffect, useRef, useState } from 'react';
import {
  decodePairingPacket,
  encodePairingPacket,
  extractHostCandidates,
} from '../utils/sdpCodec';

export type CabinRole = 'host' | 'client';
export type FacingMode = 'user' | 'environment';
export type VideoLayoutMode = 'pip' | 'split';

export type LinkStatus =
  | 'scanning'
  | 'signaling-connected'
  | 'negotiating'
  | 'active'
  | 'manual-pairing';

export interface SignalingMessage {
  type: 'register' | 'peer-ready' | 'offer' | 'answer' | 'ice-candidate' | 'peer-left' | 'ping' | 'pong';
  role?: CabinRole;
  peerId?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  ts?: number;
}

/**
 * Optional native bridge contract for Android Capacitor APK builds.
 * When wrapped inside a Capacitor APK with an embedded local WebSocket server,
 * expose `window.__CAPACITOR_VIDCOMM_BRIDGE__` to route signaling messages directly
 * through Java/Kotlin without opening a browser WebSocket client.
 */
export interface NativeSignalingBridge {
  send: (payload: string) => void;
  subscribe: (listener: (payload: string) => void) => () => void;
  isConnected?: () => boolean;
}

declare global {
  interface Window {
    __CAPACITOR_VIDCOMM_BRIDGE__?: NativeSignalingBridge;
  }
}

export const DEFAULT_HOST_ADDRESS = '192.168.1.10:8080';
const STORAGE_ROLE_KEY = 'vidcomm421.role';
const STORAGE_HOST_KEY = 'vidcomm421.hostAddress';
const STORAGE_LAYOUT_KEY = 'vidcomm421.layout';
const RECONNECT_INTERVAL_MS = 2000;
const ICE_GATHER_TIMEOUT_MS = 2800;

/**
 * Strictly offline LAN P2P RTCPeerConnection configuration:
 * zero STUN / TURN internet servers — pure local Host ICE candidates (192.168.1.x).
 */
const OFFLINE_RTC_CONFIG: RTCConfiguration = {
  iceServers: [],
  iceCandidatePoolSize: 2,
};

function readStoredRole(): CabinRole {
  try {
    const val = localStorage.getItem(STORAGE_ROLE_KEY);
    if (val === 'host' || val === 'client') return val;
  } catch {
    // ignore storage errors
  }
  return 'host';
}

function readStoredHostAddress(): string {
  try {
    const val = localStorage.getItem(STORAGE_HOST_KEY);
    if (val && val.trim().length > 0) return val.trim();
  } catch {
    // ignore storage errors
  }
  return DEFAULT_HOST_ADDRESS;
}

function readStoredLayout(): VideoLayoutMode {
  try {
    const val = localStorage.getItem(STORAGE_LAYOUT_KEY);
    if (val === 'pip' || val === 'split') return val;
  } catch {
    // ignore storage errors
  }
  return 'pip';
}

function buildWebSocketUrl(rawAddress: string): string {
  const trimmed = rawAddress.trim().replace(/\/+$/, '');
  if (!trimmed) return `ws://${DEFAULT_HOST_ADDRESS}`;
  if (/^wss?:\/\//i.test(trimmed)) return trimmed;
  return `ws://${trimmed}`;
}

export function formatHostDisplay(rawAddress: string): string {
  const trimmed = rawAddress.trim().replace(/^wss?:\/\//i, '').replace(/\/+$/, '');
  return trimmed || DEFAULT_HOST_ADDRESS;
}

function createPeerId(): string {
  return `vc421-${Math.random().toString(36).slice(2, 8)}`;
}

async function waitForIceGatheringComplete(
  pc: RTCPeerConnection,
  timeoutMs = ICE_GATHER_TIMEOUT_MS
): Promise<void> {
  if (pc.iceGatheringState === 'complete') return;

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', handleState);
      window.clearTimeout(timer);
      resolve();
    };
    const handleState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', handleState);
  });
}

export interface LinkStats {
  fps: number | null;
  latencyMs: number | null;
}

export interface ManualPairingState {
  isBusy: boolean;
  localOfferCode: string;
  localAnswerCode: string;
  hostCandidates: string[];
  error: string | null;
  statusNote: string | null;
}

export interface UseTacticalVidcommResult {
  role: CabinRole;
  setRole: (role: CabinRole) => void;
  hostAddress: string;
  setHostAddress: (address: string) => void;
  wsUrl: string;
  hostDisplay: string;
  layoutMode: VideoLayoutMode;
  setLayoutMode: (mode: VideoLayoutMode) => void;
  linkStatus: LinkStatus;
  linkStats: LinkStats;
  signalingMode: 'ws' | 'capacitor-bridge' | 'manual-qr';
  wsConnected: boolean;
  reconnectAttempts: number;
  mixedContentBlocked: boolean;
  connectedSince: number | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  mediaError: string | null;
  isMicMuted: boolean;
  isCamOff: boolean;
  facingMode: FacingMode;
  isSwapped: boolean;
  setIsSwapped: React.Dispatch<React.SetStateAction<boolean>>;
  toggleSwap: () => void;
  toggleMic: () => void;
  toggleCam: () => void;
  flipCamera: () => Promise<void>;
  retryLocalMedia: () => Promise<void>;
  forceReconnect: () => void;
  disconnectCall: () => void;
  wakeLockActive: boolean;
  wakeLockSupported: boolean;
  manualPairing: ManualPairingState;
  createManualOffer: () => Promise<string | null>;
  acceptManualOfferAndCreateAnswer: (offerCode: string) => Promise<string | null>;
  applyManualAnswer: (answerCode: string) => Promise<boolean>;
  resetManualPairing: () => void;
  localCandidates: string[];
  iceState: RTCIceConnectionState;
}

export function useTacticalVidcomm(): UseTacticalVidcommResult {
  const [role, setRoleState] = useState<CabinRole>(readStoredRole);
  const [hostAddress, setHostAddressState] = useState<string>(readStoredHostAddress);
  const [layoutMode, setLayoutModeState] = useState<VideoLayoutMode>(readStoredLayout);

  const [linkStatus, setLinkStatus] = useState<LinkStatus>('scanning');
  const [signalingMode, setSignalingMode] = useState<'ws' | 'capacitor-bridge' | 'manual-qr'>('ws');
  const [wsConnected, setWsConnected] = useState(false);
  const [reconnectAttempts, setReconnectAttempts] = useState(0);
  const [mixedContentBlocked, setMixedContentBlocked] = useState(false);
  const [connectedSince, setConnectedSince] = useState<number | null>(null);
  const [iceState, setIceState] = useState<RTCIceConnectionState>('new');
  const [localCandidates, setLocalCandidates] = useState<string[]>([]);
  const [linkStats, setLinkStats] = useState<LinkStats>({ fps: null, latencyMs: null });

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isCamOff, setIsCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState<FacingMode>('user');
  const [isSwapped, setIsSwapped] = useState(false);

  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [wakeLockSupported] = useState(
    () => typeof navigator !== 'undefined' && 'wakeLock' in navigator
  );

  const [manualPairing, setManualPairing] = useState<ManualPairingState>({
    isBusy: false,
    localOfferCode: '',
    localAnswerCode: '',
    hostCandidates: [],
    error: null,
    statusNote: null,
  });

  const peerIdRef = useRef<string>(createPeerId());
  const roleRef = useRef<CabinRole>(role);
  const hostAddressRef = useRef<string>(hostAddress);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const isManualModeRef = useRef<boolean>(false);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const isMicMutedRef = useRef<boolean>(false);
  const isCamOffRef = useRef<boolean>(false);
  const facingModeRef = useRef<FacingMode>('user');
  const reconnectNonceState = useState(0);
  const [reconnectNonce, setReconnectNonce] = reconnectNonceState;

  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  useEffect(() => {
    hostAddressRef.current = hostAddress;
  }, [hostAddress]);

  const setRole = useCallback((nextRole: CabinRole) => {
    setRoleState(nextRole);
    roleRef.current = nextRole;
    try {
      localStorage.setItem(STORAGE_ROLE_KEY, nextRole);
    } catch {
      // ignore storage errors
    }
  }, []);

  const setHostAddress = useCallback((nextAddress: string) => {
    setHostAddressState(nextAddress);
    hostAddressRef.current = nextAddress;
    try {
      localStorage.setItem(STORAGE_HOST_KEY, nextAddress.trim());
    } catch {
      // ignore storage errors
    }
  }, []);

  const setLayoutMode = useCallback((nextLayout: VideoLayoutMode) => {
    setLayoutModeState(nextLayout);
    try {
      localStorage.setItem(STORAGE_LAYOUT_KEY, nextLayout);
    } catch {
      // ignore storage errors
    }
  }, []);

  const sendSignal = useCallback((msg: SignalingMessage) => {
    const payload = JSON.stringify({
      ...msg,
      role: roleRef.current,
      peerId: peerIdRef.current,
      ts: Date.now(),
    });

    const nativeBridge = window.__CAPACITOR_VIDCOMM_BRIDGE__;
    if (nativeBridge) {
      try {
        nativeBridge.send(payload);
      } catch {
        // ignore native send failure
      }
      return;
    }

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }, []);

  const closePeerConnection = useCallback((resetRemote = true) => {
    pendingIceRef.current = [];
    const pc = pcRef.current;
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.oniceconnectionstatechange = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // ignore close errors
      }
      pcRef.current = null;
    }
    setIceState('new');
    setConnectedSince(null);
    if (resetRemote) {
      remoteStreamRef.current = null;
      setRemoteStream(null);
      setIsSwapped(false);
    }
  }, []);

  const attachLocalTracksToPeer = useCallback((pc: RTCPeerConnection) => {
    const stream = localStreamRef.current;
    const existingSenders = pc.getSenders();

    if (stream && stream.getTracks().length > 0) {
      stream.getTracks().forEach((track) => {
        const alreadySent = existingSenders.some((s) => s.track && s.track.kind === track.kind);
        if (!alreadySent) {
          pc.addTrack(track, stream);
        }
      });
    } else {
      // Allow receive-only connection if tablet camera/mic is unavailable or denied
      const hasAudio = pc.getTransceivers().some((t) => t.receiver.track.kind === 'audio');
      const hasVideo = pc.getTransceivers().some((t) => t.receiver.track.kind === 'video');
      if (!hasAudio) pc.addTransceiver('audio', { direction: 'recvonly' });
      if (!hasVideo) pc.addTransceiver('video', { direction: 'recvonly' });
    }
  }, []);

  const createPeerConnection = useCallback(
    (trickleIce: boolean): RTCPeerConnection => {
      closePeerConnection(true);

      const pc = new RTCPeerConnection(OFFLINE_RTC_CONFIG);
      pcRef.current = pc;

      const incoming = new MediaStream();
      remoteStreamRef.current = incoming;

      attachLocalTracksToPeer(pc);

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (stream) {
          stream.getTracks().forEach((track) => {
            if (!incoming.getTracks().some((t) => t.id === track.id)) {
              incoming.addTrack(track);
            }
          });
        } else if (event.track) {
          if (!incoming.getTracks().some((t) => t.id === event.track.id)) {
            incoming.addTrack(event.track);
          }
        }
        // Trigger React update with fresh MediaStream reference when new track arrives
        const cloned = new MediaStream(incoming.getTracks());
        remoteStreamRef.current = cloned;
        setRemoteStream(cloned);
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const cand = event.candidate.candidate || '';
        // Track pure local host candidates for diagnostic display
        if (cand.includes(' typ host')) {
          const parts = cand.split(' ');
          if (parts.length >= 6) {
            const entry = `${parts[4]}:${parts[5]}`;
            setLocalCandidates((prev) => (prev.includes(entry) ? prev : [...prev, entry]));
          }
          if (trickleIce) {
            sendSignal({
              type: 'ice-candidate',
              candidate: event.candidate.toJSON(),
            });
          }
        }
      };

      const syncConnectionState = () => {
        const iState = pc.iceConnectionState;
        const cState = pc.connectionState;
        setIceState(iState);

        if (iState === 'connected' || iState === 'completed' || cState === 'connected') {
          setLinkStatus('active');
          setConnectedSince((prev) => prev ?? Date.now());
          setManualPairing((prev) =>
            prev.localOfferCode || prev.localAnswerCode
              ? { ...prev, statusNote: 'LINK ACTIVE • LAN P2P terhubung langsung.' }
              : prev
          );
        } else if (iState === 'checking' || cState === 'connecting') {
          setLinkStatus('negotiating');
        } else if (
          iState === 'disconnected' ||
          iState === 'failed' ||
          iState === 'closed' ||
          cState === 'failed' ||
          cState === 'disconnected'
        ) {
          if (pcRef.current === pc) {
            remoteStreamRef.current = null;
            setRemoteStream(null);
            setConnectedSince(null);
            setIsSwapped(false);
            if (isManualModeRef.current) {
              setLinkStatus('manual-pairing');
            } else {
              const wsOpen = wsRef.current?.readyState === WebSocket.OPEN;
              setLinkStatus(wsOpen ? 'signaling-connected' : 'scanning');
            }
          }
        }
      };

      pc.oniceconnectionstatechange = syncConnectionState;
      pc.onconnectionstatechange = syncConnectionState;

      return pc;
    },
    [attachLocalTracksToPeer, closePeerConnection, sendSignal]
  );

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const queue = pendingIceRef.current;
    pendingIceRef.current = [];
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale ICE candidate
      }
    }
  }, []);

  const initiateAutoOffer = useCallback(async () => {
    if (isManualModeRef.current) return;
    try {
      setLinkStatus('negotiating');
      setLocalCandidates([]);
      const pc = createPeerConnection(true);
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await pc.setLocalDescription(offer);
      sendSignal({ type: 'offer', sdp: pc.localDescription ?? offer });
    } catch {
      setLinkStatus(wsRef.current?.readyState === WebSocket.OPEN ? 'signaling-connected' : 'scanning');
    }
  }, [createPeerConnection, sendSignal]);

  const handleIncomingSignal = useCallback(
    async (raw: string) => {
      if (isManualModeRef.current) return;

      let msg: SignalingMessage;
      try {
        msg = JSON.parse(raw) as SignalingMessage;
      } catch {
        return;
      }

      // Ignore echoed messages originating from self
      if (msg.peerId && msg.peerId === peerIdRef.current) return;

      if (msg.type === 'ping') {
        sendSignal({ type: 'pong' });
        return;
      }

      if (msg.type === 'peer-left') {
        closePeerConnection(true);
        setLinkStatus(wsRef.current?.readyState === WebSocket.OPEN ? 'signaling-connected' : 'scanning');
        return;
      }

      // Deterministic zero-click handshake:
      // COMMAND POST (host) initiates the SDP Offer automatically when CABIN FDC (client) appears.
      if (msg.type === 'register' || msg.type === 'peer-ready') {
        if (roleRef.current === 'host' && msg.role !== 'host') {
          await initiateAutoOffer();
        } else if (roleRef.current === 'client' && msg.role === 'host') {
          sendSignal({ type: 'peer-ready' });
        }
        return;
      }

      if (msg.type === 'offer' && msg.sdp) {
        try {
          setLinkStatus('negotiating');
          setLocalCandidates([]);
          const pc = createPeerConnection(true);
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          await flushPendingIce(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendSignal({ type: 'answer', sdp: pc.localDescription ?? answer });
        } catch {
          closePeerConnection(true);
        }
        return;
      }

      if (msg.type === 'answer' && msg.sdp) {
        const pc = pcRef.current;
        if (!pc || pc.signalingState !== 'have-local-offer') return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          await flushPendingIce(pc);
        } catch {
          // ignore duplicate answer
        }
        return;
      }

      if (msg.type === 'ice-candidate' && msg.candidate) {
        const pc = pcRef.current;
        if (!pc) return;
        if (pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
          } catch {
            // ignore candidate error
          }
        } else {
          pendingIceRef.current.push(msg.candidate);
        }
      }
    },
    [closePeerConnection, createPeerConnection, flushPendingIce, initiateAutoOffer, sendSignal]
  );

  // Acquire local camera + microphone stream
  const acquireLocalMedia = useCallback(async (requestedFacing: FacingMode) => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMediaError('Browser tidak mendukung akses kamera/mikrofon (butuh HTTPS atau APK/localhost).');
      return null;
    }

    try {
      setMediaError(null);
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: requestedFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 24, max: 30 },
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch {
        // Fallback to relaxed constraints if high-res or exact facingMode unavailable
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
      }

      // Preserve current mute / cam-off toggle state across flips
      stream.getAudioTracks().forEach((t) => {
        t.enabled = !isMicMutedRef.current;
      });
      stream.getVideoTracks().forEach((t) => {
        t.enabled = !isCamOffRef.current;
      });

      const previous = localStreamRef.current;
      localStreamRef.current = stream;
      setLocalStream(stream);

      // Hot-swap tracks inside an active RTCPeerConnection without dropping the link
      const pc = pcRef.current;
      if (pc && pc.signalingState !== 'closed') {
        const newVideo = stream.getVideoTracks()[0];
        const newAudio = stream.getAudioTracks()[0];
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        const audioSender = pc.getSenders().find((s) => s.track?.kind === 'audio');
        if (newVideo && videoSender) {
          await videoSender.replaceTrack(newVideo).catch(() => {});
        } else if (newVideo) {
          pc.addTrack(newVideo, stream);
        }
        if (newAudio && audioSender) {
          await audioSender.replaceTrack(newAudio).catch(() => {});
        } else if (newAudio) {
          pc.addTrack(newAudio, stream);
        }
      }

      if (previous) {
        previous.getTracks().forEach((t) => t.stop());
      }

      return stream;
    } catch (err) {
      const errorObj = err as DOMException | undefined;
      if (errorObj?.name === 'NotAllowedError') {
        setMediaError('Izin kamera/mikrofon ditolak. Ketuk aktifkan untuk video 2 arah.');
      } else if (errorObj?.name === 'NotFoundError') {
        setMediaError('Perangkat kamera/mikrofon tidak terdeteksi di unit ini.');
      } else {
        setMediaError('Kamera belum aktif. Pastikan izin browser tersedia.');
      }
      return null;
    }
  }, []);

  useEffect(() => {
    void acquireLocalMedia(facingModeRef.current);
    return () => {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    };
  }, [acquireLocalMedia]);

  // Automatic Screen Wake Lock API (keeps cabin Android tablets awake indefinitely)
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;

    let cancelled = false;

    const requestWakeLock = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      if (wakeLockRef.current && !wakeLockRef.current.released) return;
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (cancelled) {
          await sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener('release', () => {
          setWakeLockActive(false);
          wakeLockRef.current = null;
        });
      } catch {
        setWakeLockActive(false);
      }
    };

    void requestWakeLock();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock();
      }
    };

    const onFirstGesture = () => {
      if (!wakeLockRef.current) {
        void requestWakeLock();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pointerdown', onFirstGesture);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, []);

  // Zero-click WebSocket auto-reconnect loop every 2000ms (or native Capacitor bridge)
  useEffect(() => {
    let disposed = false;

    const clearTimer = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const nativeBridge = window.__CAPACITOR_VIDCOMM_BRIDGE__;
    if (nativeBridge) {
      setSignalingMode('capacitor-bridge');
      setWsConnected(true);
      setMixedContentBlocked(false);
      setLinkStatus((prev) => (prev === 'active' ? 'active' : 'signaling-connected'));
      const unsubscribe = nativeBridge.subscribe((payload) => {
        void handleIncomingSignal(payload);
      });
      sendSignal({ type: 'register' });
      return () => {
        disposed = true;
        unsubscribe();
      };
    }

    const scheduleReconnect = () => {
      if (disposed || isManualModeRef.current) return;
      clearTimer();
      reconnectTimerRef.current = window.setTimeout(() => {
        if (!disposed && !isManualModeRef.current) {
          connectSocket();
        }
      }, RECONNECT_INTERVAL_MS);
    };

    const connectSocket = () => {
      if (disposed || isManualModeRef.current) return;

      const targetUrl = buildWebSocketUrl(hostAddressRef.current);
      setSignalingMode('ws');
      setReconnectAttempts((prev) => prev + 1);

      // Cleanly detect browser Mixed-Content block (https:// page connecting to insecure ws:// LAN IP)
      const isHttpsPage = window.location.protocol === 'https:';
      const isInsecureWs = targetUrl.toLowerCase().startsWith('ws://');
      const isLoopback = /^ws:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(targetUrl);

      if (isHttpsPage && isInsecureWs && !isLoopback) {
        setMixedContentBlocked(true);
        setWsConnected(false);
        setLinkStatus((prev) => (prev === 'active' || prev === 'manual-pairing' ? prev : 'scanning'));
        scheduleReconnect();
        return;
      }

      setMixedContentBlocked(false);

      if (wsRef.current) {
        try {
          wsRef.current.onopen = null;
          wsRef.current.onclose = null;
          wsRef.current.onerror = null;
          wsRef.current.onmessage = null;
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }

      try {
        const ws = new WebSocket(targetUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (disposed) {
            ws.close();
            return;
          }
          setWsConnected(true);
          setReconnectAttempts(0);
          setLinkStatus((prev) => (prev === 'active' ? 'active' : 'signaling-connected'));
          sendSignal({ type: 'register' });
          if (roleRef.current === 'client') {
            sendSignal({ type: 'peer-ready' });
          }
        };

        ws.onmessage = (event) => {
          if (typeof event.data === 'string') {
            void handleIncomingSignal(event.data);
          }
        };

        ws.onerror = () => {
          // onclose immediately follows and handles silent 2s retry loop
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          setWsConnected(false);
          if (!disposed && !isManualModeRef.current) {
            setLinkStatus((prev) => (prev === 'active' ? 'active' : 'scanning'));
            scheduleReconnect();
          }
        };
      } catch (err) {
        const domErr = err as DOMException | undefined;
        if (domErr?.name === 'SecurityError') {
          setMixedContentBlocked(true);
        }
        setWsConnected(false);
        scheduleReconnect();
      }
    };

    connectSocket();

    return () => {
      disposed = true;
      clearTimer();
      if (wsRef.current) {
        try {
          wsRef.current.onopen = null;
          wsRef.current.onclose = null;
          wsRef.current.onerror = null;
          wsRef.current.onmessage = null;
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };
  }, [hostAddress, role, reconnectNonce, handleIncomingSignal, sendSignal]);

  // Cleanup peer connection on unmount
  useEffect(() => {
    return () => {
      closePeerConnection(true);
    };
  }, [closePeerConnection]);

  // Read real WebRTC inbound FPS and candidate-pair RTT latency while link is active
  useEffect(() => {
    if (linkStatus !== 'active') {
      const localTrackFps = localStreamRef.current
        ?.getVideoTracks()[0]
        ?.getSettings?.().frameRate;
      setLinkStats({
        fps: typeof localTrackFps === 'number' && localTrackFps > 0 ? Math.round(localTrackFps) : null,
        latencyMs: null,
      });
      return;
    }

    let cancelled = false;
    const sample = async () => {
      const pc = pcRef.current;
      if (!pc || pc.connectionState === 'closed' || cancelled) return;
      try {
        const stats = await pc.getStats();
        let fps: number | null = null;
        let latencyMs: number | null = null;
        stats.forEach((report) => {
          if (report.type === 'inbound-rtp' && report.kind === 'video') {
            if (typeof report.framesPerSecond === 'number') {
              fps = Math.round(report.framesPerSecond);
            }
          }
          if (
            report.type === 'candidate-pair' &&
            (report.state === 'succeeded' || report.nominated) &&
            typeof report.currentRoundTripTime === 'number'
          ) {
            latencyMs = Math.max(1, Math.round(report.currentRoundTripTime * 1000));
          }
        });
        if (!cancelled) {
          setLinkStats({ fps, latencyMs });
        }
      } catch {
        // ignore transient stats error
      }
    };

    void sample();
    const id = window.setInterval(() => void sample(), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [linkStatus, localStream]);

  const toggleMic = useCallback(() => {
    const nextMuted = !isMicMutedRef.current;
    isMicMutedRef.current = nextMuted;
    setIsMicMuted(nextMuted);
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
  }, []);

  const toggleCam = useCallback(() => {
    const nextOff = !isCamOffRef.current;
    isCamOffRef.current = nextOff;
    setIsCamOff(nextOff);
    localStreamRef.current?.getVideoTracks().forEach((track) => {
      track.enabled = !nextOff;
    });
  }, []);

  const flipCamera = useCallback(async () => {
    const nextFacing: FacingMode = facingModeRef.current === 'user' ? 'environment' : 'user';
    facingModeRef.current = nextFacing;
    setFacingMode(nextFacing);
    await acquireLocalMedia(nextFacing);
  }, [acquireLocalMedia]);

  const retryLocalMedia = useCallback(async () => {
    await acquireLocalMedia(facingModeRef.current);
  }, [acquireLocalMedia]);

  const toggleSwap = useCallback(() => {
    setIsSwapped((prev) => !prev);
  }, []);

  const forceReconnect = useCallback(() => {
    isManualModeRef.current = false;
    setManualPairing({
      isBusy: false,
      localOfferCode: '',
      localAnswerCode: '',
      hostCandidates: [],
      error: null,
      statusNote: null,
    });
    closePeerConnection(true);
    setLinkStatus('scanning');
    setReconnectNonce((n) => n + 1);
  }, [closePeerConnection]);

  const disconnectCall = useCallback(() => {
    sendSignal({ type: 'peer-left' });
    closePeerConnection(true);
    if (isManualModeRef.current) {
      isManualModeRef.current = false;
      setManualPairing({
        isBusy: false,
        localOfferCode: '',
        localAnswerCode: '',
        hostCandidates: [],
        error: null,
        statusNote: null,
      });
      setReconnectNonce((n) => n + 1);
    }
    setLinkStatus(wsRef.current?.readyState === WebSocket.OPEN ? 'signaling-connected' : 'scanning');
  }, [closePeerConnection, sendSignal]);

  // --- Backup Offline QR / Code Manual WebRTC Pairing (Zero WebSocket Server Needed) ---

  const createManualOffer = useCallback(async (): Promise<string | null> => {
    isManualModeRef.current = true;
    setSignalingMode('manual-qr');
    setLinkStatus('manual-pairing');
    setLocalCandidates([]);
    setManualPairing({
      isBusy: true,
      localOfferCode: '',
      localAnswerCode: '',
      hostCandidates: [],
      error: null,
      statusNote: 'Mengumpulkan Host ICE Candidate LAN lokal...',
    });

    try {
      const pc = createPeerConnection(false);
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await pc.setLocalDescription(offer);
      await waitForIceGatheringComplete(pc);

      const finalDesc = pc.localDescription;
      if (!finalDesc?.sdp) {
        throw new Error('Gagal menghasilkan SDP Offer lokal.');
      }
      const code = encodePairingPacket(finalDesc);
      const candidates = extractHostCandidates(finalDesc.sdp);
      setLocalCandidates(candidates);
      setManualPairing({
        isBusy: false,
        localOfferCode: code,
        localAnswerCode: '',
        hostCandidates: candidates,
        error: null,
        statusNote:
          candidates.length > 0
            ? `Offer siap (${candidates.length} kandidat LAN lokal). Scan QR ini dari tablet CABIN FDC.`
            : 'Offer siap. Pastikan kedua tablet terhubung di Wi-Fi AP lokal yang sama.',
      });
      return code;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat kode Offer.';
      setManualPairing((prev) => ({
        ...prev,
        isBusy: false,
        error: msg,
        statusNote: null,
      }));
      return null;
    }
  }, [createPeerConnection]);

  const acceptManualOfferAndCreateAnswer = useCallback(
    async (offerCode: string): Promise<string | null> => {
      isManualModeRef.current = true;
      setSignalingMode('manual-qr');
      setLinkStatus('manual-pairing');
      setLocalCandidates([]);
      setManualPairing({
        isBusy: true,
        localOfferCode: '',
        localAnswerCode: '',
        hostCandidates: [],
        error: null,
        statusNote: 'Memvalidasi Offer dan menyiapkan Answer LAN...',
      });

      try {
        const packet = decodePairingPacket(offerCode);
        if (packet.type !== 'offer') {
          throw new Error('Kode ini adalah Answer (VC421:A:). Masukkan kode Offer (VC421:O:) dari COMMAND POST.');
        }

        const pc = createPeerConnection(false);
        await pc.setRemoteDescription(new RTCSessionDescription(packet));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await waitForIceGatheringComplete(pc);

        const finalDesc = pc.localDescription;
        if (!finalDesc?.sdp) {
          throw new Error('Gagal menghasilkan SDP Answer lokal.');
        }

        const code = encodePairingPacket(finalDesc);
        const candidates = extractHostCandidates(finalDesc.sdp);
        setLocalCandidates(candidates);
        setManualPairing({
          isBusy: false,
          localOfferCode: '',
          localAnswerCode: code,
          hostCandidates: candidates,
          error: null,
          statusNote: 'Answer siap. Scan QR ini kembali di tablet COMMAND POST untuk membuka video.',
        });
        return code;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memproses kode Offer.';
        setManualPairing((prev) => ({
          ...prev,
          isBusy: false,
          error: msg,
          statusNote: null,
        }));
        return null;
      }
    },
    [createPeerConnection]
  );

  const applyManualAnswer = useCallback(async (answerCode: string): Promise<boolean> => {
    const pc = pcRef.current;
    if (!pc || pc.signalingState !== 'have-local-offer') {
      setManualPairing((prev) => ({
        ...prev,
        error: 'Belum ada Offer aktif. Buat Offer terlebih dahulu pada Langkah 1.',
      }));
      return false;
    }

    try {
      setManualPairing((prev) => ({
        ...prev,
        isBusy: true,
        error: null,
        statusNote: 'Menghubungkan jalur LAN P2P...',
      }));
      const packet = decodePairingPacket(answerCode);
      if (packet.type !== 'answer') {
        throw new Error('Kode ini bukan Answer. Masukkan kode Answer (VC421:A:) dari CABIN FDC.');
      }
      await pc.setRemoteDescription(new RTCSessionDescription(packet));
      setLinkStatus('negotiating');
      setManualPairing((prev) => ({
        ...prev,
        isBusy: false,
        error: null,
        statusNote: 'Answer diterapkan. Negosiasi video P2P LAN sedang berjalan...',
      }));
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menerapkan kode Answer.';
      setManualPairing((prev) => ({
        ...prev,
        isBusy: false,
        error: msg,
      }));
      return false;
    }
  }, []);

  const resetManualPairing = useCallback(() => {
    isManualModeRef.current = false;
    setManualPairing({
      isBusy: false,
      localOfferCode: '',
      localAnswerCode: '',
      hostCandidates: [],
      error: null,
      statusNote: null,
    });
    if (linkStatus !== 'active') {
      closePeerConnection(true);
      setLinkStatus('scanning');
      setReconnectNonce((n) => n + 1);
    }
  }, [closePeerConnection, linkStatus]);

  return {
    role,
    setRole,
    hostAddress,
    setHostAddress,
    wsUrl: buildWebSocketUrl(hostAddress),
    hostDisplay: formatHostDisplay(hostAddress),
    layoutMode,
    setLayoutMode,
    linkStatus,
    linkStats,
    signalingMode,
    wsConnected,
    reconnectAttempts,
    mixedContentBlocked,
    connectedSince,
    localStream,
    remoteStream,
    mediaError,
    isMicMuted,
    isCamOff,
    facingMode,
    isSwapped,
    setIsSwapped,
    toggleSwap,
    toggleMic,
    toggleCam,
    flipCamera,
    retryLocalMedia,
    forceReconnect,
    disconnectCall,
    wakeLockActive,
    wakeLockSupported,
    manualPairing,
    createManualOffer,
    acceptManualOfferAndCreateAnswer,
    applyManualAnswer,
    resetManualPairing,
    localCandidates,
    iceState,
  };
}
