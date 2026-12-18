import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SIGNALING_PORT,
  FAST_SCAN_BUDGET_MS,
  FAST_SUBNET_BATCH_SIZE,
  FAST_SUBNET_PROBE_TIMEOUT_MS,
  detectLocalIP,
  fastScanActiveSubnet,
  isMixedContentBlockedWs,
  isPrivateLanIpv4,
  isValidManualTargetHost,
  normalizeHostPort,
  shouldInitiateOffer,
  type ScanProgress,
} from '../utils/lanDiscovery';

export type { ScanProgress };

export type CabinRole = 'host' | 'client';
export type AutoRole = 'idle' | 'scanning' | 'host' | 'client';
export type RoleControlMode = 'idle' | 'host' | 'client';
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
    | 'peer_online'
    | 'offer'
    | 'answer'
    | 'ice-candidate'
    | 'peer-left'
    | 'ping'
    | 'pong';
  role?: CabinRole;
  forcedRole?: RoleControlMode;
  peerId?: string;
  localIp?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  ts?: number;
}

/**
 * Optional native bridge contract for Android Capacitor APK builds.
 */
export interface NativeSignalingBridge {
  send: (payload: string) => void;
  subscribe: (listener: (payload: string) => void) => () => void;
  isConnected?: () => boolean;
}

export interface AndroidNetworkBridge {
  getLocalIp?: () => string;
  startHostBroadcast?: () => void;
  startClientDiscovery?: () => void;
  stopDiscovery?: () => void;
  getDiscoveredHost?: () => string;
}

interface NetworkChangeStatus {
  connected?: boolean;
  connectionType?: string;
}

interface CapacitorPluginListenerHandle {
  remove?: () => Promise<void> | void;
}

interface NetworkAwareNavigator extends Navigator {
  connection?: {
    type?: string;
    effectiveType?: string;
    addEventListener?: (type: 'change', listener: () => void) => void;
    removeEventListener?: (type: 'change', listener: () => void) => void;
  };
}

declare global {
  interface Window {
    __CAPACITOR_VIDCOMM_BRIDGE__?: NativeSignalingBridge;
    AndroidNetwork?: AndroidNetworkBridge;
    onUdpHostDiscovered?: (ip: string, port?: number) => void;
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        App?: { exitApp?: () => Promise<void> | void };
        Network?: {
          getStatus?: () => Promise<NetworkChangeStatus>;
          addListener?: (
            eventName: 'networkStatusChange',
            listenerFunc: (status: NetworkChangeStatus) => void
          ) => Promise<CapacitorPluginListenerHandle> | CapacitorPluginListenerHandle;
        };
      };
    };
  }
}

/** Local embedded WebSocket server inside the Android APK */
export const HOST_LOCAL_ADDRESS = '127.0.0.1:8080';

const STORAGE_LAYOUT_KEY = 'vidcomm421.layout';
const STORAGE_ROLE_MODE_KEY = 'vidcomm421.roleMode';
const STORAGE_MANUAL_HOST_IP_KEY = 'vidcomm421.manualHostIp';

/** Real-time Wi-Fi IP polling fallback interval (2 seconds) */
const IP_POLL_INTERVAL_MS = 2000;
/** Debounce before restarting cycle on Wi-Fi change (< 1 second target) */
const WIFI_RECONNECT_DEBOUNCE_MS = 150;
/** Auto-healing delay after ICE/connection drop/failure/close */
const AUTO_HEAL_DELAY_MS = 1000;
const HOST_WS_RETRY_MS = 1000;
const MANUAL_CLIENT_WS_RETRY_MS = 1200;
const PRESENCE_INTERVAL_MS = 3000;
/** Mandatory 300ms delay after stopping tracks so Android Camera2 HAL releases hardware */
const CAMERA_RELEASE_DELAY_MS = 300;
const CAMERA_RETRY_DELAY_MS = 400;
const CAMERA_ACQUIRE_TIMEOUT_MS = 8500;

/** Target 1.8 Mbps LAN video bitrate for crisp detail without hotspot bufferbloat */
const MAX_VIDEO_BITRATE_BPS = 1_800_000;
/** 0ms playout delay hint renders incoming frames immediately without jitter buffering */
const RECEIVER_PLAYOUT_DELAY_SEC = 0;
const RECEIVER_JITTER_TARGET_MS = 0;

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

function applyLowLatencyReceiverHints(rx: RTCRtpReceiver | null | undefined): void {
  if (!rx) return;
  const hinted = rx as ReceiverWithPlayoutHint;
  if ('playoutDelayHint' in hinted) {
    try {
      hinted.playoutDelayHint = RECEIVER_PLAYOUT_DELAY_SEC;
    } catch {
      // ignore unsupported hint
    }
  }
  if ('jitterBufferTarget' in hinted) {
    try {
      hinted.jitterBufferTarget = RECEIVER_JITTER_TARGET_MS;
    } catch {
      // ignore unsupported target
    }
  }
}

/**
 * Prioritizes hardware-accelerated Android codecs (H.264 first, VP8 second)
 * ahead of software-heavy VP9/AV1 while retaining RTX/FEC and fallback codecs.
 */
function preferHardwareVideoCodecs(pc: RTCPeerConnection | null): void {
  if (!pc || pc.signalingState === 'closed') return;
  try {
    const senderCodecs =
      typeof RTCRtpSender !== 'undefined' && typeof RTCRtpSender.getCapabilities === 'function'
        ? (RTCRtpSender.getCapabilities('video')?.codecs ?? [])
        : [];
    const receiverCodecs =
      typeof RTCRtpReceiver !== 'undefined' && typeof RTCRtpReceiver.getCapabilities === 'function'
        ? (RTCRtpReceiver.getCapabilities('video')?.codecs ?? [])
        : [];

    const baseCodecs = senderCodecs.length > 0 ? senderCodecs : receiverCodecs;
    if (baseCodecs.length === 0) return;

    const receiverMimeSet = new Set(receiverCodecs.map((c) => c.mimeType.toLowerCase()));
    const compatibleCodecs =
      receiverMimeSet.size > 0
        ? baseCodecs.filter((c) => receiverMimeSet.has(c.mimeType.toLowerCase()))
        : baseCodecs;
    if (compatibleCodecs.length === 0) return;

    const codecRank = (mimeType: string): number => {
      const mime = mimeType.toLowerCase();
      if (mime === 'video/h264') return 0;
      if (mime === 'video/vp8') return 1;
      if (mime === 'video/rtx') return 2;
      if (mime === 'video/red' || mime === 'video/ulpfec' || mime === 'video/flexfec-03') {
        return 3;
      }
      return 4;
    };

    const orderedCodecs = [...compatibleCodecs].sort(
      (a, b) => codecRank(a.mimeType) - codecRank(b.mimeType)
    );

    for (const transceiver of pc.getTransceivers()) {
      const isVideo =
        transceiver.sender.track?.kind === 'video' ||
        transceiver.receiver.track?.kind === 'video' ||
        transceiver.mid === 'video';
      if (isVideo && typeof transceiver.setCodecPreferences === 'function') {
        try {
          transceiver.setCodecPreferences(orderedCodecs);
        } catch {
          // ignore if WebView rejects codec order on this transceiver state
        }
      }
    }
  } catch {
    // ignore when RTCRtpCapabilities is unavailable
  }
}

/**
 * Tunes the video section of an SDP offer/answer:
 * 1) Reorders `m=video` payload types so hardware-accelerated H264 (and its RTX) come first.
 * 2) Adds `b=AS:2000` bandwidth ceiling inside the video m-section.
 * 3) Injects `x-google-min-bitrate=800;x-google-start-bitrate=1500` on video codecs to prevent startup pixelation.
 */
function tuneSharpVideoSdp(sdp: string): string {
  if (!sdp || !sdp.includes('m=video')) return sdp;

  const lineEnding = sdp.includes('\r\n') ? '\r\n' : '\n';
  const lines = sdp.split(/\r?\n/);

  const videoStart = lines.findIndex((l) => l.startsWith('m=video '));
  if (videoStart === -1) return sdp;

  let videoEnd = lines.length;
  for (let i = videoStart + 1; i < lines.length; i++) {
    if (lines[i].startsWith('m=')) {
      videoEnd = i;
      break;
    }
  }

  const videoSection = lines.slice(videoStart, videoEnd);

  // Map payload type -> codec name & rtx associated pt
  const ptCodecMap = new Map<string, string>();
  const rtxAptMap = new Map<string, string>();
  for (const line of videoSection) {
    const rtpmapMatch = /^a=rtpmap:(\d+)\s+([^/\s]+)/i.exec(line);
    if (rtpmapMatch) {
      ptCodecMap.set(rtpmapMatch[1], rtpmapMatch[2].toUpperCase());
    }
    const fmtpAptMatch = /^a=fmtp:(\d+)\s+.*\bapt=(\d+)/i.exec(line);
    if (fmtpAptMatch) {
      rtxAptMap.set(fmtpAptMatch[1], fmtpAptMatch[2]);
    }
  }

  const mLineParts = videoSection[0].split(' ');
  if (mLineParts.length > 3) {
    const header = mLineParts.slice(0, 3);
    const pts = mLineParts.slice(3);

    const h264Pts = new Set(
      pts.filter((pt) => ptCodecMap.get(pt) === 'H264')
    );
    const vp8Pts = new Set(
      pts.filter((pt) => ptCodecMap.get(pt) === 'VP8')
    );

    if (h264Pts.size > 0 || vp8Pts.size > 0) {
      const rankPt = (pt: string): number => {
        const codec = ptCodecMap.get(pt);
        if (codec === 'H264') return 0;
        if (codec === 'RTX' && h264Pts.has(rtxAptMap.get(pt) ?? '')) return 1;
        if (codec === 'VP8') return 2;
        if (codec === 'RTX' && vp8Pts.has(rtxAptMap.get(pt) ?? '')) return 3;
        return 4;
      };
      const sortedPts = [...pts].sort((a, b) => rankPt(a) - rankPt(b));
      videoSection[0] = [...header, ...sortedPts].join(' ');
    }
  }

  // Ensure `b=AS:2000` is present in the video media section
  const existingBAsIndex = videoSection.findIndex((l) => /^b=AS:/i.test(l));
  if (existingBAsIndex !== -1) {
    videoSection[existingBAsIndex] = 'b=AS:2000';
  } else {
    const cIndex = videoSection.findIndex((l) => l.startsWith('c=IN '));
    const insertAt = cIndex !== -1 ? cIndex + 1 : 1;
    videoSection.splice(insertAt, 0, 'b=AS:2000');
  }

  // Append x-google-min-bitrate=800;x-google-start-bitrate=1500 to H264/VP8 fmtp lines
  const targetPts = new Set<string>();
  ptCodecMap.forEach((codec, pt) => {
    if (codec === 'H264' || codec === 'VP8') {
      targetPts.add(pt);
    }
  });

  const tunedSection: string[] = [];
  const fmtpHandledPts = new Set<string>();

  for (const line of videoSection) {
    const fmtpMatch = /^a=fmtp:(\d+)\s+(.*)$/i.exec(line);
    if (fmtpMatch && targetPts.has(fmtpMatch[1])) {
      const pt = fmtpMatch[1];
      fmtpHandledPts.add(pt);
      let params = fmtpMatch[2].trim();
      if (!/x-google-min-bitrate=/i.test(params)) {
        params = `${params};x-google-min-bitrate=800`;
      }
      if (!/x-google-start-bitrate=/i.test(params)) {
        params = `${params};x-google-start-bitrate=1500`;
      }
      tunedSection.push(`a=fmtp:${pt} ${params}`);
    } else {
      tunedSection.push(line);
    }
  }

  // For target codecs without an existing a=fmtp line (e.g., VP8), insert one after their rtpmap
  const finalVideoSection: string[] = [];
  for (const line of tunedSection) {
    finalVideoSection.push(line);
    const rtpmapMatch = /^a=rtpmap:(\d+)\s+/i.exec(line);
    if (rtpmapMatch && targetPts.has(rtpmapMatch[1]) && !fmtpHandledPts.has(rtpmapMatch[1])) {
      const pt = rtpmapMatch[1];
      fmtpHandledPts.add(pt);
      finalVideoSection.push(
        `a=fmtp:${pt} x-google-min-bitrate=800;x-google-start-bitrate=1500`
      );
    }
  }

  return [
    ...lines.slice(0, videoStart),
    ...finalVideoSection,
    ...lines.slice(videoEnd),
  ].join(lineEnding);
}

async function applyLowLatencyVideoSenderParams(
  sender: RTCRtpSender | null | undefined
): Promise<void> {
  if (!sender) return;
  try {
    if (sender.track && sender.track.kind === 'video' && 'contentHint' in sender.track) {
      sender.track.contentHint = 'detail';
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
    params.degradationPreference = 'balanced';
    await sender.setParameters(params);
  } catch {
    try {
      const fallback = sender.getParameters();
      if (!fallback.encodings || fallback.encodings.length === 0) {
        fallback.encodings = [{}];
      }
      fallback.encodings[0].maxBitrate = MAX_VIDEO_BITRATE_BPS;
      fallback.degradationPreference = 'balanced';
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

function readStoredLayout(): VideoLayoutMode {
  try {
    const val = localStorage.getItem(STORAGE_LAYOUT_KEY);
    if (val === 'pip' || val === 'split') return val;
  } catch {
    // ignore storage errors
  }
  return 'pip';
}

function readStoredManualHostIp(): string {
  try {
    const val = localStorage.getItem(STORAGE_MANUAL_HOST_IP_KEY);
    if (val && val.trim().length > 0) return val.trim();
  } catch {
    // ignore storage errors
  }
  return '';
}

async function resolveDeviceLocalIp(timeoutMs = 1100): Promise<string | null> {
  try {
    const nativeIp = window.AndroidNetwork?.getLocalIp?.()?.trim() ?? '';
    if (nativeIp && isPrivateLanIpv4(nativeIp)) {
      return nativeIp;
    }
  } catch {
    // ignore native bridge read error
  }
  return detectLocalIP(timeoutMs);
}

function parseDiscoveredHostPayload(raw: string | null | undefined): { ip: string; port: number } | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const obj = JSON.parse(trimmed) as { role?: string; ip?: string; port?: number };
    if (obj.role && obj.role !== 'HOST') return null;
    const ip = typeof obj.ip === 'string' ? obj.ip.trim() : '';
    const port =
      typeof obj.port === 'number' && Number.isInteger(obj.port) && obj.port > 0
        ? obj.port
        : DEFAULT_SIGNALING_PORT;
    if (ip && isPrivateLanIpv4(ip)) {
      return { ip, port };
    }
  } catch {
    // ignore invalid JSON
  }
  return null;
}

function createPeerId(): string {
  return `vc421-${Math.random().toString(36).slice(2, 8)}`;
}

export interface LinkStats {
  width: number | null;
  height: number | null;
  fps: number | null;
  latencyMs: number | null;
}

export interface UseTacticalVidcommResult {
  /** Control mode: 'auto' | forced 'host' | forced 'client' */
  roleMode: RoleControlMode;
  /** Manually saved Command Post IP (e.g. `10.35.123.211`) */
  manualHostIp: string;
  /** Automatically negotiated or forced station mode: 'scanning' | 'host' | 'client' */
  autoRole: AutoRole;
  /** Resolved station role ('host' | 'client') */
  role: CabinRole;
  /** Active WebSocket URL (`ws://127.0.0.1:8080` in host mode, `ws://<peer>` in client mode) */
  activeWsUrl: string;
  /** Detected private IPv4 address of THIS device */
  localIp: string | null;
  /** Remote peer's reported LAN IPv4 address if available */
  peerLocalIp: string | null;
  /** True while `detectLocalIP()` is running */
  isDetectingIp: boolean;
  /** True while fast 1.5s subnet scan is running */
  isScanningSubnet: boolean;
  /** Current subnet scan progress */
  scanProgress: ScanProgress | null;
  /** True during explicit/Wi-Fi cycle reset */
  isRefreshing: boolean;
  /** Most recently connected LAN Peer IP:port */
  discoveredHost: string | null;
  /** True when network appears offline */
  isNetworkOffline: boolean;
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
  /** Force COMMAND POST (HOST) mode connected to ws://127.0.0.1:8080 */
  forceCommandPostHost: () => void;
  /** Force CABIN FDC (CLIENT) mode — halts AUTO-HOST and never falls back to 127.0.0.1 */
  forceCabinFdcClient: (optionalIp?: string) => void;
  /** Save Command Post IP to localStorage, connect ws://<IP>:8080, and immediately send createOffer() */
  connectToManualHost: (rawIpInput: string) => boolean;
  /** Return to Zero-Touch Auto-Negotiation mode */
  resetToAutoMode: () => void;
  /** Restarts current mode connection immediately */
  refreshConnection: () => Promise<void>;
  disconnectCall: () => void;
  wakeLockActive: boolean;
  wakeLockSupported: boolean;
  localCandidates: string[];
  iceState: RTCIceConnectionState;
}

export function useTacticalVidcomm(): UseTacticalVidcommResult {
  const [roleMode, setRoleModeState] = useState<RoleControlMode>('idle');
  const [manualHostIp, setManualHostIpState] = useState<string>(readStoredManualHostIp);
  const [autoRole, setAutoRoleState] = useState<AutoRole>('idle');
  const [layoutMode, setLayoutModeState] = useState<VideoLayoutMode>(readStoredLayout);

  const [localIp, setLocalIp] = useState<string | null>(() => {
    try {
      const nativeIp = window.AndroidNetwork?.getLocalIp?.()?.trim() ?? '';
      return nativeIp && isPrivateLanIpv4(nativeIp) ? nativeIp : null;
    } catch {
      return null;
    }
  });
  const [peerLocalIp, setPeerLocalIp] = useState<string | null>(null);
  const [isDetectingIp, setIsDetectingIp] = useState<boolean>(false);
  const [isScanningSubnet, setIsScanningSubnet] = useState<boolean>(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [discoveredHost, setDiscoveredHost] = useState<string | null>(null);
  const [isNetworkOffline, setIsNetworkOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );

  const [linkStatus, setLinkStatus] = useState<LinkStatus>('scanning');
  const [wsConnected, setWsConnected] = useState(false);
  const [connectedSince, setConnectedSince] = useState<number | null>(null);
  const [iceState, setIceState] = useState<RTCIceConnectionState>('new');
  const [localCandidates, setLocalCandidates] = useState<string[]>([]);
  const [linkStats, setLinkStats] = useState<LinkStats>({
    width: null,
    height: null,
    fps: null,
    latencyMs: null,
  });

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
  const roleModeRef = useRef<RoleControlMode>(roleMode);
  const manualHostIpRef = useRef<string>(manualHostIp);
  const forceImmediateOfferRef = useRef<boolean>(false);
  const autoRoleRef = useRef<AutoRole>(autoRole);
  const localIpRef = useRef<string | null>(null);
  const peerLocalIpRef = useRef<string | null>(null);
  const peerIdRemoteRef = useRef<string | null>(null);
  const peerMessageSeenRef = useRef<boolean>(false);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteVideoElRef = useRef<HTMLVideoElement | null>(null);
  const audioUnlockedByUserRef = useRef<boolean>(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const autoHealTimerRef = useRef<number | null>(null);
  const presenceTimerRef = useRef<number | null>(null);
  const hostBackoffScanTimerRef = useRef<number | null>(null);
  const wifiDebounceTimerRef = useRef<number | null>(null);
  const cycleEpochRef = useRef<number>(0);
  const intentionalCloseSetRef = useRef<WeakSet<RTCPeerConnection>>(new WeakSet());

  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const linkStatusRef = useRef<LinkStatus>(linkStatus);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const isMicMutedRef = useRef<boolean>(false);
  const isCamOffRef = useRef<boolean>(false);
  const facingModeRef = useRef<FacingMode>('user');
  const cameraLockRef = useRef<Promise<MediaStream | null>>(Promise.resolve(null));
  const offeringRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);

  const [cycleNonce, setCycleNonce] = useState(0);

  const setAutoRole = useCallback((next: AutoRole) => {
    autoRoleRef.current = next;
    if (mountedRef.current) {
      setAutoRoleState(next);
    }
  }, []);

  const persistRoleMode = useCallback((next: RoleControlMode) => {
    roleModeRef.current = next;
    if (mountedRef.current) {
      setRoleModeState(next);
    }
    try {
      localStorage.setItem(STORAGE_ROLE_MODE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const persistManualHostIp = useCallback((nextIp: string) => {
    const trimmed = nextIp.trim();
    manualHostIpRef.current = trimmed;
    if (mountedRef.current) {
      setManualHostIpState(trimmed);
    }
    try {
      if (trimmed) {
        localStorage.setItem(STORAGE_MANUAL_HOST_IP_KEY, trimmed);
      } else {
        localStorage.removeItem(STORAGE_MANUAL_HOST_IP_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    linkStatusRef.current = linkStatus;
  }, [linkStatus]);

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

  const clearAutoHealTimer = useCallback(() => {
    if (autoHealTimerRef.current !== null) {
      window.clearTimeout(autoHealTimerRef.current);
      autoHealTimerRef.current = null;
    }
  }, []);

  const clearAllConnectionTimers = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (presenceTimerRef.current !== null) {
      window.clearInterval(presenceTimerRef.current);
      presenceTimerRef.current = null;
    }
    if (hostBackoffScanTimerRef.current !== null) {
      window.clearInterval(hostBackoffScanTimerRef.current);
      hostBackoffScanTimerRef.current = null;
    }
    clearAutoHealTimer();
  }, [clearAutoHealTimer]);

  const closeActiveWebSocket = useCallback(() => {
    if (scanAbortRef.current) {
      scanAbortRef.current.abort();
      scanAbortRef.current = null;
    }
    clearAllConnectionTimers();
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
    peerMessageSeenRef.current = false;
    peerIdRemoteRef.current = null;
    peerLocalIpRef.current = null;
    if (mountedRef.current) {
      setPeerLocalIp(null);
      setWsConnected(false);
      setIsScanningSubnet(false);
      setScanProgress(null);
    }
  }, [clearAllConnectionTimers]);

  const closePeerConnection = useCallback((resetRemote = true) => {
    pendingIceRef.current = [];
    offeringRef.current = false;
    const pc = pcRef.current;
    if (pc) {
      intentionalCloseSetRef.current.add(pc);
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
    if (mountedRef.current) {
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
    }
  }, []);

  const defaultRoleForMode = (mode: RoleControlMode): AutoRole =>
    mode === 'host' ? 'host' : mode === 'client' ? 'client' : 'idle';

  /**
   * Triggers a fresh connection cycle within < 1 second (150ms debounce)
   * after tearing down any stale PeerConnection & WebSocket.
   */
  const triggerFastAutoConnectCycle = useCallback(
    (delayMs = WIFI_RECONNECT_DEBOUNCE_MS) => {
      if (wifiDebounceTimerRef.current !== null) {
        window.clearTimeout(wifiDebounceTimerRef.current);
      }
      wifiDebounceTimerRef.current = window.setTimeout(() => {
        wifiDebounceTimerRef.current = null;
        if (!mountedRef.current) return;
        closePeerConnection(true);
        closeActiveWebSocket();
        setDiscoveredHost(null);
        setLocalCandidates([]);
        setAutoRole(defaultRoleForMode(roleModeRef.current));
        setLinkStatus('scanning');
        setCycleNonce((n) => n + 1);
      }, delayMs);
    },
    [closeActiveWebSocket, closePeerConnection, setAutoRole]
  );

  /**
   * Schedules silent 1-second auto-healing when ICE / WebRTC fails, disconnects, or closes.
   */
  const scheduleAutoHeal = useCallback(
    (delayMs = AUTO_HEAL_DELAY_MS) => {
      if (!mountedRef.current || autoHealTimerRef.current !== null) return;
      autoHealTimerRef.current = window.setTimeout(() => {
        autoHealTimerRef.current = null;
        if (!mountedRef.current) return;
        closePeerConnection(true);
        closeActiveWebSocket();
        setDiscoveredHost(null);
        setLocalCandidates([]);
        setAutoRole(defaultRoleForMode(roleModeRef.current));
        setLinkStatus('scanning');
        setCycleNonce((n) => n + 1);
      }, delayMs);
    },
    [closeActiveWebSocket, closePeerConnection, setAutoRole]
  );

  const sendSignal = useCallback((msg: SignalingMessage) => {
    const resolvedRole: CabinRole =
      roleModeRef.current === 'host'
        ? 'host'
        : roleModeRef.current === 'client'
          ? 'client'
          : autoRoleRef.current === 'host'
            ? 'host'
            : 'client';
    const payload = JSON.stringify({
      ...msg,
      role: resolvedRole,
      forcedRole: roleModeRef.current,
      peerId: peerIdRef.current,
      localIp: localIpRef.current ?? undefined,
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

  const setLayoutMode = useCallback((nextLayout: VideoLayoutMode) => {
    setLayoutModeState(nextLayout);
    try {
      localStorage.setItem(STORAGE_LAYOUT_KEY, nextLayout);
    } catch {
      // ignore storage errors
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
          newVideo.contentHint = 'detail';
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
        videoTrack.contentHint = 'detail';
      }
      const videoSender = pc.addTrack(videoTrack, stream);
      void applyLowLatencyVideoSenderParams(videoSender);
    } else {
      pc.addTransceiver('video', { direction: 'sendrecv' });
    }
    preferHardwareVideoCodecs(pc);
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
        applyLowLatencyReceiverHints(event.receiver);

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

        const activeStream =
          eventStream &&
          incoming.getTracks().every((t) => eventStream.getTracks().some((et) => et.id === t.id))
            ? eventStream
            : new MediaStream(incoming.getTracks());

        remoteStreamRef.current = activeStream;
        setRemoteStream(activeStream);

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
        if (intentionalCloseSetRef.current.has(pc) || pcRef.current !== pc) return;

        const iState = pc.iceConnectionState;
        const cState = pc.connectionState;
        setIceState(iState);

        if (iState === 'connected' || iState === 'completed' || cState === 'connected') {
          clearAutoHealTimer();
          offeringRef.current = false;
          setLinkStatus('active');
          setConnectedSince((prev) => prev ?? Date.now());
          pc.getReceivers().forEach(applyLowLatencyReceiverHints);
          void applyBitrateCapToAllVideoSenders(pc);
        } else if (iState === 'checking' || cState === 'connecting') {
          clearAutoHealTimer();
          setLinkStatus('negotiating');
        } else if (
          iState === 'disconnected' ||
          iState === 'failed' ||
          iState === 'closed' ||
          cState === 'failed' ||
          cState === 'disconnected' ||
          cState === 'closed'
        ) {
          offeringRef.current = false;
          remoteStreamRef.current = null;
          setRemoteStream(null);
          setConnectedSince(null);
          setIsSwapped(false);
          setLinkStatus('scanning');
          // 1-second silent auto-healing back into Step A -> Step B/C
          scheduleAutoHeal(AUTO_HEAL_DELAY_MS);
        }
      };

      pc.oniceconnectionstatechange = syncConnectionState;
      pc.onconnectionstatechange = syncConnectionState;

      return pc;
    },
    [
      attachLocalTracksToPeer,
      clearAutoHealTimer,
      closePeerConnection,
      forcePlayRemoteVideo,
      scheduleAutoHeal,
      sendSignal,
    ]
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
        pcRef.current.iceConnectionState === 'connected' ||
        pcRef.current.signalingState === 'have-local-offer')
    ) {
      return;
    }

    offeringRef.current = true;
    try {
      setLinkStatus('negotiating');
      setLocalCandidates([]);
      if (!localStreamRef.current) {
        await Promise.race([cameraLockRef.current.catch(() => null), sleep(1200)]);
      }
      const pc = createPeerConnection(true);
      preferHardwareVideoCodecs(pc);
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      const tunedOffer: RTCSessionDescriptionInit = {
        ...offer,
        sdp: offer.sdp ? tuneSharpVideoSdp(offer.sdp) : offer.sdp,
      };
      try {
        await pc.setLocalDescription(tunedOffer);
      } catch {
        await pc.setLocalDescription(offer);
      }
      await applyBitrateCapToAllVideoSenders(pc);
      sendSignal({ type: 'offer', sdp: pc.localDescription ?? tunedOffer });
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

      peerMessageSeenRef.current = true;
      if (msg.peerId) {
        peerIdRemoteRef.current = msg.peerId;
      }
      if (msg.localIp && isPrivateLanIpv4(msg.localIp)) {
        peerLocalIpRef.current = msg.localIp;
        setPeerLocalIp(msg.localIp);
      }

      if (msg.type === 'ping') {
        sendSignal({ type: 'pong' });
        return;
      }

      if (msg.type === 'peer-left') {
        closePeerConnection(true);
        setLinkStatus(
          wsRef.current?.readyState === WebSocket.OPEN ? 'signaling-connected' : 'scanning'
        );
        scheduleAutoHeal(AUTO_HEAL_DELAY_MS);
        return;
      }

      const alreadyLive =
        linkStatusRef.current === 'active' &&
        (pcRef.current?.connectionState === 'connected' ||
          pcRef.current?.iceConnectionState === 'connected');

      if (msg.type === 'peer_online') {
        if (alreadyLive) return;
        if (roleModeRef.current === 'client') {
          const pc = pcRef.current;
          const state = pc?.signalingState;
          if (state === 'have-local-offer' && pc?.localDescription) {
            sendSignal({ type: 'offer', sdp: pc.localDescription });
          } else if (!state || state === 'closed' || state === 'stable') {
            await initiateAutoOffer();
          }
        } else if (roleModeRef.current === 'host') {
          sendSignal({ type: 'peer-ready' });
        }
        return;
      }

      // Forced-role & Deterministic IPv4 Anti-Glare Tie-Breaker:
      // 1) If peer is a CLIENT connecting to HOST, Client sends createOffer() and Host waits.
      // 2) If local device is CLIENT, Client initiates createOffer().
      // 3) Otherwise, higher local IP (or peerId fallback) creates the Offer.
      if (msg.type === 'register' || msg.type === 'peer-ready') {
        if (alreadyLive) return;

        const remoteIp = msg.localIp ?? peerLocalIpRef.current;
        const remotePeerId = msg.peerId ?? peerIdRemoteRef.current ?? '';

        let iAmOfferer: boolean;
        if (roleModeRef.current === 'client') {
          iAmOfferer = true;
        } else if (msg.forcedRole === 'client') {
          iAmOfferer = false;
        } else if (roleModeRef.current === 'host' && msg.forcedRole === 'host') {
          iAmOfferer = shouldInitiateOffer(
            localIpRef.current,
            remoteIp,
            peerIdRef.current,
            remotePeerId
          );
        } else {
          iAmOfferer = shouldInitiateOffer(
            localIpRef.current,
            remoteIp,
            peerIdRef.current,
            remotePeerId
          );
        }

        if (iAmOfferer) {
          const pc = pcRef.current;
          const state = pc?.signalingState;
          if (state === 'have-local-offer' && pc?.localDescription) {
            sendSignal({ type: 'offer', sdp: pc.localDescription });
          } else if (!state || state === 'closed' || state === 'stable') {
            await initiateAutoOffer();
          }
        } else if (msg.type === 'register') {
          sendSignal({ type: 'peer-ready' });
        }
        return;
      }

      if (msg.type === 'offer' && msg.sdp) {
        try {
          const existingPc = pcRef.current;
          const remoteIp = msg.localIp ?? peerLocalIpRef.current;
          const remotePeerId = msg.peerId ?? peerIdRemoteRef.current ?? '';
          const iAmImpolite =
            roleModeRef.current === 'host' && msg.forcedRole === 'client'
              ? false
              : roleModeRef.current === 'client' && msg.forcedRole !== 'client'
                ? true
                : shouldInitiateOffer(
                    localIpRef.current,
                    remoteIp,
                    peerIdRef.current,
                    remotePeerId
                  );

          // Glare resolution if both sides somehow started an Offer in flight
          if (existingPc && existingPc.signalingState === 'have-local-offer') {
            if (iAmImpolite) {
              return;
            }
          }

          clearAutoHealTimer();
          setLinkStatus('negotiating');
          setLocalCandidates([]);
          if (!localStreamRef.current) {
            await Promise.race([cameraLockRef.current.catch(() => null), sleep(1200)]);
          }

          let pc = existingPc;
          if (pc && pc.signalingState === 'have-local-offer') {
            // Polite lower-IP peer rolls back local offer to accept higher-IP offer cleanly
            await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
          } else {
            pc = createPeerConnection(false);
          }

          offeringRef.current = false;
          const tunedRemoteOffer: RTCSessionDescriptionInit = {
            ...msg.sdp,
            sdp: msg.sdp.sdp ? tuneSharpVideoSdp(msg.sdp.sdp) : msg.sdp.sdp,
          };
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(tunedRemoteOffer));
          } catch {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          }
          await syncTracksToPeerConnection(localStreamRef.current, true);
          for (const tr of pc.getTransceivers()) {
            if (tr.direction === 'recvonly') tr.direction = 'sendrecv';
          }
          preferHardwareVideoCodecs(pc);
          await flushPendingIce(pc);
          const answer = await pc.createAnswer();
          const tunedAnswer: RTCSessionDescriptionInit = {
            ...answer,
            sdp: answer.sdp ? tuneSharpVideoSdp(answer.sdp) : answer.sdp,
          };
          try {
            await pc.setLocalDescription(tunedAnswer);
          } catch {
            await pc.setLocalDescription(answer);
          }
          await applyBitrateCapToAllVideoSenders(pc);
          sendSignal({ type: 'answer', sdp: pc.localDescription ?? tunedAnswer });
        } catch {
          closePeerConnection(true);
          scheduleAutoHeal(AUTO_HEAL_DELAY_MS);
        }
        return;
      }

      if (msg.type === 'answer' && msg.sdp) {
        const pc = pcRef.current;
        if (!pc || pc.signalingState !== 'have-local-offer') return;
        try {
          const tunedRemoteAnswer: RTCSessionDescriptionInit = {
            ...msg.sdp,
            sdp: msg.sdp.sdp ? tuneSharpVideoSdp(msg.sdp.sdp) : msg.sdp.sdp,
          };
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(tunedRemoteAnswer));
          } catch {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          }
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
      clearAutoHealTimer,
      closePeerConnection,
      createPeerConnection,
      flushPendingIce,
      initiateAutoOffer,
      scheduleAutoHeal,
      sendSignal,
      syncTracksToPeerConnection,
    ]
  );

  /**
   * Real-Time Wi-Fi & Local IP Change Watcher:
   * - `window` `online` / `offline` events
   * - `navigator.connection` `change` event
   * - Capacitor `Network.addListener('networkStatusChange', ...)`
   * - Lightweight 2-second WebRTC `detectLocalIP()` polling loop
   * Immediately closes stale WebRTC/WebSocket and restarts the auto-negotiate cycle in < 1s.
   */
  useEffect(() => {
    let cancelled = false;
    let pollInFlight = false;
    let capListenerHandle: CapacitorPluginListenerHandle | null = null;

    const handleDetectedIpTransition = (nextIp: string | null, reason: 'poll' | 'event') => {
      if (cancelled) return;
      const prevIp = localIpRef.current;
      const validNext = nextIp && isPrivateLanIpv4(nextIp) ? nextIp : null;

      if (validNext && validNext !== prevIp) {
        // Wi-Fi enabled or connected to a new hotspot/subnet -> restart < 1s!
        localIpRef.current = validNext;
        setLocalIp(validNext);
        setIsDetectingIp(false);
        setIsNetworkOffline(false);
        triggerFastAutoConnectCycle(WIFI_RECONNECT_DEBOUNCE_MS);
        return;
      }

      if (!validNext && prevIp) {
        // Lost LAN IP (Wi-Fi turned off / disconnected) -> tear down hanging links immediately
        localIpRef.current = null;
        setLocalIp(null);
        closePeerConnection(true);
        closeActiveWebSocket();
        setDiscoveredHost(null);
        setAutoRole(defaultRoleForMode(roleModeRef.current));
        setLinkStatus('scanning');
        return;
      }

      if (reason === 'event' && validNext && linkStatusRef.current !== 'active') {
        triggerFastAutoConnectCycle(WIFI_RECONNECT_DEBOUNCE_MS);
      }
    };

    const probeIpOnce = async (reason: 'poll' | 'event') => {
      if (cancelled || pollInFlight) return;
      pollInFlight = true;
      try {
        if (!localIpRef.current && mountedRef.current) {
          setIsDetectingIp(true);
        }
        const ip = await resolveDeviceLocalIp(1100);
        if (!cancelled) {
          setIsDetectingIp(false);
          handleDetectedIpTransition(ip, reason);
        }
      } finally {
        pollInFlight = false;
      }
    };

    const onNetworkOnline = () => {
      if (cancelled) return;
      setIsNetworkOffline(false);
      void probeIpOnce('event');
    };

    const onNetworkOffline = () => {
      if (cancelled) return;
      setIsNetworkOffline(true);
      localIpRef.current = null;
      setLocalIp(null);
      closePeerConnection(true);
      closeActiveWebSocket();
      setDiscoveredHost(null);
      setAutoRole(defaultRoleForMode(roleModeRef.current));
      setLinkStatus('scanning');
    };

    const onConnectionChange = () => {
      if (cancelled) return;
      void probeIpOnce('event');
    };

    // 1. Initial immediate probe
    void probeIpOnce('poll');

    // 2. Window online/offline + Navigator connection listeners
    window.addEventListener('online', onNetworkOnline);
    window.addEventListener('offline', onNetworkOffline);
    const navConn = (navigator as NetworkAwareNavigator).connection;
    navConn?.addEventListener?.('change', onConnectionChange);

    // 3. Capacitor Network plugin listener (native Android Wi-Fi / Hotspot state events)
    const capNetwork = window.Capacitor?.Plugins?.Network;
    if (capNetwork?.addListener) {
      Promise.resolve(
        capNetwork.addListener('networkStatusChange', (status) => {
          if (cancelled) return;
          if (status?.connected === false) {
            onNetworkOffline();
          } else {
            onNetworkOnline();
          }
        })
      )
        .then((handle) => {
          if (cancelled) {
            void handle?.remove?.();
          } else {
            capListenerHandle = handle ?? null;
          }
        })
        .catch(() => {
          // ignore if Capacitor Network plugin not present in pure web build
        });
    }

    // 4. Lightweight 2-second polling loop watching local IP changes
    const pollId = window.setInterval(() => {
      void probeIpOnce('poll');
    }, IP_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(pollId);
      window.removeEventListener('online', onNetworkOnline);
      window.removeEventListener('offline', onNetworkOffline);
      navConn?.removeEventListener?.('change', onConnectionChange);
      if (wifiDebounceTimerRef.current !== null) {
        window.clearTimeout(wifiDebounceTimerRef.current);
        wifiDebounceTimerRef.current = null;
      }
      if (capListenerHandle?.remove) {
        void capListenerHandle.remove();
      }
    };
  }, [closeActiveWebSocket, closePeerConnection, setAutoRole, triggerFastAutoConnectCycle]);

  // Re-probe IP immediately once camera/mic permission is granted (unmasks mDNS `.local` on Android WebView)
  useEffect(() => {
    if (localStream && localStream.getTracks().length > 0 && !localIpRef.current) {
      void resolveDeviceLocalIp(1200).then((ip) => {
        if (mountedRef.current && ip && ip !== localIpRef.current) {
          localIpRef.current = ip;
          setLocalIp(ip);
          setIsDetectingIp(false);
          triggerFastAutoConnectCycle(WIFI_RECONNECT_DEBOUNCE_MS);
        }
      });
    }
  }, [localStream, triggerFastAutoConnectCycle]);

  /**
   * Serialized Single-Owner Local Camera Starter (`startLocalCamera`).
   * Stops ALL previous tracks and waits 300ms before calling `getUserMedia`
   * so Android Camera2 HAL never stays locked.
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
                  width: { ideal: 960, max: 1280 },
                  height: { ideal: 540, max: 720 },
                  frameRate: { ideal: 25, max: 30 },
                },
                audio: lowLatencyAudio,
              }),
              CAMERA_ACQUIRE_TIMEOUT_MS,
              'getUserMedia(sharp-540p)'
            );
          }
          if (mode === 'facing') {
            return await withTimeout(
              navigator.mediaDevices.getUserMedia({
                video: {
                  facingMode: requestedFacing,
                  width: { ideal: 960, max: 1280 },
                  height: { ideal: 540, max: 720 },
                  frameRate: { ideal: 25, max: 30 },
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
              t.contentHint = 'detail';
            }
          });
          fresh.getAudioTracks().forEach((t) => {
            t.enabled = !isMicMutedRef.current;
          });

          facingModeRef.current = requestedFacing;
          setFacingMode(requestedFacing);
          localStreamRef.current = fresh;
          setLocalStream(fresh);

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
   * Simplified UDP Broadcast + WebSocket Signaling Engine:
   * - `idle`: Standby screen shows the 2 big buttons (`COMMAND POST (HOST)` / `CABIN FDC (CLIENT)`).
   * - `host`: Starts native UDP Broadcast on `255.255.255.255:8888` every 1s + connects `ws://127.0.0.1:8080`.
   * - `client`: Starts native UDP Listener on port `8888` (or optional emergency IP) -> immediately connects
   *             to `ws://<host_ip>:8080` and fires `createOffer()`.
   */
  useEffect(() => {
    const epoch = ++cycleEpochRef.current;
    let disposed = false;
    let udpPollTimer: number | null = null;

    const isStale = () => disposed || epoch !== cycleEpochRef.current;

    const cleanupUdpBridgeListeners = () => {
      if (udpPollTimer !== null) {
        window.clearInterval(udpPollTimer);
        udpPollTimer = null;
      }
      window.onUdpHostDiscovered = undefined;
    };

    if (roleMode === 'idle') {
      try {
        window.AndroidNetwork?.stopDiscovery?.();
      } catch {
        // ignore native call errors
      }
      setAutoRole('idle');
      setWsConnected(false);
      setIsScanningSubnet(false);
      setScanProgress(null);
      setLinkStatus('scanning');
      return () => {
        disposed = true;
        cleanupUdpBridgeListeners();
        clearAllConnectionTimers();
      };
    }

    const startPresenceHeartbeat = () => {
      if (presenceTimerRef.current !== null) {
        window.clearInterval(presenceTimerRef.current);
      }
      presenceTimerRef.current = window.setInterval(() => {
        if (isStale()) return;
        if (linkStatusRef.current === 'signaling-connected') {
          sendSignal({
            type: autoRoleRef.current === 'client' ? 'peer-ready' : 'register',
          });
        }
      }, PRESENCE_INTERVAL_MS);
    };

    const nativeBridge = window.__CAPACITOR_VIDCOMM_BRIDGE__;
    if (nativeBridge) {
      setAutoRole(roleMode === 'client' ? 'client' : 'host');
      setWsConnected(true);
      setIsScanningSubnet(false);
      setScanProgress(null);
      setLinkStatus((prev) => (prev === 'active' ? 'active' : 'signaling-connected'));
      const unsubscribe = nativeBridge.subscribe((payload) => {
        void handleIncomingSignal(payload);
      });
      sendSignal({ type: 'register' });
      startPresenceHeartbeat();
      return () => {
        disposed = true;
        cleanupUdpBridgeListeners();
        clearAllConnectionTimers();
        unsubscribe();
      };
    }

    const attachLiveSocket = (
      ws: WebSocket,
      connectedAddress: string,
      resolvedRole: CabinRole,
      onDropped: () => void
    ) => {
      if (isStale()) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        return;
      }

      wsRef.current = ws;
      peerMessageSeenRef.current = false;
      setAutoRole(resolvedRole);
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
        // Silent; onclose handles clean recovery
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
        if (!isStale()) {
          if (linkStatusRef.current !== 'active') {
            setLinkStatus('scanning');
          }
          onDropped();
        }
      };

      sendSignal({ type: 'register' });
      if (resolvedRole === 'client') {
        sendSignal({ type: 'peer-ready' });
        void initiateAutoOffer();
      }
      startPresenceHeartbeat();
    };

    const enterHostMode = () => {
      if (isStale()) return;

      setAutoRole('host');
      setIsScanningSubnet(false);
      setScanProgress(null);

      try {
        window.AndroidNetwork?.startHostBroadcast?.();
      } catch {
        // ignore outside Capacitor APK
      }

      const connectHostLocal = () => {
        if (isStale() || roleModeRef.current !== 'host') return;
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
          const ws = new WebSocket(`ws://${HOST_LOCAL_ADDRESS}`);
          wsRef.current = ws;

          ws.onopen = () => {
            attachLiveSocket(ws, HOST_LOCAL_ADDRESS, 'host', () => {
              if (!isStale() && roleModeRef.current === 'host') {
                reconnectTimerRef.current = window.setTimeout(connectHostLocal, HOST_WS_RETRY_MS);
              }
            });
          };
          ws.onerror = () => {
            // Silent; onclose retries cleanly
          };
          ws.onclose = () => {
            if (wsRef.current === ws) wsRef.current = null;
            setWsConnected(false);
            if (!isStale() && roleModeRef.current === 'host') {
              reconnectTimerRef.current = window.setTimeout(connectHostLocal, HOST_WS_RETRY_MS);
            }
          };
        } catch {
          setWsConnected(false);
          if (!isStale() && roleModeRef.current === 'host') {
            reconnectTimerRef.current = window.setTimeout(connectHostLocal, HOST_WS_RETRY_MS);
          }
        }
      };

      connectHostLocal();
    };

    const connectClientToTarget = (targetAddr: string) => {
      if (isStale() || roleModeRef.current !== 'client') return;

      setDiscoveredHost(targetAddr);
      setIsScanningSubnet(false);
      setScanProgress(null);

      if (isMixedContentBlockedWs(targetAddr)) {
        setWsConnected(false);
        return;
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

      try {
        const ws = new WebSocket(`ws://${targetAddr}`);
        wsRef.current = ws;

        ws.onopen = () => {
          forceImmediateOfferRef.current = false;
          attachLiveSocket(ws, targetAddr, 'client', () => {
            if (!isStale() && roleModeRef.current === 'client') {
              reconnectTimerRef.current = window.setTimeout(
                () => connectClientToTarget(targetAddr),
                MANUAL_CLIENT_WS_RETRY_MS
              );
            }
          });
        };

        ws.onerror = () => {
          // Silent; onclose handles retry
        };

        ws.onclose = () => {
          if (wsRef.current === ws) wsRef.current = null;
          setWsConnected(false);
          if (!isStale() && roleModeRef.current === 'client') {
            reconnectTimerRef.current = window.setTimeout(
              () => connectClientToTarget(targetAddr),
              MANUAL_CLIENT_WS_RETRY_MS
            );
          }
        };
      } catch {
        setWsConnected(false);
        if (!isStale() && roleModeRef.current === 'client') {
          reconnectTimerRef.current = window.setTimeout(
            () => connectClientToTarget(targetAddr),
            MANUAL_CLIENT_WS_RETRY_MS
          );
        }
      }
    };

    const enterClientDiscoveryMode = async () => {
      if (isStale()) return;

      setAutoRole('client');
      setLinkStatus((prev) => (prev === 'active' ? 'active' : 'scanning'));

      // Emergency manual IP override (explicitly entered in Settings -> Mode Darurat)
      const rawTarget = manualHostIpRef.current;
      if (forceImmediateOfferRef.current && isValidManualTargetHost(rawTarget)) {
        const norm = normalizeHostPort(rawTarget, DEFAULT_SIGNALING_PORT);
        if (norm) {
          connectClientToTarget(norm.address);
          return;
        }
      }

      let activeClientTarget: string | null = null;
      const handleFoundHost = (ip: string, port = DEFAULT_SIGNALING_PORT) => {
        if (isStale() || roleModeRef.current !== 'client') return;
        const norm = normalizeHostPort(`${ip}:${port}`, DEFAULT_SIGNALING_PORT);
        if (!norm || !isPrivateLanIpv4(norm.host)) return;
        if (localIpRef.current && norm.host === localIpRef.current) return;
        if (activeClientTarget === norm.address && wsRef.current) return;

        activeClientTarget = norm.address;
        if (udpPollTimer !== null) {
          window.clearInterval(udpPollTimer);
          udpPollTimer = null;
        }
        persistManualHostIp(norm.port === DEFAULT_SIGNALING_PORT ? norm.host : norm.address);
        connectClientToTarget(norm.address);
      };

      const hasNativeAndroidNetwork = Boolean(window.AndroidNetwork?.startClientDiscovery);

      if (hasNativeAndroidNetwork) {
        setIsScanningSubnet(true);
        window.onUdpHostDiscovered = (ip, port) => {
          handleFoundHost(ip, port);
        };

        try {
          window.AndroidNetwork?.startClientDiscovery?.();
        } catch {
          // ignore
        }

        const immediate = parseDiscoveredHostPayload(window.AndroidNetwork?.getDiscoveredHost?.());
        if (immediate) {
          handleFoundHost(immediate.ip, immediate.port);
          return;
        }

        udpPollTimer = window.setInterval(() => {
          if (isStale() || activeClientTarget) return;
          const polled = parseDiscoveredHostPayload(window.AndroidNetwork?.getDiscoveredHost?.());
          if (polled) {
            handleFoundHost(polled.ip, polled.port);
          }
        }, 350);
        return;
      }

      // Web browser fallback (when running outside Capacitor Android APK)
      if (isValidManualTargetHost(rawTarget)) {
        const norm = normalizeHostPort(rawTarget, DEFAULT_SIGNALING_PORT);
        if (norm) {
          connectClientToTarget(norm.address);
          return;
        }
      }

      let activeIp = localIpRef.current;
      if (!activeIp) {
        activeIp = await resolveDeviceLocalIp(1000);
        if (isStale()) return;
        if (activeIp) {
          localIpRef.current = activeIp;
          setLocalIp(activeIp);
          setIsDetectingIp(false);
        }
      }

      if (activeIp && !isMixedContentBlockedWs('192.168.1.10:8080')) {
        const controller = new AbortController();
        scanAbortRef.current = controller;
        setIsScanningSubnet(true);

        const hit = await fastScanActiveSubnet({
          localIp: activeIp,
          port: DEFAULT_SIGNALING_PORT,
          signal: controller.signal,
          totalBudgetMs: FAST_SCAN_BUDGET_MS,
          probeTimeoutMs: FAST_SUBNET_PROBE_TIMEOUT_MS,
          batchSize: FAST_SUBNET_BATCH_SIZE,
          onProgress: (progress) => {
            if (!isStale() && !controller.signal.aborted) {
              setScanProgress(progress);
            }
          },
        });

        if (isStale() || controller.signal.aborted) {
          hit?.ws.close();
          return;
        }

        if (hit) {
          attachLiveSocket(hit.ws, hit.address, 'client', () => {
            if (!isStale()) scheduleAutoHeal(AUTO_HEAL_DELAY_MS);
          });
          return;
        }
      }

      setIsScanningSubnet(false);
    };

    if (roleMode === 'host') {
      enterHostMode();
    } else if (roleMode === 'client') {
      void enterClientDiscoveryMode();
    }

    return () => {
      disposed = true;
      cleanupUdpBridgeListeners();
      clearAllConnectionTimers();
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
  }, [
    cycleNonce,
    roleMode,
    clearAllConnectionTimers,
    handleIncomingSignal,
    initiateAutoOffer,
    persistManualHostIp,
    scheduleAutoHeal,
    sendSignal,
    setAutoRole,
  ]);

  useEffect(() => {
    return () => {
      closePeerConnection(true);
      closeActiveWebSocket();
    };
  }, [closeActiveWebSocket, closePeerConnection]);

  // Sample real WebRTC inbound resolution, FPS, and candidate-pair RTT latency while linked
  useEffect(() => {
    if (linkStatus !== 'active') {
      const settings = localStreamRef.current?.getVideoTracks()[0]?.getSettings?.();
      setLinkStats({
        width:
          typeof settings?.width === 'number' && settings.width > 0
            ? Math.round(settings.width)
            : null,
        height:
          typeof settings?.height === 'number' && settings.height > 0
            ? Math.round(settings.height)
            : null,
        fps:
          typeof settings?.frameRate === 'number' && settings.frameRate > 0
            ? Math.round(settings.frameRate)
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
        let width: number | null = null;
        let height: number | null = null;
        let fps: number | null = null;
        let latencyMs: number | null = null;

        stats.forEach((report) => {
          if (report.type === 'inbound-rtp' && report.kind === 'video') {
            if (typeof report.frameWidth === 'number' && report.frameWidth > 0) {
              width = Math.round(report.frameWidth);
            }
            if (typeof report.frameHeight === 'number' && report.frameHeight > 0) {
              height = Math.round(report.frameHeight);
            }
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

        // Immediate fallback to decoded HTMLVideoElement dimensions if inbound-rtp hasn't emitted yet
        if ((!width || !height) && remoteVideoElRef.current) {
          const vw = remoteVideoElRef.current.videoWidth;
          const vh = remoteVideoElRef.current.videoHeight;
          if (vw > 0 && vh > 0) {
            width = vw;
            height = vh;
          }
        }

        if (!cancelled) {
          setLinkStats({ width, height, fps, latencyMs });
        }
      } catch {
        // ignore transient stats error
      }
    };

    void sample();
    const id = window.setInterval(() => void sample(), 1500);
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

  const forceCommandPostHost = useCallback(() => {
    sendSignal({ type: 'peer-left' });
    forceImmediateOfferRef.current = false;
    persistRoleMode('host');
    closePeerConnection(true);
    closeActiveWebSocket();
    setDiscoveredHost(HOST_LOCAL_ADDRESS);
    setLocalCandidates([]);
    setAutoRole('host');
    setLinkStatus('scanning');
    setCycleNonce((n) => n + 1);
  }, [closeActiveWebSocket, closePeerConnection, persistRoleMode, sendSignal, setAutoRole]);

  const forceCabinFdcClient = useCallback(
    (optionalIp?: string) => {
      sendSignal({ type: 'peer-left' });
      forceImmediateOfferRef.current = false;
      persistRoleMode('client');
      if (optionalIp && isValidManualTargetHost(optionalIp)) {
        const norm = normalizeHostPort(optionalIp, DEFAULT_SIGNALING_PORT);
        if (norm) {
          persistManualHostIp(norm.port === DEFAULT_SIGNALING_PORT ? norm.host : norm.address);
        }
      }
      closePeerConnection(true);
      closeActiveWebSocket();
      setDiscoveredHost(null);
      setLocalCandidates([]);
      setAutoRole('client');
      setLinkStatus('scanning');
      setCycleNonce((n) => n + 1);
    },
    [
      closeActiveWebSocket,
      closePeerConnection,
      persistManualHostIp,
      persistRoleMode,
      sendSignal,
      setAutoRole,
    ]
  );

  const connectToManualHost = useCallback(
    (rawIpInput: string): boolean => {
      if (!isValidManualTargetHost(rawIpInput)) {
        return false;
      }
      const norm = normalizeHostPort(rawIpInput, DEFAULT_SIGNALING_PORT);
      if (!norm) return false;

      const storedHost = norm.port === DEFAULT_SIGNALING_PORT ? norm.host : norm.address;
      sendSignal({ type: 'peer-left' });
      persistRoleMode('client');
      persistManualHostIp(storedHost);
      forceImmediateOfferRef.current = true;
      closePeerConnection(true);
      closeActiveWebSocket();
      setDiscoveredHost(norm.address);
      setLocalCandidates([]);
      setAutoRole('client');
      setLinkStatus('scanning');
      setCycleNonce((n) => n + 1);
      return true;
    },
    [
      closeActiveWebSocket,
      closePeerConnection,
      persistManualHostIp,
      persistRoleMode,
      sendSignal,
      setAutoRole,
    ]
  );

  const resetToAutoMode = useCallback(() => {
    sendSignal({ type: 'peer-left' });
    forceImmediateOfferRef.current = false;
    try {
      window.AndroidNetwork?.stopDiscovery?.();
    } catch {
      // ignore
    }
    persistRoleMode('idle');
    closePeerConnection(true);
    closeActiveWebSocket();
    setDiscoveredHost(null);
    setLocalCandidates([]);
    setAutoRole('idle');
    setLinkStatus('scanning');
    setCycleNonce((n) => n + 1);
  }, [closeActiveWebSocket, closePeerConnection, persistRoleMode, sendSignal, setAutoRole]);

  const refreshConnection = useCallback(async () => {
    const startedAt = Date.now();
    setIsRefreshing(true);
    setIsScanningSubnet(roleModeRef.current === 'client');
    setScanProgress(null);

    sendSignal({ type: 'peer-left' });
    closePeerConnection(true);
    closeActiveWebSocket();
    setDiscoveredHost(null);
    setLocalCandidates([]);
    setAutoRole(defaultRoleForMode(roleModeRef.current));
    setLinkStatus('scanning');

    const freshIp = await resolveDeviceLocalIp(1200);
    if (mountedRef.current) {
      localIpRef.current = freshIp;
      setLocalIp(freshIp);
      setIsDetectingIp(false);
    }

    const elapsed = Date.now() - startedAt;
    if (elapsed < 450) {
      await sleep(450 - elapsed);
    }

    if (mountedRef.current) {
      setCycleNonce((n) => n + 1);
      setIsRefreshing(false);
    }
  }, [closeActiveWebSocket, closePeerConnection, sendSignal, setAutoRole]);

  const disconnectCall = useCallback(() => {
    sendSignal({ type: 'peer-left' });
    try {
      window.AndroidNetwork?.stopDiscovery?.();
    } catch {
      // ignore
    }
    closePeerConnection(true);
    closeActiveWebSocket();
    setDiscoveredHost(null);
    setAutoRole(defaultRoleForMode(roleModeRef.current));
    setLinkStatus('scanning');
    setCycleNonce((n) => n + 1);
  }, [closeActiveWebSocket, closePeerConnection, sendSignal, setAutoRole]);

  const role: CabinRole =
    roleMode === 'host'
      ? 'host'
      : roleMode === 'client'
        ? 'client'
        : autoRole === 'host'
          ? 'host'
          : 'client';

  const manualClientNorm = isValidManualTargetHost(manualHostIp)
    ? normalizeHostPort(manualHostIp, DEFAULT_SIGNALING_PORT)
    : null;

  const activeWsUrl =
    roleMode === 'idle'
      ? 'Menunggu pilih mode (HOST / CLIENT)'
      : role === 'host'
        ? `ws://${HOST_LOCAL_ADDRESS}`
        : discoveredHost
          ? `ws://${discoveredHost}`
          : manualClientNorm
            ? `ws://${manualClientNorm.address}`
            : 'Mendengar UDP Broadcast :8888...';

  return {
    roleMode,
    manualHostIp,
    autoRole,
    role,
    activeWsUrl,
    localIp,
    peerLocalIp,
    isDetectingIp,
    isScanningSubnet,
    scanProgress,
    isRefreshing,
    discoveredHost,
    isNetworkOffline,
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
    forceCommandPostHost,
    forceCabinFdcClient,
    connectToManualHost,
    resetToAutoMode,
    refreshConnection,
    disconnectCall,
    wakeLockActive,
    wakeLockSupported,
    localCandidates,
    iceState,
  };
}
