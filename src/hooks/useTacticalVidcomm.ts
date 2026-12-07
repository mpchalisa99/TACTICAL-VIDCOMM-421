import { useCallback, useEffect, useRef, useState } from 'react';
import {
  extractHostCandidates,
  hasOnlyMdnsCandidates,
  packMinimalSDP,
  unpackMinimalSDP,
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
 * Expose `window.__CAPACITOR_VIDCOMM_BRIDGE__` in Android WebView to route
 * signaling directly through an embedded Kotlin/Java WebSocket server.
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
const WS_FALLBACK_DELAY_MS = 2200;
const ICE_GATHER_TIMEOUT_MS = 5000;
const CAMERA_RELEASE_DELAY_MS = 180;
const CAMERA_RETRY_DELAY_MS = 380;

/**
 * Strictly offline LAN P2P RTCPeerConnection configuration:
 * zero STUN / TURN internet servers — pure local Host ICE candidates (192.168.1.x).
 */
const OFFLINE_RTC_CONFIG: RTCConfiguration = {
  iceServers: [],
  iceCandidatePoolSize: 2,
  bundlePolicy: 'max-bundle',
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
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

function isMixedContentBlockedUrl(targetUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  const isHttpsPage = window.location.protocol === 'https:';
  const isInsecureWs = targetUrl.toLowerCase().startsWith('ws://');
  const isLoopback = /^ws:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(targetUrl);
  return isHttpsPage && isInsecureWs && !isLoopback;
}

function createPeerId(): string {
  return `vc421-${Math.random().toString(36).slice(2, 8)}`;
}

async function waitForIceGatheringComplete(
  pc: RTCPeerConnection,
  timeoutMs = ICE_GATHER_TIMEOUT_MS
): Promise<boolean> {
  if (pc.iceGatheringState === 'complete') return true;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (completed: boolean) => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', handleState);
      pc.removeEventListener('icecandidate', handleCandidate);
      window.clearTimeout(timer);
      resolve(completed);
    };
    const handleState = () => {
      if (pc.iceGatheringState === 'complete') finish(true);
    };
    // Some WebViews signal end-of-candidates with event.candidate === null slightly before statechange
    const handleCandidate = (event: RTCPeerConnectionIceEvent) => {
      if (event.candidate === null) finish(true);
    };
    const timer = window.setTimeout(() => finish(pc.iceGatheringState === 'complete'), timeoutMs);
    pc.addEventListener('icegatheringstatechange', handleState);
    pc.addEventListener('icecandidate', handleCandidate);
  });
}

export interface LinkStats {
  fps: number | null;
  latencyMs: number | null;
}

export interface ManualPairingState {
  isBusy: boolean;
  gatheringComplete: boolean;
  localOfferCode: string;
  localAnswerCode: string;
  hostCandidates: string[];
  mdnsMasked: boolean;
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
  wsUnavailable: boolean;
  reconnectAttempts: number;
  mixedContentBlocked: boolean;
  connectedSince: number | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  mediaError: string | null;
  isCameraSwitching: boolean;
  isMicMuted: boolean;
  isCamOff: boolean;
  facingMode: FacingMode;
  isSwapped: boolean;
  setIsSwapped: React.Dispatch<React.SetStateAction<boolean>>;
  toggleSwap: () => void;
  toggleMic: () => void;
  toggleCam: () => void;
  flipCamera: () => Promise<void>;
  setCameraFacing: (target: FacingMode) => Promise<MediaStream | null>;
  releaseLocalCamera: () => Promise<void>;
  resumeLocalCamera: (target?: FacingMode) => Promise<MediaStream | null>;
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

  const initialBlocked = isMixedContentBlockedUrl(buildWebSocketUrl(readStoredHostAddress()));
  const [linkStatus, setLinkStatus] = useState<LinkStatus>(
    initialBlocked ? 'manual-pairing' : 'scanning'
  );
  const [signalingMode, setSignalingMode] = useState<'ws' | 'capacitor-bridge' | 'manual-qr'>(
    initialBlocked ? 'manual-qr' : 'ws'
  );
  const [wsConnected, setWsConnected] = useState(false);
  const [wsUnavailable, setWsUnavailable] = useState(initialBlocked);
  const [reconnectAttempts, setReconnectAttempts] = useState(0);
  const [mixedContentBlocked, setMixedContentBlocked] = useState(initialBlocked);
  const [connectedSince, setConnectedSince] = useState<number | null>(null);
  const [iceState, setIceState] = useState<RTCIceConnectionState>('new');
  const [localCandidates, setLocalCandidates] = useState<string[]>([]);
  const [linkStats, setLinkStats] = useState<LinkStats>({ fps: null, latencyMs: null });

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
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

  const [manualPairing, setManualPairing] = useState<ManualPairingState>({
    isBusy: false,
    gatheringComplete: false,
    localOfferCode: '',
    localAnswerCode: '',
    hostCandidates: [],
    mdnsMasked: false,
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
  const linkStatusRef = useRef<LinkStatus>(linkStatus);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const isMicMutedRef = useRef<boolean>(false);
  const isCamOffRef = useRef<boolean>(false);
  const facingModeRef = useRef<FacingMode>('user');
  const cameraLockRef = useRef<Promise<MediaStream | null>>(Promise.resolve(null));
  const offerInFlightRef = useRef<boolean>(false);
  const answerInFlightRef = useRef<boolean>(false);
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
    linkStatusRef.current = linkStatus;
  }, [linkStatus]);

  const syncTracksToPeerConnection = useCallback(async (stream: MediaStream | null) => {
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

    if (newVideo) {
      if (videoTransceiver) {
        if (videoTransceiver.direction === 'recvonly') {
          videoTransceiver.direction = 'sendrecv';
        }
        await videoTransceiver.sender.replaceTrack(newVideo).catch(() => {});
      } else {
        pc.addTrack(newVideo, stream);
      }
    }

    if (newAudio) {
      if (audioTransceiver) {
        if (audioTransceiver.direction === 'recvonly') {
          audioTransceiver.direction = 'sendrecv';
        }
        await audioTransceiver.sender.replaceTrack(newAudio).catch(() => {});
      } else {
        pc.addTrack(newAudio, stream);
      }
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

  const setRole = useCallback(
    (nextRole: CabinRole) => {
      if (nextRole === roleRef.current) return;
      setRoleState(nextRole);
      roleRef.current = nextRole;
      try {
        localStorage.setItem(STORAGE_ROLE_KEY, nextRole);
      } catch {
        // ignore storage errors
      }
      // Reset any stale manual QR offer/answer from the previous role when not in an active call
      if (linkStatusRef.current !== 'active') {
        closePeerConnection(true);
        setManualPairing({
          isBusy: false,
          gatheringComplete: false,
          localOfferCode: '',
          localAnswerCode: '',
          hostCandidates: [],
          mdnsMasked: false,
          error: null,
          statusNote: null,
        });
      }
    },
    [closePeerConnection]
  );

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

  /**
   * Always configures bidirectional `sendrecv` audio & video transceivers so even if
   * local camera permission is granted slightly after creating a QR Offer/Answer,
   * `sender.replaceTrack()` brings live video up immediately without re-pairing.
   */
  const attachLocalTracksToPeer = useCallback((pc: RTCPeerConnection) => {
    const stream = localStreamRef.current;
    const videoTrack = stream?.getVideoTracks()[0] ?? null;
    const audioTrack = stream?.getAudioTracks()[0] ?? null;

    if (audioTrack && stream) {
      pc.addTrack(audioTrack, stream);
    } else {
      pc.addTransceiver('audio', { direction: 'sendrecv' });
    }

    if (videoTrack && stream) {
      pc.addTrack(videoTrack, stream);
    } else {
      pc.addTransceiver('video', { direction: 'sendrecv' });
    }
  }, []);

  const createPeerConnection = useCallback(
    (trickleIce: boolean, attachInitialTransceivers = true): RTCPeerConnection => {
      closePeerConnection(true);

      const pc = new RTCPeerConnection(OFFLINE_RTC_CONFIG);
      pcRef.current = pc;

      const incoming = new MediaStream();
      remoteStreamRef.current = incoming;

      if (attachInitialTransceivers) {
        attachLocalTracksToPeer(pc);
      }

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
        const cloned = new MediaStream(incoming.getTracks());
        remoteStreamRef.current = cloned;
        setRemoteStream(cloned);
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const cand = event.candidate.candidate || '';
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
              ? {
                  ...prev,
                  isBusy: false,
                  error: null,
                  statusNote: 'LINK ACTIVE • Video 2 arah LAN P2P terhubung.',
                }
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
            const wsOpen = wsRef.current?.readyState === WebSocket.OPEN;
            if (wsOpen || window.__CAPACITOR_VIDCOMM_BRIDGE__) {
              setLinkStatus('signaling-connected');
            } else {
              setLinkStatus(
                isMixedContentBlockedUrl(buildWebSocketUrl(hostAddressRef.current))
                  ? 'manual-pairing'
                  : 'scanning'
              );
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
        // ignore stale candidate
      }
    }
  }, []);

  const initiateAutoOffer = useCallback(async () => {
    try {
      setSignalingMode(window.__CAPACITOR_VIDCOMM_BRIDGE__ ? 'capacitor-bridge' : 'ws');
      setLinkStatus('negotiating');
      setLocalCandidates([]);
      setManualPairing({
        isBusy: false,
        gatheringComplete: false,
        localOfferCode: '',
        localAnswerCode: '',
        hostCandidates: [],
        mdnsMasked: false,
        error: null,
        statusNote: null,
      });
      const pc = createPeerConnection(true);
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await pc.setLocalDescription(offer);
      sendSignal({ type: 'offer', sdp: pc.localDescription ?? offer });
    } catch {
      setLinkStatus(
        wsRef.current?.readyState === WebSocket.OPEN ? 'signaling-connected' : 'scanning'
      );
    }
  }, [createPeerConnection, sendSignal]);

  const handleIncomingSignal = useCallback(
    async (raw: string) => {
      // If a manual QR P2P call is already live, don't interrupt it
      if (linkStatusRef.current === 'active' && pcRef.current?.connectionState === 'connected') {
        let maybeBye: SignalingMessage | null = null;
        try {
          maybeBye = JSON.parse(raw) as SignalingMessage;
        } catch {
          return;
        }
        if (maybeBye?.type !== 'peer-left') return;
      }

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

      // Deterministic zero-click WebSocket auto-connect takes over automatically (for Capacitor APK / LAN server)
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
          setSignalingMode(window.__CAPACITOR_VIDCOMM_BRIDGE__ ? 'capacitor-bridge' : 'ws');
          setLinkStatus('negotiating');
          setLocalCandidates([]);
          const pc = createPeerConnection(true, false);
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          for (const tr of pc.getTransceivers()) {
            if (tr.direction === 'recvonly') tr.direction = 'sendrecv';
          }
          await syncTracksToPeerConnection(localStreamRef.current);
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
   * Serialized Single-Owner Camera Acquisition.
   * Properly releases any existing video track and waits for Android Camera2 HAL release
   * before opening a new lens so switching between QR scanning and video calling NEVER
   * causes `NotReadableError`. Reuses existing microphone audio track when available.
   */
  const acquireLocalMedia = useCallback(
    async (
      requestedFacing: FacingMode,
      options?: { videoOnlySwap?: boolean; forceReopen?: boolean }
    ): Promise<MediaStream | null> => {
      const task = async (): Promise<MediaStream | null> => {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          if (mountedRef.current) {
            setMediaError(
              'Browser membutuhkan HTTPS atau APK/localhost untuk mengakses kamera & mikrofon.'
            );
          }
          return null;
        }

        const existing = localStreamRef.current;
        const existingVideo = existing?.getVideoTracks().find((t) => t.readyState === 'live') ?? null;
        const existingAudio = existing?.getAudioTracks().find((t) => t.readyState === 'live') ?? null;

        // If the requested lens is already live and healthy, reuse it immediately (0ms, zero lock)
        if (
          !options?.forceReopen &&
          existing &&
          existingVideo &&
          facingModeRef.current === requestedFacing &&
          (options?.videoOnlySwap || existingAudio)
        ) {
          return existing;
        }

        if (mountedRef.current) {
          setIsCameraSwitching(true);
          setMediaError(null);
        }

        // Release ONLY the old video track BEFORE requesting the new lens to prevent NotReadableError on Android
        if (existingVideo) {
          try {
            existingVideo.stop();
          } catch {
            // ignore
          }
          await sleep(CAMERA_RELEASE_DELAY_MS);
        }

        const needAudio = !existingAudio;
        const videoConstraints: MediaTrackConstraints = {
          facingMode: { ideal: requestedFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 24, max: 30 },
        };
        const audioConstraints: MediaTrackConstraints | boolean = needAudio
          ? {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            }
          : false;

        const openOnce = async (relaxed: boolean): Promise<MediaStream> => {
          if (relaxed) {
            try {
              return await navigator.mediaDevices.getUserMedia({
                video: { facingMode: requestedFacing },
                audio: needAudio,
              });
            } catch {
              try {
                return await navigator.mediaDevices.getUserMedia({
                  video: true,
                  audio: needAudio,
                });
              } catch {
                // Fallback to video-only if tablet has no mic permission/hardware
                return await navigator.mediaDevices.getUserMedia({
                  video: true,
                  audio: false,
                });
              }
            }
          }
          return await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: audioConstraints,
          });
        };

        try {
          let fresh: MediaStream;
          try {
            fresh = await openOnce(false);
          } catch (firstErr) {
            const firstDom = firstErr as DOMException | undefined;
            if (firstDom?.name === 'NotReadableError' || firstDom?.name === 'AbortError') {
              // Give slower Android Camera2 hardware an extra release window before retry
              await sleep(CAMERA_RETRY_DELAY_MS);
            }
            fresh = await openOnce(true);
          }

          if (!mountedRef.current) {
            fresh.getTracks().forEach((t) => t.stop());
            return null;
          }

          // Combine newly acquired video track with kept live audio track (if any)
          const combinedTracks: MediaStreamTrack[] = [];
          const newVideo = fresh.getVideoTracks()[0];
          const newAudio = fresh.getAudioTracks()[0] ?? existingAudio;

          if (newVideo) {
            newVideo.enabled = !isCamOffRef.current;
            combinedTracks.push(newVideo);
          }
          if (newAudio) {
            newAudio.enabled = !isMicMutedRef.current;
            combinedTracks.push(newAudio);
          }

          const combined = new MediaStream(combinedTracks);
          facingModeRef.current = requestedFacing;
          setFacingMode(requestedFacing);
          localStreamRef.current = combined;
          setLocalStream(combined);

          await syncTracksToPeerConnection(combined);
          return combined;
        } catch (err) {
          if (!mountedRef.current) return null;
          const domErr = err as DOMException | undefined;
          if (domErr?.name === 'NotAllowedError') {
            setMediaError('Izin kamera/mikrofon ditolak. Ketuk Aktifkan untuk video 2 arah.');
          } else if (domErr?.name === 'NotFoundError') {
            setMediaError('Kamera tidak terdeteksi di perangkat ini.');
          } else if (domErr?.name === 'NotReadableError') {
            setMediaError(
              'Kamera sedang digunakan aplikasi lain. Tutup aplikasi kamera lain lalu ketuk Aktifkan.'
            );
          } else {
            setMediaError('Kamera belum aktif. Ketuk Aktifkan untuk mencoba lagi.');
          }
          return localStreamRef.current;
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

  /**
   * Silent background WebSocket auto-connect loop (for Capacitor APK / local LAN server).
   * - If opened via HTTPS PWA with `ws://` LAN address, immediately activates offline QR mode
   *   with ZERO red errors and ZERO browser console SecurityError spam.
   * - If opened via HTTP / Capacitor / `wss://`, quietly probes every 2000ms. If no server responds
   *   within 2.2s, flips `wsUnavailable = true` so the Direct QR Offline Pairing panel auto-opens,
   *   while continuing to listen silently so WebSocket auto-connect takes over the instant a server appears!
   */
  useEffect(() => {
    let disposed = false;
    let fallbackTimer: number | null = null;

    const clearTimers = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    };

    const nativeBridge = window.__CAPACITOR_VIDCOMM_BRIDGE__;
    if (nativeBridge) {
      setSignalingMode('capacitor-bridge');
      setWsConnected(true);
      setWsUnavailable(false);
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

    const targetUrl = buildWebSocketUrl(hostAddressRef.current);

    // Silent mixed-content check for HTTPS Vercel PWA targeting ws://192.168.1.x
    if (isMixedContentBlockedUrl(targetUrl)) {
      setMixedContentBlocked(true);
      setWsConnected(false);
      setWsUnavailable(true);
      setSignalingMode('manual-qr');
      setLinkStatus((prev) => (prev === 'active' ? 'active' : 'manual-pairing'));
      return () => {
        disposed = true;
      };
    }

    setMixedContentBlocked(false);

    // Reveal Direct QR Offline Pairing panel automatically if no WS server responds quickly
    fallbackTimer = window.setTimeout(() => {
      if (!disposed && wsRef.current?.readyState !== WebSocket.OPEN) {
        setWsUnavailable(true);
      }
    }, WS_FALLBACK_DELAY_MS);

    const scheduleReconnect = () => {
      if (disposed) return;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      reconnectTimerRef.current = window.setTimeout(() => {
        if (!disposed) connectSocket();
      }, RECONNECT_INTERVAL_MS);
    };

    const connectSocket = () => {
      if (disposed) return;
      // Pause silent probing while a direct P2P call is already active
      if (linkStatusRef.current === 'active') {
        scheduleReconnect();
        return;
      }

      setReconnectAttempts((prev) => prev + 1);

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
        const ws = new WebSocket(buildWebSocketUrl(hostAddressRef.current));
        wsRef.current = ws;

        ws.onopen = () => {
          if (disposed) {
            ws.close();
            return;
          }
          if (fallbackTimer !== null) {
            window.clearTimeout(fallbackTimer);
            fallbackTimer = null;
          }
          setSignalingMode('ws');
          setWsConnected(true);
          setWsUnavailable(false);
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
          // Intentionally silent: onclose triggers 2s background retry without UI errors
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          setWsConnected(false);
          if (!disposed) {
            setWsUnavailable(true);
            setLinkStatus((prev) =>
              prev === 'active' || prev === 'manual-pairing' ? prev : 'scanning'
            );
            scheduleReconnect();
          }
        };
      } catch {
        setWsConnected(false);
        setWsUnavailable(true);
        scheduleReconnect();
      }
    };

    connectSocket();

    return () => {
      disposed = true;
      clearTimers();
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

  const setCameraFacing = useCallback(
    async (target: FacingMode): Promise<MediaStream | null> => {
      // Ensure video track is un-paused when switching lens for scanning or calling
      if (isCamOffRef.current) {
        isCamOffRef.current = false;
        setIsCamOff(false);
      }
      return acquireLocalMedia(target, { videoOnlySwap: true });
    },
    [acquireLocalMedia]
  );

  const flipCamera = useCallback(async () => {
    const nextFacing: FacingMode = facingModeRef.current === 'user' ? 'environment' : 'user';
    await acquireLocalMedia(nextFacing, { videoOnlySwap: true, forceReopen: true });
  }, [acquireLocalMedia]);

  const releaseLocalCamera = useCallback(async (): Promise<void> => {
    const task = async (): Promise<MediaStream | null> => {
      const existing = localStreamRef.current;
      if (existing) {
        const videoTracks = existing.getVideoTracks();
        videoTracks.forEach((track) => {
          try {
            track.stop();
          } catch {
            // ignore
          }
        });

        const pc = pcRef.current;
        if (pc && pc.signalingState !== 'closed') {
          const videoSender = pc
            .getSenders()
            .find((s) => s.track?.kind === 'video');
          if (videoSender) {
            await videoSender.replaceTrack(null).catch(() => {});
          }
        }

        const keptAudio = existing
          .getAudioTracks()
          .filter((t) => t.readyState === 'live');
        const nextStream = keptAudio.length > 0 ? new MediaStream(keptAudio) : null;
        localStreamRef.current = nextStream;
        if (mountedRef.current) {
          setLocalStream(nextStream);
        }
      }
      if (mountedRef.current) {
        setIsCameraSwitching(true);
      }
      // Allow strict Android Camera2 / MIUI / HyperOS HAL to fully unlock the lens
      await sleep(240);
      return localStreamRef.current;
    };

    const chained = cameraLockRef.current.then(task, task);
    cameraLockRef.current = chained;
    await chained;
  }, []);

  const resumeLocalCamera = useCallback(
    async (target?: FacingMode): Promise<MediaStream | null> => {
      // Wait briefly after html5-qrcode scanner.stop() finishes before opening call stream
      await sleep(260);
      const lens = target ?? facingModeRef.current;
      return acquireLocalMedia(lens, { videoOnlySwap: true, forceReopen: true });
    },
    [acquireLocalMedia]
  );

  const retryLocalMedia = useCallback(async () => {
    await acquireLocalMedia(facingModeRef.current, { forceReopen: true });
  }, [acquireLocalMedia]);

  const toggleSwap = useCallback(() => {
    setIsSwapped((prev) => !prev);
  }, []);

  const forceReconnect = useCallback(() => {
    setManualPairing({
      isBusy: false,
      gatheringComplete: false,
      localOfferCode: '',
      localAnswerCode: '',
      hostCandidates: [],
      mdnsMasked: false,
      error: null,
      statusNote: null,
    });
    closePeerConnection(true);
    const blocked = isMixedContentBlockedUrl(buildWebSocketUrl(hostAddressRef.current));
    setLinkStatus(blocked ? 'manual-pairing' : 'scanning');
    setReconnectNonce((n) => n + 1);
  }, [closePeerConnection]);

  const disconnectCall = useCallback(() => {
    sendSignal({ type: 'peer-left' });
    closePeerConnection(true);
    setManualPairing({
      isBusy: false,
      gatheringComplete: false,
      localOfferCode: '',
      localAnswerCode: '',
      hostCandidates: [],
      mdnsMasked: false,
      error: null,
      statusNote: null,
    });
    const wsOpen = wsRef.current?.readyState === WebSocket.OPEN;
    const blocked = isMixedContentBlockedUrl(buildWebSocketUrl(hostAddressRef.current));
    setLinkStatus(wsOpen ? 'signaling-connected' : blocked ? 'manual-pairing' : 'scanning');
    if (!blocked) {
      setReconnectNonce((n) => n + 1);
    }
  }, [closePeerConnection, sendSignal]);

  // --- DIRECT QR / KODE OFFLINE PAIRING (Zero WebSocket Server, Pure LAN Host ICE) ---

  const createManualOffer = useCallback(async (): Promise<string | null> => {
    if (offerInFlightRef.current) return null;
    offerInFlightRef.current = true;

    setSignalingMode('manual-qr');
    setLinkStatus('manual-pairing');
    setLocalCandidates([]);
    setManualPairing({
      isBusy: true,
      gatheringComplete: false,
      localOfferCode: '',
      localAnswerCode: '',
      hostCandidates: [],
      mdnsMasked: false,
      error: null,
      statusNote: 'Mengumpulkan IP LAN lokal...',
    });

    try {
      const pc = createPeerConnection(false, true);
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await pc.setLocalDescription(offer);
      const completed = await waitForIceGatheringComplete(pc, ICE_GATHER_TIMEOUT_MS);

      if (pcRef.current !== pc) {
        return null;
      }

      const finalDesc = pc.localDescription;
      if (!finalDesc?.sdp) {
        throw new Error('Gagal menghasilkan SDP Offer lokal.');
      }
      const code = packMinimalSDP(finalDesc);
      const candidates = extractHostCandidates(finalDesc.sdp);
      const mdnsMasked = hasOnlyMdnsCandidates(finalDesc.sdp);
      setLocalCandidates(candidates);
      setManualPairing({
        isBusy: false,
        gatheringComplete: completed,
        localOfferCode: code,
        localAnswerCode: '',
        hostCandidates: candidates,
        mdnsMasked,
        error: null,
        statusNote:
          candidates.length > 0
            ? `QR OFFER siap • ${candidates[0]}`
            : mdnsMasked
              ? 'Izinkan kamera/mikrofon agar IP LAN (192.168.x.x) terbaca.'
              : 'Pastikan terhubung ke Wi-Fi AP lokal.',
      });
      return code;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat kode Offer.';
      setManualPairing((prev) => ({
        ...prev,
        isBusy: false,
        gatheringComplete: false,
        error: msg,
        statusNote: null,
      }));
      return null;
    } finally {
      offerInFlightRef.current = false;
    }
  }, [createPeerConnection]);

  const acceptManualOfferAndCreateAnswer = useCallback(
    async (offerCode: string): Promise<string | null> => {
      if (answerInFlightRef.current) return null;
      answerInFlightRef.current = true;

      setSignalingMode('manual-qr');
      setLinkStatus('manual-pairing');
      setLocalCandidates([]);
      setManualPairing({
        isBusy: true,
        gatheringComplete: false,
        localOfferCode: '',
        localAnswerCode: '',
        hostCandidates: [],
        mdnsMasked: false,
        error: null,
        statusNote: 'Offer terbaca • Membuat QR ANSWER...',
      });

      try {
        const packet = unpackMinimalSDP(offerCode);
        if (packet.type !== 'offer') {
          throw new Error(
            'Kode yang dipindai bukan OFFER (o|...). Arahkan ke layar COMMAND POST.'
          );
        }

        // Apply remote offer FIRST so Unified Plan binds strictly 2 transceivers (audio 0, video 1)
        const pc = createPeerConnection(false, false);
        await pc.setRemoteDescription(new RTCSessionDescription(packet));
        for (const tr of pc.getTransceivers()) {
          if (tr.direction === 'recvonly') {
            tr.direction = 'sendrecv';
          }
        }
        await syncTracksToPeerConnection(localStreamRef.current);

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        const completed = await waitForIceGatheringComplete(pc, ICE_GATHER_TIMEOUT_MS);

        if (pcRef.current !== pc) {
          return null;
        }

        const finalDesc = pc.localDescription;
        if (!finalDesc?.sdp) {
          throw new Error('Gagal menghasilkan SDP Answer lokal.');
        }

        const code = packMinimalSDP(finalDesc);
        const candidates = extractHostCandidates(finalDesc.sdp);
        const mdnsMasked = hasOnlyMdnsCandidates(finalDesc.sdp);
        setLocalCandidates(candidates);
        setManualPairing({
          isBusy: false,
          gatheringComplete: completed,
          localOfferCode: '',
          localAnswerCode: code,
          hostCandidates: candidates,
          mdnsMasked,
          error: null,
          statusNote: 'QR ANSWER siap • Pindai balik dari COMMAND POST.',
        });
        return code;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memproses kode Offer.';
        setManualPairing((prev) => ({
          ...prev,
          isBusy: false,
          gatheringComplete: false,
          error: msg,
          statusNote: null,
        }));
        return null;
      } finally {
        answerInFlightRef.current = false;
      }
    },
    [createPeerConnection, syncTracksToPeerConnection]
  );

  const applyManualAnswer = useCallback(async (answerCode: string): Promise<boolean> => {
    const pc = pcRef.current;
    if (!pc || pc.signalingState !== 'have-local-offer') {
      setManualPairing((prev) => ({
        ...prev,
        error: 'Belum ada QR OFFER aktif. Ketuk muat ulang QR Offer.',
      }));
      return false;
    }

    try {
      setManualPairing((prev) => ({
        ...prev,
        isBusy: true,
        error: null,
        statusNote: 'QR ANSWER terbaca • Menghubungkan LAN P2P...',
      }));
      const packet = unpackMinimalSDP(answerCode, pc.localDescription?.sdp);
      if (packet.type !== 'answer') {
        throw new Error(
          'Kode ini bukan ANSWER (a|...). Pindai QR dari layar CABIN FDC.'
        );
      }
      await pc.setRemoteDescription(new RTCSessionDescription(packet));
      setLinkStatus('negotiating');
      setManualPairing((prev) => ({
        ...prev,
        isBusy: false,
        error: null,
        statusNote: 'Menghubungkan video 2 arah LAN P2P...',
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
    setManualPairing({
      isBusy: false,
      gatheringComplete: false,
      localOfferCode: '',
      localAnswerCode: '',
      hostCandidates: [],
      mdnsMasked: false,
      error: null,
      statusNote: null,
    });
    if (linkStatusRef.current !== 'active') {
      closePeerConnection(true);
      const blocked = isMixedContentBlockedUrl(buildWebSocketUrl(hostAddressRef.current));
      setLinkStatus(blocked ? 'manual-pairing' : 'scanning');
      if (!blocked) {
        setReconnectNonce((n) => n + 1);
      }
    }
  }, [closePeerConnection]);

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
    wsUnavailable,
    reconnectAttempts,
    mixedContentBlocked,
    connectedSince,
    localStream,
    remoteStream,
    mediaError,
    isCameraSwitching,
    isMicMuted,
    isCamOff,
    facingMode,
    isSwapped,
    setIsSwapped,
    toggleSwap,
    toggleMic,
    toggleCam,
    flipCamera,
    setCameraFacing,
    releaseLocalCamera,
    resumeLocalCamera,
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
