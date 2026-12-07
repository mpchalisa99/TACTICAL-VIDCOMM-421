const LAN_192_RE = /^192\.168\.\d{1,3}\.\d{1,3}$/;
const LAN_10_RE = /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const LAN_172_RE = /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export const DEFAULT_SIGNALING_PORT = 8080;
export const SUBNET_BATCH_SIZE = 30;
export const SUBNET_PROBE_TIMEOUT_MS = 600;
export const PRIORITY_WINDOW_TIMEOUT_MS = 2000;

export interface ScanProgress {
  phase: 'priority' | 'subnet';
  subnetPrefix: string | null;
  scanned: number;
  total: number;
}

export interface DiscoveredSocket {
  /** Clean host:port string, e.g. `10.212.172.1:8080` */
  address: string;
  /** Already-open WebSocket connection ready for signaling */
  ws: WebSocket;
}

/**
 * Validates whether a string is a private RFC1918 LAN IPv4 address
 * (`192.168.x.x`, `10.x.x.x`, or `172.16.x.x–172.31.x.x`).
 * Excludes loopback, link-local, mDNS `.local`, and IPv6.
 */
export function isPrivateLanIpv4(ip: string): boolean {
  const trimmed = ip.trim();
  if (!trimmed || trimmed.includes(':') || trimmed.toLowerCase().endsWith('.local')) {
    return false;
  }
  const m = IPV4_RE.exec(trimmed);
  if (!m) return false;
  for (let i = 1; i <= 4; i++) {
    const octet = Number(m[i]);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return false;
  }
  if (trimmed === '127.0.0.1' || trimmed === '0.0.0.0' || trimmed.startsWith('169.254.')) {
    return false;
  }
  return LAN_192_RE.test(trimmed) || LAN_10_RE.test(trimmed) || LAN_172_RE.test(trimmed);
}

/**
 * Prefers typical Wi-Fi / Android Hotspot subnets first while fully supporting `10.x.x.x`.
 */
function lanPriorityRank(ip: string): number {
  if (ip.startsWith('192.168.43.')) return 0; // Android Wi-Fi Hotspot
  if (ip.startsWith('192.168.1.')) return 1; // Standard tactical AP / router
  if (ip.startsWith('192.168.137.')) return 2; // Windows Mobile Hotspot
  if (LAN_192_RE.test(ip)) return 3; // Other 192.168.x.x Wi-Fi
  if (LAN_10_RE.test(ip)) return 4; // 10.x.x.x (Pixel/Xiaomi/iOS/enterprise hotspot)
  if (LAN_172_RE.test(ip)) return 5; // 172.16–31.x.x private LAN
  return 9;
}

/**
 * Extracts the 3-octet `/24` prefix from an IPv4 address (e.g. `10.212.172.183` -> `10.212.172.`).
 */
export function getSubnetPrefix(ip: string): string | null {
  if (!isPrivateLanIpv4(ip)) return null;
  const parts = ip.trim().split('.');
  return `${parts[0]}.${parts[1]}.${parts[2]}.`;
}

/**
 * Extracts clean `host:port` and numeric port from user-provided or stored address.
 */
export function normalizeHostPort(
  rawAddress: string,
  defaultPort = DEFAULT_SIGNALING_PORT
): { address: string; host: string; port: number } | null {
  const cleaned = rawAddress
    .trim()
    .replace(/^wss?:\/\//i, '')
    .replace(/\/.*$/, '');
  if (!cleaned) return null;

  const colonIdx = cleaned.lastIndexOf(':');
  if (colonIdx > 0) {
    const host = cleaned.slice(0, colonIdx).trim();
    const portNum = Number(cleaned.slice(colonIdx + 1).trim());
    if (host && Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535) {
      return { address: `${host}:${portNum}`, host, port: portNum };
    }
  }
  return { address: `${cleaned}:${defaultPort}`, host: cleaned, port: defaultPort };
}

function extractIpv4FromCandidateString(candidateStr: string): string | null {
  if (!candidateStr.includes(' typ host')) return null;
  const parts = candidateStr.trim().split(/\s+/);
  // Format: candidate:<foundation> <component> <proto> <priority> <ip> <port> typ host ...
  const ip = parts[4];
  if (ip && isPrivateLanIpv4(ip)) return ip;
  return null;
}

/**
 * Detects the device's active local LAN IPv4 address (e.g. `10.212.172.183` or
 * `192.168.43.105`) without internet using a temporary `RTCPeerConnection({ iceServers: [] })`
 * with a dummy data channel and inspecting local `typ host` ICE candidates.
 */
export async function detectLocalIP(timeoutMs = 2000): Promise<string | null> {
  if (typeof window === 'undefined' || typeof RTCPeerConnection === 'undefined') {
    return null;
  }

  let pc: RTCPeerConnection | null = null;
  let dc: RTCDataChannel | null = null;

  try {
    pc = new RTCPeerConnection({ iceServers: [] });
    dc = pc.createDataChannel('vidcomm-ip-probe');

    const discovered = new Set<string>();

    const pickBest = (): string | null => {
      if (discovered.size === 0) return null;
      return [...discovered].sort((a, b) => lanPriorityRank(a) - lanPriorityRank(b))[0] ?? null;
    };

    const scanSdpText = (sdp?: string) => {
      if (!sdp) return;
      const re = /^a=(candidate:[^\r\n]+)/gm;
      let m: RegExpExecArray | null;
      while ((m = re.exec(sdp)) !== null) {
        const ip = extractIpv4FromCandidateString(m[1]);
        if (ip) discovered.add(ip);
      }
    };

    const result = await new Promise<string | null>((resolve) => {
      let settled = false;
      let graceTimer: number | null = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (graceTimer !== null) window.clearTimeout(graceTimer);
        window.clearTimeout(hardTimer);
        scanSdpText(pc?.localDescription?.sdp);
        resolve(pickBest());
      };

      const hardTimer = window.setTimeout(finish, timeoutMs);

      pc!.onicecandidate = (event) => {
        if (event.candidate?.candidate) {
          const ip = extractIpv4FromCandidateString(event.candidate.candidate);
          if (ip) {
            discovered.add(ip);
            // Brief grace window to let Wi-Fi interface appear alongside cellular 10.x if dual-homed
            if (graceTimer === null) {
              graceTimer = window.setTimeout(finish, 260);
            }
          }
        } else if (event.candidate === null) {
          finish();
        }
      };

      pc!.onicegatheringstatechange = () => {
        if (pc?.iceGatheringState === 'complete') {
          finish();
        }
      };

      void pc!
        .createOffer()
        .then((offer) => pc!.setLocalDescription(offer))
        .catch(() => finish());
    });

    return result;
  } catch {
    return null;
  } finally {
    try {
      dc?.close();
    } catch {
      // ignore
    }
    try {
      if (pc) {
        pc.onicecandidate = null;
        pc.onicegatheringstatechange = null;
        pc.close();
      }
    } catch {
      // ignore
    }
  }
}

/**
 * Builds the prioritized quick-connect host list tried FIRST within the initial 2s window:
 * 1. Saved IP Host from `localStorage` (if present)
 * 2. Active local subnet gateway & common host offsets (`.1`, `.98`, `.100`, `.10`)
 * 3. Standard Android/Windows Hotspot & router defaults (`192.168.43.1`, `192.168.137.1`, `192.168.1.10`, `192.168.1.1`)
 */
export function buildPriorityHostList(
  savedHostAddress: string | null,
  localIp: string | null,
  port = DEFAULT_SIGNALING_PORT
): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  const selfAddr = localIp ? `${localIp}:${port}` : null;

  const pushAddr = (raw: string | null | undefined) => {
    if (!raw) return;
    const norm = normalizeHostPort(raw, port);
    if (!norm) return;
    if (norm.host === '127.0.0.1' || norm.host === 'localhost') return;
    if (selfAddr && norm.address === selfAddr) return;
    if (seen.has(norm.address)) return;
    seen.add(norm.address);
    list.push(norm.address);
  };

  // 1. Saved Host IP (highest priority)
  pushAddr(savedHostAddress);

  // 2. Same-subnet gateway & common hotspot/host offsets (.1, .98, .100, .10)
  const prefix = localIp ? getSubnetPrefix(localIp) : null;
  if (prefix) {
    pushAddr(`${prefix}1:${port}`);
    pushAddr(`${prefix}98:${port}`);
    pushAddr(`${prefix}100:${port}`);
    pushAddr(`${prefix}10:${port}`);
  }

  // 3. Classic Android Hotspot, Windows Hotspot & default tactical AP
  pushAddr(`192.168.43.1:${port}`);
  pushAddr(`192.168.137.1:${port}`);
  pushAddr(`192.168.1.10:${port}`);
  pushAddr(`192.168.1.1:${port}`);

  return list;
}

/**
 * Generates all 254 addresses (`<prefix>1` through `<prefix>254`) for the detected `/24` subnet,
 * excluding the device's own IP and any addresses already probed in the priority phase.
 */
export function buildSubnetScanList(
  localIp: string,
  alreadyTried: ReadonlySet<string>,
  port = DEFAULT_SIGNALING_PORT
): string[] {
  const prefix = getSubnetPrefix(localIp);
  if (!prefix) return [];

  const targets: string[] = [];
  for (let hostOctet = 1; hostOctet <= 254; hostOctet++) {
    const ip = `${prefix}${hostOctet}`;
    if (ip === localIp) continue;
    const addr = `${ip}:${port}`;
    if (alreadyTried.has(addr)) continue;
    targets.push(addr);
  }
  return targets;
}

export function isMixedContentBlockedWs(address: string): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location.protocol !== 'https:') return false;
  const cleaned = address.trim().replace(/^wss?:\/\//i, '');
  if (/^wss:\/\//i.test(address.trim())) return false;
  return !/^(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(cleaned);
}

/**
 * Races a batch of `host:port` targets concurrently over WebSocket with a hard timeout.
 * Resolves with the FIRST open `{ address, ws }` and immediately aborts/closes all losing sockets.
 */
export async function probeBatchForFirstOpen(
  addresses: string[],
  timeoutMs: number,
  parentSignal: AbortSignal
): Promise<DiscoveredSocket | null> {
  if (addresses.length === 0 || parentSignal.aborted) return null;

  return new Promise<DiscoveredSocket | null>((resolve) => {
    let settled = false;
    let remaining = addresses.length;
    const sockets = new Set<WebSocket>();
    const timers: number[] = [];

    const closeAllExcept = (winner?: WebSocket) => {
      for (const t of timers) window.clearTimeout(t);
      timers.length = 0;
      for (const s of sockets) {
        if (s === winner) continue;
        try {
          s.onopen = null;
          s.onerror = null;
          s.onclose = null;
          s.onmessage = null;
          if (s.readyState === WebSocket.CONNECTING || s.readyState === WebSocket.OPEN) {
            s.close();
          }
        } catch {
          // ignore cleanup failure
        }
      }
      sockets.clear();
    };

    const finish = (found: DiscoveredSocket | null) => {
      if (settled) return;
      settled = true;
      parentSignal.removeEventListener('abort', onParentAbort);
      closeAllExcept(found?.ws);
      resolve(found);
    };

    const onParentAbort = () => finish(null);
    parentSignal.addEventListener('abort', onParentAbort, { once: true });

    const hardTimer = window.setTimeout(() => finish(null), timeoutMs + 40);
    timers.push(hardTimer);

    const markFailed = (ws?: WebSocket) => {
      if (ws) {
        try {
          ws.onopen = null;
          ws.onerror = null;
          ws.onclose = null;
          if (ws.readyState === WebSocket.CONNECTING) ws.close();
        } catch {
          // ignore
        }
        sockets.delete(ws);
      }
      remaining -= 1;
      if (remaining <= 0) {
        finish(null);
      }
    };

    for (const addr of addresses) {
      if (settled || parentSignal.aborted) break;
      if (isMixedContentBlockedWs(addr)) {
        markFailed();
        continue;
      }

      let ws: WebSocket;
      try {
        ws = new WebSocket(`ws://${addr}`);
      } catch {
        markFailed();
        continue;
      }

      sockets.add(ws);

      const perSocketTimer = window.setTimeout(() => {
        if (!settled && ws.readyState !== WebSocket.OPEN) {
          markFailed(ws);
        }
      }, timeoutMs);
      timers.push(perSocketTimer);

      ws.onopen = () => {
        window.clearTimeout(perSocketTimer);
        if (settled || parentSignal.aborted) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          return;
        }
        // Detach probe listeners before handing live socket back to signaling hook
        ws.onopen = null;
        ws.onerror = null;
        ws.onclose = null;
        finish({ address: addr, ws });
      };

      ws.onerror = () => {
        // Silent failure; onclose immediately decrements counter
      };

      ws.onclose = () => {
        window.clearTimeout(perSocketTimer);
        if (!settled) {
          markFailed(ws);
        }
      };
    }
  });
}

export interface ScanForLanHostOptions {
  savedHostAddress: string | null;
  localIp: string | null;
  port?: number;
  signal: AbortSignal;
  onProgress?: (progress: ScanProgress) => void;
}

/**
 * Two-stage Zero-Touch Client LAN Discovery:
 * - Stage 1 (≤ 2s): Fast parallel connect to saved Host IP + gateway candidates (`.1`, `.98`, `.100`, `192.168.43.1`).
 * - Stage 2: Fast Parallel Subnet Scanner over all 254 addresses (`<prefix>1..254`)
 *   in batches of 30 IPs with 600ms timeout on port `:8080`.
 * Stops immediately on first `ws.onopen` and returns the live open socket.
 */
export async function scanForLanHost({
  savedHostAddress,
  localIp,
  port = DEFAULT_SIGNALING_PORT,
  signal,
  onProgress,
}: ScanForLanHostOptions): Promise<DiscoveredSocket | null> {
  if (signal.aborted) return null;

  const subnetPrefix = localIp ? getSubnetPrefix(localIp) : null;
  const priorityTargets = buildPriorityHostList(savedHostAddress, localIp, port);

  // Stage 1: Saved IP & common gateways within 2-second window
  onProgress?.({
    phase: 'priority',
    subnetPrefix,
    scanned: 0,
    total: priorityTargets.length,
  });

  const priorityHit = await probeBatchForFirstOpen(
    priorityTargets,
    PRIORITY_WINDOW_TIMEOUT_MS - 120,
    signal
  );
  if (priorityHit || signal.aborted) {
    return priorityHit;
  }

  // Stage 2: Fast Parallel Subnet Scanner (254 IPs in batches of 30, 600ms timeout)
  if (!localIp || !subnetPrefix) {
    return null;
  }

  const triedSet = new Set(priorityTargets);
  const subnetTargets = buildSubnetScanList(localIp, triedSet, port);
  const totalCount = 254;
  let scannedCount = Math.min(
    totalCount,
    priorityTargets.filter((a) => a.startsWith(subnetPrefix)).length
  );

  for (let i = 0; i < subnetTargets.length; i += SUBNET_BATCH_SIZE) {
    if (signal.aborted) return null;
    const batch = subnetTargets.slice(i, i + SUBNET_BATCH_SIZE);

    onProgress?.({
      phase: 'subnet',
      subnetPrefix,
      scanned: scannedCount,
      total: totalCount,
    });

    const hit = await probeBatchForFirstOpen(batch, SUBNET_PROBE_TIMEOUT_MS, signal);
    if (hit || signal.aborted) {
      return hit;
    }

    scannedCount = Math.min(totalCount, scannedCount + batch.length);
  }

  onProgress?.({
    phase: 'subnet',
    subnetPrefix,
    scanned: totalCount,
    total: totalCount,
  });

  return null;
}
