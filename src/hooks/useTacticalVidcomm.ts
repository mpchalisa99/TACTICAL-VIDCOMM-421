import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SIGNALING_PORT,
  detectLocalIP,
  isMixedContentBlockedWs,
  isPrivateLanIpv4,
  normalizeHostPort,
  probeBatchForFirstOpen,
  scanForLanHost,
  type ScanProgress,
} from '../utils/lanDiscovery';

export type { ScanProgress };

export type CabinRole = 'host' | 'client';
export type FacingMode = 'user' | 'environment';
export type VideoLayoutMode = 'pip' | 'split';

export type LinkStatus =
  | 'scanning'
  | 'signaling-connected'
  | 'negotiating'
  | 'active';

export interface SignalingMessage {
  type:
    | 'register'
    | 'peer-ready'
    | 'offer'
    | 'answer'
    | 'ice-candidate'
    | 'peer-left'
    | 'ping'
    | 'pong';
  role?: CabinRole;
  peerId?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  ts?: number;
}

/**
 * Optional native bridge contract for Android Capacitor APK builds.
 * Expose `window.__CAPACITOR_VIDCOMM_BRIDGE__` in Android WebView if routing
 * signaling through a native Kotlin/Java plugin instead of `ws://127.0.0.1:8080`.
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

/** Local embedded WebSocket server inside the Command Post (HOST) Android APK */
export const HOST_LOCAL_ADDRESS = '127.0.0.1:8080';
/** Fallback default display address before a LAN Host is discovered */
export const DEFAULT_HOST_ADDRESS = '192.168.1.10:8080';

const STORAGE_ROLE_KEY = 'vidcomm421.role';
const STORAGE_HOST_KEY = 'vidcomm421.hostAddress';
const STORAGE_LAYOUT_KEY = 'vidcomm421.layout';

const RECONNECT_INTERVAL_MS = 2000;
const PRESENCE_INTERVAL_MS = 4000;
/** Mandatory 300ms delay after stopping tracks so Android Camera2 HAL releases hardware */
const CAMERA_RELEASE_DELAY_MS = 300;
const CAMERA_RETRY_DELAY_MS = 400;
const CAMERA_ACQUIRE_TIMEOUT_MS = 8500;

/** Cap outgoing LAN video stream at 800 kbps to eliminate hotspot Wi-Fi jitter buildup */
const MAX_VIDEO_BITRATE_BPS = 800_000;

type LowLatencyAudioConstraints = MediaTrackConstraints & {
  latency?: number;
};

type ReceiverWithPlayoutHint = RTCRtpReceiver & {
  playoutDelayHint?: number;
  jitterBufferTarget?: number;
};

type EncodingWithNetworkPriority = RTCRtpEncodingParameters & {
  networkPriority?: RTCPriorityType;
};

async function applyLowLatencyVideoSenderParams(
  sender: RTCRtpSender | null | undefined
): Promise<void> {
  if (!sender) return;
  try {
    if (sender.track && sender.track.kind === 'video' && 'contentHint' in sender.track) {
      sender.track.contentHint = 'motion';
    }
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    for (const rawEnc of params.encodings) {
      const enc = rawEnc as EncodingWithNetworkPriority;
      enc.maxBitrate = MAX_VIDEO_BITRATE_BPS;
      enc.maxFramerate = 30;
      enc.priority = 'high';
      enc.networkPriority = 'high';
    }
    params.degradationPreference = 'maintain-framerate';
    await sender.setParameters(params);
  } catch {
    // Fallback for WebViews that only support maxBitrate inside RTCRtpEncodingParameters
    try {
      const fallback = sender.getParameters();
      if (!fallback.encodings || fallback.encodings.length === 0) {
        fallback.encodings = [{}];
      }
      fallback.encodings[0].maxBitrate = MAX_VIDEO_BITRATE_BPS;
      await sender.setParameters(fallback);
    } catch {
      // ignore if sender parameters are not yet mutable
    }
  }
}

async function applyBitrateCapToAllVideoSenders(pc: RTCPeerConnection | null): Promise<void> {
  if (!pc || pc.signalingState === 'closed') return;
  const videoSenders = pc.getSenders().filter((s) => s.track?.kind === 'video');
  await Promise.all(videoSenders.map((s) => applyLowLatencyVideoSenderParams(s)));
}

/**
 * Pure offline LAN P2P RTCPeerConnection configuration:
 * zero STUN / TURN internet servers — strictly local Host ICE candidates,
 * single bundled RTP/RTCP transport for minimal handshake & frame latency.
 */
const OFFLINE_RTC_CONFIG: RTCConfiguration = {
  iceServers: [],
  iceCandidatePoolSize: 2,
  bundlePolicy: 'max-bundle',
  rtcpMuxPolicy: 'require',
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new DOMException(`${label} timed out`, 'AbortError'));
    }, ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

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
  return '';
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

export function formatAddressDisplay(rawAddress: string): string {
  const cleaned = rawAddress.trim().replace(/^wss?:\/\//i, '').replace(/\/+$/, '');
  return cleaned || DEFAULT_HOST_ADDRESS;
}

export function resolveActiveWsUrl(role: CabinRole, clientHostAddress: string): string {
  if (role === 'host') {
    return `ws://${HOST_LOCAL_ADDRESS}`;
  }
  const norm = normalizeHostPort(clientHostAddress, DEFAULT_SIGNALING_PORT);
  return norm ? `ws://${norm.address}` : `ws://${DEFAULT_HOST_ADDRESS}`;
}

function createPeerId(): string {
  return `vc421-${Math.random().toString(36).slice(2, 8)}`;
}

export interface LinkStats {
  fps: number | null;
  latencyMs: number | null;
}

export interface RefreshConnectionOptions {
  /** Clear cached Host IP from localStorage so scanner discovers fresh Host on current Wi-Fi */
  clearSavedIp?: boolean;
  /** Optional explicit IP[:port] typed by operator — saved and tried immediately */
  manualHost?: string;
}

export interface UseTacticalVidcommResult {
  role: CabinRole;
  setRole: (role: CabinRole) => void;
  /** Stored/discovered Host LAN IP:port (empty string if cache cleared awaiting scan) */
  hostAddress: string;
  setHostAddress: (address: string) => void;
  /** Clean host IP:port display string for client target */
  hostDisplay: string;
  /** Active WebSocket URL (`ws://127.0.0.1:8080` for host, `ws://<host>` for client) */
  activeWsUrl: string;
  /** Detected private IPv4 address of THIS device (e.g. `10.212.172.183` / `192.168.43.105`) */
  localIp: string | null;
  /** True while `detectLocalIP()` is running */
  isDetectingIp: boolean;
  /** True while client auto-scanner or manual refresh is sweeping the LAN */
  isScanningSubnet: boolean;
  /** Current subnet scan progress (`priority` or `subnet` batch count out of 254) */
  scanProgress: ScanProgress | null;
  /** True when user clicked REFRESH KONEKSI and full reset/redetect is running */
  isRefreshing: boolean;
  /** Most recently connected LAN Host IP:port */
  discoveredHost: string | null;
  layoutMode: VideoLayoutMode;
  setLayoutMode: (mode: VideoLayoutMode) => void;
  linkStatus: LinkStatus;
  linkStats: LinkStats;
  wsConnected: boolean;
  connectedSince: number | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  remoteAudioBlocked: boolean;
  unlockRemoteAudio: () => void;
  registerRemoteVideoElement: (el: HTMLVideoElement | null) => void;
  markLocalVideoReady: () => void;
  mediaError: string | null;
  isCameraSwitching: boolean;
  isMicMuted: boolean;
  isCamOff: boolean;
  facingMode: FacingMode;
  isSwapped: boolean;
  toggleSwap: () => void;
  toggleMic: () => void;
  toggleCam: () => void;
  flipCamera: () => Promise<void>;
  retryLocalMedia: () => Promise<void>;
  /** Full reset: closes PC & WS, optionally clears cached IP, re-detects Wi-Fi IP, and re-scans LAN */
  refreshConnection: (options?: RefreshConnectionOptions) => Promise<void>;
  disconnectCall: () => void;
  wakeLockActive: boolean;
  wakeLockSupported: boolean;
  localCandidates: string[];
  iceState: RTCIceConnectionState;
}

export function useTacticalVidcomm(): UseTacticalVidcommResult {
  const [role, setRoleState] = useState<CabinRole>(readStoredRole);
  const [hostAddress, setHostAddressState] = useState<string>(readStoredHostAddress);
  const [layoutMode, setLayoutModeState] = useState<VideoLayoutMode>(readStoredLayout);

  const [localIp, setLocalIp] = useState<string | null>(null);
  const [isDetectingIp, setIsDetectingIp] = useState<boolean>(true);
  const [isScanningSubnet, setIsScanningSubnet] = useState<boolean>(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [discoveredHost, setDiscoveredHost] = useState<string | null>(null);

  const [linkStatus, setLinkStatus] = useState<LinkStatus>('scanning');
  const [wsConnected, setWsConnected] = useState(false);
  const [connectedSince, setConnectedSince] = useState<number | null>(null);
  const [iceState, setIceState] = useState<RTCIceConnectionState>('new');
  const [localCandidates, setLocalCandidates] = useState<string[]>([]);
  const [linkStats, setLinkStats] = useState<LinkStats>({ fps: null, latencyMs: null });

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [remoteAudioBlocked, setRemoteAudioBlocked] = useState<boolean>(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isCameraSwitching, setIsCameraSwitching] = useState(false);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isCamOff, setIsCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState<FacingMode>('user');
  const [isSwapped, setIsSwapped] = useState(false);

  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [wakeLockSupported] = useState(
    () => typeof navigator !== 'undefined' && 'wakeLock' in navigator
  );

  const peerIdRef = useRef<string>(createPeerId());
  const roleRef = useRef<CabinRole>(role);
  const hostAddressRef = useRef<string>(hostAddress);
  const localIpRef = useRef<string | null>(null);
  const priorityManualHostRef = useRef<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteVideoElRef = useRef<HTMLVideoElement | null>(null);
  const audioUnlockedByUserRef = useRef<boolean>(false);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const presenceTimerRef = useRef<number | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const linkStatusRef = useRef<LinkStatus>(linkStatus);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const isMicMutedRef = useRef<boolean>(false);
  const isCamOffRef = useRef<boolean>(false);
  const facingModeRef = useRef<FacingMode>('user');
  const cameraLockRef = useRef<Promise<MediaStream | null>>(Promise.resolve(null));
  const offeringRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const [reconnectNonce, setReconnectNonce] = useState(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  useEffect(() => {
    hostAddressRef.current = hostAddress;
  }, [hostAddress]);

  useEffect(() => {
    localIpRef.current = localIp;
  }, [localIp]);

  useEffect(() => {
    linkStatusRef.current = linkStatus;
  }, [linkStatus]);

  const persistHostAddress = useCallback((nextAddress: string) => {
    const trimmed = nextAddress.trim();
    const norm = trimmed ? normalizeHostPort(trimmed, DEFAULT_SIGNALING_PORT) : null;
    const finalValue = norm ? norm.address : '';
    setHostAddressState(finalValue);
    hostAddressRef.current = finalValue;
    try {
      if (finalValue) {
        localStorage.setItem(STORAGE_HOST_KEY, finalValue);
      } else {
        localStorage.removeItem(STORAGE_HOST_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const setHostAddress = useCallback((nextAddress: string) => {
    const trimmed = nextAddress.trim();
    setHostAddressState(trimmed);
    hostAddressRef.current = trimmed;
    try {
      if (trimmed) {
        localStorage.setItem(STORAGE_HOST_KEY, trimmed);
      } else {
        localStorage.removeItem(STORAGE_HOST_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const runLocalIpDetection = useCallback(async (): Promise<string | null> => {
    if (mountedRef.current) setIsDetectingIp(true);
    const detected = await detectLocalIP(2000);
    if (mountedRef.current) {
      if (detected) {
        setLocalIp(detected);
        localIpRef.current = detected;
      }
      setIsDetectingIp(false);
    }
    return detected;
  }, []);

  // Detect local Wi-Fi / Hotspot IP on mount and whenever network returns online
  useEffect(() => {
    void runLocalIpDetection();
    const handleOnline = () => {
      void runLocalIpDetection();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [runLocalIpDetection]);

  // Re-run IP detection once camera/mic permission is granted (unmasks mDNS `.local` on Android Chrome)
  useEffect(() => {
    if (localStream && localStream.getTracks().length > 0 && !localIpRef.current) {
      void runLocalIpDetection();
    }
  }, [localStream, runLocalIpDetection]);

  const forcePlayRemoteVideo = useCallback(
    (el: HTMLVideoElement | null, stream: MediaStream | null) => {
      if (!el || !stream) return;

      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }

      el.autoplay = true;
      el.playsInline = true;
      el.muted = false;
      el.volume = 1;

      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (mountedRef.current) {
              setRemoteAudioBlocked(false);
            }
          })
          .catch(() => {
            // Autoplay with audio was blocked: mute & play immediately so video appears right away
            el.muted = true;
            if (mountedRef.current) {
              setRemoteAudioBlocked(!audioUnlockedByUserRef.current);
            }
            el.play().catch(() => {});
          });
      }
    },
    []
  );

  const registerRemoteVideoElement = useCallback(
    (el: HTMLVideoElement | null) => {
      remoteVideoElRef.current = el;
      if (el && remoteStreamRef.current && remoteStreamRef.current.getTracks().length > 0) {
        forcePlayRemoteVideo(el, remoteStreamRef.current);
      }
    },
    [forcePlayRemoteVideo]
  );

  const unlockRemoteAudio = useCallback(() => {
    audioUnlockedByUserRef.current = true;
    setRemoteAudioBlocked(false);
    const el = remoteVideoElRef.current;
    if (!el) return;
    el.muted = false;
    el.volume = 1;
    if (el.paused) {
      el.play().catch(() => {
        el.muted = true;
        audioUnlockedByUserRef.current = false;
        if (mountedRef.current) {
          setRemoteAudioBlocked(true);
        }
        el.play().catch(() => {});
      });
    }
  }, []);

  const markLocalVideoReady = useCallback(() => {
    if (mountedRef.current) {
      setIsCameraSwitching(false);
    }
  }, []);

  const syncTracksToPeerConnection = useCallback(
    async (stream: MediaStream | null, preferAddTrack = false) => {
      const pc = pcRef.current;
      if (!pc || pc.signalingState === 'closed' || !stream) return;

      const newVideo = stream.getVideoTracks()[0] ?? null;
      const newAudio = stream.getAudioTracks()[0] ?? null;

      const transceivers = pc.getTransceivers();
      const videoTransceiver = transceivers.find(
        (t) => t.sender.track?.kind === 'video' || t.receiver.track?.kind === 'video'
      );
      const audioTransceiver = transceivers.find(
        (t) => t.sender.track?.kind === 'audio' || t.receiver.track?.kind === 'audio'
      );

      if (newAudio) {
        if (audioTransceiver && audioTransceiver.sender.track) {
          if (audioTransceiver.direction === 'recvonly') {
            audioTransceiver.direction = 'sendrecv';
          }
          await audioTransceiver.sender.replaceTrack(newAudio).catch(() => {});
          audioTransceiver.sender.setStreams?.(stream);
        } else if (preferAddTrack || !audioTransceiver) {
          // Unified Plan: pc.addTrack binds to existing recvonly transceiver & populates a=msid for event.streams[0]
          pc.addTrack(newAudio, stream);
        } else {
          if (audioTransceiver.direction === 'recvonly') {
            audioTransceiver.direction = 'sendrecv';
          }
          await audioTransceiver.sender.replaceTrack(newAudio).catch(() => {});
          audioTransceiver.sender.setStreams?.(stream);
        }
      }

      if (newVideo) {
        if ('contentHint' in newVideo) {
          newVideo.contentHint = 'motion';
        }
        let activeVideoSender: RTCRtpSender | null = null;
        if (videoTransceiver && videoTransceiver.sender.track) {
          if (videoTransceiver.direction === 'recvonly') {
            videoTransceiver.direction = 'sendrecv';
          }
          await videoTransceiver.sender.replaceTrack(newVideo).catch(() => {});
          videoTransceiver.sender.setStreams?.(stream);
          activeVideoSender = videoTransceiver.sender;
        } else if (preferAddTrack || !videoTransceiver) {
          activeVideoSender = pc.addTrack(newVideo, stream);
        } else {
          if (videoTransceiver.direction === 'recvonly') {
            videoTransceiver.direction = 'sendrecv';
          }
          await videoTransceiver.sender.replaceTrack(newVideo).catch(() => {});
          videoTransceiver.sender.setStreams?.(stream);
          activeVideoSender = videoTransceiver.sender;
        }
        await applyLowLatencyVideoSenderParams(activeVideoSender);
      }
    },
    []
  );

  const closeActiveWebSocket = useCallback(() => {
    if (scanAbortRef.current) {
      scanAbortRef.current.abort();
      scanAbortRef.current = null;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (presenceTimerRef.current !== null) {
      window.clearInterval(presenceTimerRef.current);
      presenceTimerRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.onopen = null;
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.onmessage = null;
        wsRef.current.close();
      } catch {
        // ignore close errors
      }
      wsRef.current = null;
    }
    setWsConnected(false);
    setIsScanningSubnet(false);
    setScanProgress(null);
  }, []);

  const closePeerConnection = useCallback((resetRemote = true) => {
    pendingIceRef.current = [];
    offeringRef.current = false;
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
      if (remoteVideoElRef.current) {
        remoteVideoElRef.current.srcObject = null;
      }
      setRemoteStream(null);
      setRemoteAudioBlocked(false);
      setIsSwapped(false);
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
        // ignore native bridge error
      }
      return;
    }

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }, []);

  const setRole = useCallback(
    (nextRole: CabinRole) => {
      if (nextRole === roleRef.current) return;
      sendSignal({ type: 'peer-left' });
      closePeerConnection(true);
      closeActiveWebSocket();
      setDiscoveredHost(null);
      setRoleState(nextRole);
      roleRef.current = nextRole;
      setLinkStatus('scanning');
      try {
        localStorage.setItem(STORAGE_ROLE_KEY, nextRole);
      } catch {
        // ignore storage errors
      }
    },
    [closeActiveWebSocket, closePeerConnection, sendSignal]
  );

  const setLayoutMode = useCallback((nextLayout: VideoLayoutMode) => {
    setLayoutModeState(nextLayout);
    try {
      localStorage.setItem(STORAGE_LAYOUT_KEY, nextLayout);
    } catch {
      // ignore storage errors
    }
  }, []);

  const attachLocalTracksToPeer = useCallback((pc: RTCPeerConnection) => {
    const stream = localStreamRef.current;
    const audioTrack = stream?.getAudioTracks()[0] ?? null;
    const videoTrack = stream?.getVideoTracks()[0] ?? null;

    if (audioTrack && stream) {
      pc.addTrack(audioTrack, stream);
    } else {
      pc.addTransceiver('audio', { direction: 'sendrecv' });
    }

    if (videoTrack && stream) {
      if ('contentHint' in videoTrack) {
        videoTrack.contentHint = 'motion';
      }
      const videoSender = pc.addTrack(videoTrack, stream);
      void applyLowLatencyVideoSenderParams(videoSender);
    } else {
      pc.addTransceiver('video', { direction: 'sendrecv' });
    }
  }, []);

  const createPeerConnection = useCallback(
    (attachInitialTransceivers: boolean): RTCPeerConnection => {
      closePeerConnection(true);

      const pc = new RTCPeerConnection(OFFLINE_RTC_CONFIG);
      pcRef.current = pc;

      const incoming = new MediaStream();
      remoteStreamRef.current = incoming;

      if (attachInitialTransceivers) {
        attachLocalTracksToPeer(pc);
      }

      pc.ontrack = (event) => {
        // Force receiver playout buffer to 0s for immediate ultra-low latency LAN frame rendering
        const rx = event.receiver as ReceiverWithPlayoutHint | undefined;
        if (rx && 'playoutDelayHint' in rx) {
          try {
            rx.playoutDelayHint = 0;
          } catch {
            // ignore unsupported hint
          }
        }
        if (rx && 'jitterBufferTarget' in rx) {
          try {
            rx.jitterBufferTarget = 0;
          } catch {
            // ignore unsupported target
          }
        }

        const eventStream = event.streams && event.streams[0] ? event.streams[0] : null;
        if (eventStream) {
          eventStream.getTracks().forEach((track) => {
            if (!incoming.getTracks().some((t) => t.id === track.id)) {
              incoming.addTrack(track);
            }
          });
        }
        if (event.track && !incoming.getTracks().some((t) => t.id === event.track.id)) {
          incoming.addTrack(event.track);
        }

        // Prefer event.streams[0] directly when it contains all received tracks; else merged MediaStream
        const activeStream =
          eventStream &&
          incoming.getTracks().every((t) => eventStream.getTracks().some((et) => et.id === t.id))
            ? eventStream
            : new MediaStream(incoming.getTracks());

        remoteStreamRef.current = activeStream;
        setRemoteStream(activeStream);

        // Explicitly bind srcObject & trigger play() immediately (with muted autoplay fallback)
        forcePlayRemoteVideo(remoteVideoElRef.current, activeStream);

        if (event.track) {
          event.track.onunmute = () => {
            const currentStream = remoteStreamRef.current ?? activeStream;
            forcePlayRemoteVideo(remoteVideoElRef.current, currentStream);
          };
        }
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const cand = event.candidate.candidate || '';
        if (cand.includes(' typ host')) {
          const parts = cand.split(' ');
          if (parts.length >= 6) {
            const addr = parts[4];
            const port = parts[5];
            if (isPrivateLanIpv4(addr)) {
              // Also passively update localIp if discovered during WebRTC ICE gathering
              if (!localIpRef.current) {
                localIpRef.current = addr;
                setLocalIp(addr);
                setIsDetectingIp(false);
              }
              const entry = `${addr}:${port}`;
              setLocalCandidates((prev) => (prev.includes(entry) ? prev : [...prev, entry]));
            }
          }
          sendSignal({
            type: 'ice-candidate',
            candidate: event.candidate.toJSON(),
          });
        }
      };

      const syncConnectionState = () => {
        const iState = pc.iceConnectionState;
        const cState = pc.connectionState;
        setIceState(iState);

        if (iState === 'connected' || iState === 'completed' || cState === 'connected') {
          offeringRef.current = false;
          setLinkStatus('active');
          setConnectedSince((prev) => prev ?? Date.now());
          void applyBitrateCapToAllVideoSenders(pc);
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
            offeringRef.current = false;
            remoteStreamRef.current = null;
            setRemoteStream(null);
            setConnectedSince(null);
            setIsSwapped(false);
            const wsOpen =
              wsRef.current?.readyState === WebSocket.OPEN ||
              Boolean(window.__CAPACITOR_VIDCOMM_BRIDGE__);
            setLinkStatus(wsOpen ? 'signaling-connected' : 'scanning');
          }
        }
      };

      pc.oniceconnectionstatechange = syncConnectionState;
      pc.onconnectionstatechange = syncConnectionState;

      return pc;
    },
    [attachLocalTracksToPeer, closePeerConnection, forcePlayRemoteVideo, sendSignal]
  );

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const queue = pendingIceRef.current;
    pendingIceRef.current = [];
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale candidate
      }
    }
  }, []);

  const initiateAutoOffer = useCallback(async () => {
    if (offeringRef.current) return;
    if (
      pcRef.current &&
      (pcRef.current.connectionState === 'connected' ||
        pcRef.current.iceConnectionState === 'connected')
    ) {
      return;
    }

    offeringRef.current = true;
    try {
      setLinkStatus('negotiating');
      setLocalCandidates([]);
      // Wait briefly if initial local camera acquisition is finishing so addTrack() runs before createOffer()
      if (!localStreamRef.current) {
        await Promise.race([cameraLockRef.current.catch(() => null), sleep(1200)]);
      }
      const pc = createPeerConnection(true);
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await pc.setLocalDescription(offer);
      await applyBitrateCapToAllVideoSenders(pc);
      sendSignal({ type: 'offer', sdp: pc.localDescription ?? offer });
    } catch {
      offeringRef.current = false;
      setLinkStatus(
        wsRef.current?.readyState === WebSocket.OPEN ? 'signaling-connected' : 'scanning'
      );
    }
  }, [createPeerConnection, sendSignal]);

  const handleIncomingSignal = useCallback(
    async (raw: string) => {
      let msg: SignalingMessage;
      try {
        msg = JSON.parse(raw) as SignalingMessage;
      } catch {
        return;
      }

      if (msg.peerId && msg.peerId === peerIdRef.current) return;

      if (msg.type === 'ping') {
        sendSignal({ type: 'pong' });
        return;
      }

      if (msg.type === 'peer-left') {
        closePeerConnection(true);
        setLinkStatus(
          wsRef.current?.readyState === WebSocket.OPEN ? 'signaling-connected' : 'scanning'
        );
        return;
      }

      const alreadyLive =
        linkStatusRef.current === 'active' &&
        (pcRef.current?.connectionState === 'connected' ||
          pcRef.current?.iceConnectionState === 'connected');

      if (msg.type === 'register' || msg.type === 'peer-ready') {
        if (alreadyLive) return;
        if (roleRef.current === 'host' && msg.role !== 'host') {
          const state = pcRef.current?.signalingState;
          if (!state || state === 'closed' || state === 'stable') {
            await initiateAutoOffer();
          }
        } else if (roleRef.current === 'client' && msg.role === 'host') {
          sendSignal({ type: 'peer-ready' });
        }
        return;
      }

      if (msg.type === 'offer' && msg.sdp) {
        try {
          setLinkStatus('negotiating');
          setLocalCandidates([]);
          // Wait briefly if initial local camera acquisition is finishing so addTrack() runs before createAnswer()
          if (!localStreamRef.current) {
            await Promise.race([cameraLockRef.current.catch(() => null), sleep(1200)]);
          }
          const pc = createPeerConnection(false);
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          // Attach local audio & video tracks via pc.addTrack BEFORE createAnswer()
          await syncTracksToPeerConnection(localStreamRef.current, true);
          for (const tr of pc.getTransceivers()) {
            if (tr.direction === 'recvonly') tr.direction = 'sendrecv';
          }
          await flushPendingIce(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await applyBitrateCapToAllVideoSenders(pc);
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
          // ignore stale/duplicate answer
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
            // ignore transient candidate error
          }
        } else {
          pendingIceRef.current.push(msg.candidate);
        }
      }
    },
    [
      closePeerConnection,
      createPeerConnection,
      flushPendingIce,
      initiateAutoOffer,
      sendSignal,
      syncTracksToPeerConnection,
    ]
  );

  /**
   * Serialized Single-Owner Local Camera Starter (`startLocalCamera`).
   * Stops ALL previous tracks and waits 300ms before calling `getUserMedia`
   * so Android Camera2 HAL never stays locked or stuck on "GANTI LENSA...".
   */
  const startLocalCamera = useCallback(
    async (
      requestedFacing: FacingMode,
      options?: { forceReopen?: boolean }
    ): Promise<MediaStream | null> => {
      const task = async (): Promise<MediaStream | null> => {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          if (mountedRef.current) {
            setIsCameraSwitching(false);
            setMediaError('Akses kamera & mikrofon belum tersedia pada WebView ini.');
          }
          return null;
        }

        const existing = localStreamRef.current;
        const existingVideo =
          existing?.getVideoTracks().find((t) => t.readyState === 'live') ?? null;
        const existingAudio =
          existing?.getAudioTracks().find((t) => t.readyState === 'live') ?? null;

        if (
          !options?.forceReopen &&
          existing &&
          existingVideo &&
          existingAudio &&
          facingModeRef.current === requestedFacing
        ) {
          if (mountedRef.current) {
            setIsCameraSwitching(false);
          }
          return existing;
        }

        if (mountedRef.current) {
          setIsCameraSwitching(Boolean(existing || options?.forceReopen));
          setMediaError(null);
        }

        // Stop ALL tracks of previous stream & pause 300ms so Android releases camera hardware
        if (existing) {
          existing.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {
              // ignore stop error
            }
          });
          localStreamRef.current = null;
          await sleep(CAMERA_RELEASE_DELAY_MS);
        }

        const lowLatencyAudio: LowLatencyAudioConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          latency: 0,
        };

        const openOnce = async (
          mode: 'low-latency' | 'facing' | 'any' | 'video-only'
        ): Promise<MediaStream> => {
          if (mode === 'low-latency') {
            return await withTimeout(
              navigator.mediaDevices.getUserMedia({
                video: {
                  facingMode: { ideal: requestedFacing },
                  width: { ideal: 640, max: 854 },
                  height: { ideal: 480, max: 480 },
                  frameRate: { ideal: 30, max: 30 },
                },
                audio: lowLatencyAudio,
              }),
              CAMERA_ACQUIRE_TIMEOUT_MS,
              'getUserMedia(low-latency)'
            );
          }
          if (mode === 'facing') {
            return await withTimeout(
              navigator.mediaDevices.getUserMedia({
                video: {
                  facingMode: requestedFacing,
                  width: { ideal: 640, max: 854 },
                  height: { ideal: 480, max: 480 },
                  frameRate: { ideal: 30, max: 30 },
                },
                audio: true,
              }),
              CAMERA_ACQUIRE_TIMEOUT_MS,
              'getUserMedia(facing)'
            );
          }
          if (mode === 'any') {
            return await withTimeout(
              navigator.mediaDevices.getUserMedia({
                video: true,
                audio: true,
              }),
              CAMERA_ACQUIRE_TIMEOUT_MS,
              'getUserMedia(any)'
            );
          }
          return await withTimeout(
            navigator.mediaDevices.getUserMedia({
              video: { facingMode: requestedFacing },
              audio: false,
            }),
            CAMERA_ACQUIRE_TIMEOUT_MS,
            'getUserMedia(video-only)'
          );
        };

        try {
          let fresh: MediaStream;
          try {
            fresh = await openOnce('low-latency');
          } catch (firstErr) {
            const firstDom = firstErr as DOMException | undefined;
            if (firstDom?.name === 'NotReadableError' || firstDom?.name === 'AbortError') {
              await sleep(CAMERA_RETRY_DELAY_MS);
            }
            try {
              fresh = await openOnce('facing');
            } catch {
              try {
                fresh = await openOnce('any');
              } catch {
                fresh = await openOnce('video-only');
              }
            }
          }

          if (!mountedRef.current) {
            fresh.getTracks().forEach((t) => t.stop());
            return null;
          }

          fresh.getVideoTracks().forEach((t) => {
            t.enabled = !isCamOffRef.current;
            if ('contentHint' in t) {
              t.contentHint = 'motion';
            }
          });
          fresh.getAudioTracks().forEach((t) => {
            t.enabled = !isMicMutedRef.current;
          });

          facingModeRef.current = requestedFacing;
          setFacingMode(requestedFacing);
          localStreamRef.current = fresh;
          setLocalStream(fresh);

          // Seamlessly update active RTCPeerConnection via sender.replaceTrack()
          await syncTracksToPeerConnection(fresh, false);

          return fresh;
        } catch (err) {
          if (!mountedRef.current) return null;
          const domErr = err as DOMException | undefined;
          if (domErr?.name === 'NotAllowedError') {
            setMediaError('Izin kamera/mikrofon ditolak. Ketuk Aktifkan.');
          } else if (domErr?.name === 'NotFoundError') {
            setMediaError('Kamera tidak terdeteksi.');
          } else {
            setMediaError('Kamera belum aktif. Ketuk Aktifkan.');
          }
          setLocalStream(null);
          return null;
        } finally {
          if (mountedRef.current) {
            setIsCameraSwitching(false);
          }
        }
      };

      const chained = cameraLockRef.current.then(task, task);
      cameraLockRef.current = chained;
      return chained;
    },
    [syncTracksToPeerConnection]
  );

  useEffect(() => {
    void startLocalCamera(facingModeRef.current);
    return () => {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    };
  }, [startLocalCamera]);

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

  /**
   * Zero-Touch Auto-Discovery & Auto-Reconnect Engine:
   * - COMMAND POST (HOST): Connects straight to `ws://127.0.0.1:8080` (embedded APK server)
   *   with silent 2-second auto-reconnect.
   * - CABIN FDC (CLIENT):
   *   1) Optional explicit manual IP (if operator just submitted via OK / REFRESH KONEKSI).
   *   2) Priority Quick Connect (≤ 2s): saved IP from `localStorage` + gateways (`.1`, `.98`, `.100`, `.10`, `192.168.43.1`, `192.168.137.1`).
   *   3) Fast Parallel Subnet Scanner: scans all 254 IPs of current `/24` subnet in batches of 30 (600ms timeout) on `:8080`.
   *   4) On first `ws.onopen`, stops scan, saves Host IP to `localStorage`, and initiates WebRTC SDP Offer/Answer automatically!
   */
  useEffect(() => {
    let disposed = false;

    const clearLoopTimers = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (presenceTimerRef.current !== null) {
        window.clearInterval(presenceTimerRef.current);
        presenceTimerRef.current = null;
      }
    };

    const startPresenceHeartbeat = () => {
      if (presenceTimerRef.current !== null) {
        window.clearInterval(presenceTimerRef.current);
      }
      presenceTimerRef.current = window.setInterval(() => {
        if (disposed) return;
        if (linkStatusRef.current === 'signaling-connected') {
          sendSignal({ type: roleRef.current === 'client' ? 'peer-ready' : 'register' });
        }
      }, PRESENCE_INTERVAL_MS);
    };

    const nativeBridge = window.__CAPACITOR_VIDCOMM_BRIDGE__;
    if (nativeBridge) {
      setWsConnected(true);
      setIsScanningSubnet(false);
      setScanProgress(null);
      setLinkStatus((prev) => (prev === 'active' ? 'active' : 'signaling-connected'));
      const unsubscribe = nativeBridge.subscribe((payload) => {
        void handleIncomingSignal(payload);
      });
      sendSignal({ type: 'register' });
      if (roleRef.current === 'client') {
        sendSignal({ type: 'peer-ready' });
      }
      startPresenceHeartbeat();
      return () => {
        disposed = true;
        clearLoopTimers();
        unsubscribe();
      };
    }

    const attachLiveSocket = (ws: WebSocket, connectedAddress: string, onDropped: () => void) => {
      if (disposed) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        return;
      }

      wsRef.current = ws;
      setWsConnected(true);
      setIsScanningSubnet(false);
      setScanProgress(null);
      setDiscoveredHost(connectedAddress);
      setLinkStatus((prev) => (prev === 'active' ? 'active' : 'signaling-connected'));

      ws.onmessage = (event) => {
        if (typeof event.data === 'string') {
          void handleIncomingSignal(event.data);
        }
      };

      ws.onerror = () => {
        // Silent; onclose handles clean auto-retry
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        setWsConnected(false);
        if (presenceTimerRef.current !== null) {
          window.clearInterval(presenceTimerRef.current);
          presenceTimerRef.current = null;
        }
        if (!disposed) {
          setLinkStatus((prev) => (prev === 'active' ? 'active' : 'scanning'));
          onDropped();
        }
      };

      sendSignal({ type: 'register' });
      if (roleRef.current === 'client') {
        sendSignal({ type: 'peer-ready' });
      }
      startPresenceHeartbeat();
    };

    // === MODE 1: COMMAND POST (HOST) -> ws://127.0.0.1:8080 ===
    if (role === 'host') {
      const scheduleHostRetry = () => {
        if (disposed) return;
        reconnectTimerRef.current = window.setTimeout(() => {
          if (!disposed) connectHostLocal();
        }, RECONNECT_INTERVAL_MS);
      };

      const connectHostLocal = () => {
        if (disposed) return;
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

        setIsScanningSubnet(false);
        setScanProgress(null);

        try {
          const ws = new WebSocket(`ws://${HOST_LOCAL_ADDRESS}`);
          wsRef.current = ws;

          ws.onopen = () => {
            attachLiveSocket(ws, HOST_LOCAL_ADDRESS, scheduleHostRetry);
          };
          ws.onerror = () => {
            // Silent; onclose schedules retry
          };
          ws.onclose = () => {
            if (wsRef.current === ws) wsRef.current = null;
            setWsConnected(false);
            if (!disposed) {
              setLinkStatus((prev) => (prev === 'active' ? 'active' : 'scanning'));
              scheduleHostRetry();
            }
          };
        } catch {
          setWsConnected(false);
          scheduleHostRetry();
        }
      };

      connectHostLocal();

      return () => {
        disposed = true;
        clearLoopTimers();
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
    }

    // === MODE 2: CABIN FDC (CLIENT) -> Auto Priority + Fast Parallel Subnet Scanner ===
    const scheduleClientCycle = () => {
      if (disposed) return;
      reconnectTimerRef.current = window.setTimeout(() => {
        if (!disposed) void runClientDiscovery();
      }, RECONNECT_INTERVAL_MS);
    };

    const runClientDiscovery = async () => {
      if (disposed) return;

      // Guard HTTPS preview frames where browser blocks cleartext ws:// to non-loopback LAN IPs
      // (Inside Capacitor Android APK `androidScheme: 'http', cleartext: true`, this is false.)
      if (isMixedContentBlockedWs('192.168.1.10:8080')) {
        setWsConnected(false);
        setIsScanningSubnet(false);
        setScanProgress(null);
        return;
      }

      if (scanAbortRef.current) {
        scanAbortRef.current.abort();
      }
      const controller = new AbortController();
      scanAbortRef.current = controller;

      setIsScanningSubnet(true);
      setLinkStatus((prev) => (prev === 'active' ? 'active' : 'scanning'));

      // Determine active local IPv4 if not yet detected
      let currentLocalIp = localIpRef.current;
      if (!currentLocalIp) {
        currentLocalIp = await detectLocalIP(1400);
        if (disposed || controller.signal.aborted) return;
        if (currentLocalIp) {
          localIpRef.current = currentLocalIp;
          setLocalIp(currentLocalIp);
          setIsDetectingIp(false);
        }
      }

      // If operator explicitly entered a manual IP, try it IMMEDIATELY first!
      const explicitManual = priorityManualHostRef.current;
      priorityManualHostRef.current = null;
      if (explicitManual) {
        const normManual = normalizeHostPort(explicitManual, DEFAULT_SIGNALING_PORT);
        if (normManual) {
          setScanProgress({
            phase: 'priority',
            subnetPrefix: null,
            scanned: 0,
            total: 1,
          });
          const directHit = await probeBatchForFirstOpen(
            [normManual.address],
            1800,
            controller.signal
          );
          if (disposed || controller.signal.aborted) return;
          if (directHit) {
            persistHostAddress(directHit.address);
            attachLiveSocket(directHit.ws, directHit.address, scheduleClientCycle);
            return;
          }
        }
      }

      const savedNorm = normalizeHostPort(hostAddressRef.current, DEFAULT_SIGNALING_PORT);
      const targetPort = savedNorm?.port ?? DEFAULT_SIGNALING_PORT;

      const hit = await scanForLanHost({
        savedHostAddress: savedNorm?.address ?? null,
        localIp: currentLocalIp,
        port: targetPort,
        signal: controller.signal,
        onProgress: (progress) => {
          if (!disposed && !controller.signal.aborted) {
            setScanProgress(progress);
          }
        },
      });

      if (disposed || controller.signal.aborted) {
        if (hit) {
          try {
            hit.ws.close();
          } catch {
            // ignore
          }
        }
        return;
      }

      if (hit) {
        // Save discovered Host IP automatically to localStorage & start handshake!
        persistHostAddress(hit.address);
        attachLiveSocket(hit.ws, hit.address, scheduleClientCycle);
        return;
      }

      setIsScanningSubnet(false);
      scheduleClientCycle();
    };

    void runClientDiscovery();

    return () => {
      disposed = true;
      clearLoopTimers();
      if (scanAbortRef.current) {
        scanAbortRef.current.abort();
        scanAbortRef.current = null;
      }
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
  }, [role, reconnectNonce, handleIncomingSignal, persistHostAddress, sendSignal]);

  useEffect(() => {
    return () => {
      closePeerConnection(true);
      closeActiveWebSocket();
    };
  }, [closeActiveWebSocket, closePeerConnection]);

  // Sample real WebRTC inbound FPS and candidate-pair RTT latency while linked
  useEffect(() => {
    if (linkStatus !== 'active') {
      const localTrackFps = localStreamRef.current
        ?.getVideoTracks()[0]
        ?.getSettings?.().frameRate;
      setLinkStats({
        fps:
          typeof localTrackFps === 'number' && localTrackFps > 0
            ? Math.round(localTrackFps)
            : null,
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
    await startLocalCamera(nextFacing, { forceReopen: true });
  }, [startLocalCamera]);

  const retryLocalMedia = useCallback(async () => {
    await startLocalCamera(facingModeRef.current, { forceReopen: true });
  }, [startLocalCamera]);

  const toggleSwap = useCallback(() => {
    setIsSwapped((prev) => !prev);
  }, []);

  /**
   * "REFRESH KONEKSI" full lifecycle reset:
   * 1. Tears down old RTCPeerConnection, aborts active scan, closes old WebSocket.
   * 2. Applies explicit manual IP if provided, OR clears stale cached IP if requested.
   * 3. Re-detects current active Wi-Fi / Hotspot IP via `detectLocalIP()`.
   * 4. Restarts automatic LAN discovery / connection from scratch with live visual feedback.
   */
  const refreshConnection = useCallback(
    async (options?: RefreshConnectionOptions) => {
      const startedAt = Date.now();
      setIsRefreshing(true);
      setIsScanningSubnet(roleRef.current === 'client');
      setScanProgress(null);

      // Politely notify peer before tearing down existing links
      sendSignal({ type: 'peer-left' });
      closePeerConnection(true);
      closeActiveWebSocket();
      setDiscoveredHost(null);
      setLocalCandidates([]);
      setLinkStatus('scanning');

      const manual = options?.manualHost?.trim();
      if (manual) {
        persistHostAddress(manual);
        priorityManualHostRef.current = manual;
      } else if (options?.clearSavedIp) {
        persistHostAddress('');
        priorityManualHostRef.current = null;
      }

      // Re-detect active Wi-Fi/Hotspot IP fresh
      setLocalIp(null);
      localIpRef.current = null;
      await runLocalIpDetection();

      // Ensure operator gets a clear, readable visual pulse ("MEMINDAI JARINGAN LOKAL...")
      const elapsed = Date.now() - startedAt;
      if (elapsed < 600) {
        await sleep(600 - elapsed);
      }

      if (mountedRef.current) {
        setReconnectNonce((n) => n + 1);
        setIsRefreshing(false);
      }
    },
    [
      closeActiveWebSocket,
      closePeerConnection,
      persistHostAddress,
      runLocalIpDetection,
      sendSignal,
    ]
  );

  const disconnectCall = useCallback(() => {
    sendSignal({ type: 'peer-left' });
    closePeerConnection(true);
    setLinkStatus(wsRef.current?.readyState === WebSocket.OPEN ? 'signaling-connected' : 'scanning');
    setReconnectNonce((n) => n + 1);
  }, [closePeerConnection, sendSignal]);

  const activeWsUrl = resolveActiveWsUrl(role, discoveredHost || hostAddress);

  return {
    role,
    setRole,
    hostAddress,
    setHostAddress,
    hostDisplay: formatAddressDisplay(discoveredHost || hostAddress),
    activeWsUrl,
    localIp,
    isDetectingIp,
    isScanningSubnet,
    scanProgress,
    isRefreshing,
    discoveredHost,
    layoutMode,
    setLayoutMode,
    linkStatus,
    linkStats,
    wsConnected,
    connectedSince,
    localStream,
    remoteStream,
    remoteAudioBlocked,
    unlockRemoteAudio,
    registerRemoteVideoElement,
    markLocalVideoReady,
    mediaError,
    isCameraSwitching,
    isMicMuted,
    isCamOff,
    facingMode,
    isSwapped,
    toggleSwap,
    toggleMic,
    toggleCam,
    flipCamera,
    retryLocalMedia,
    refreshConnection,
    disconnectCall,
    wakeLockActive,
    wakeLockSupported,
    localCandidates,
    iceState,
  };
}
