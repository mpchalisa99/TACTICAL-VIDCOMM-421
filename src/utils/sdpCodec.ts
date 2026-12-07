export interface PairingPacket {
  type: 'offer' | 'answer';
  sdp: string;
}

export interface MinimalSdpFields {
  t: 'o' | 'a';
  u: string;
  p: string;
  f: string;
  c: string[];
}

const LAN_192_RE = /^192\.168\.\d{1,3}\.\d{1,3}$/;
const LAN_10_RE = /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const LAN_172_RE = /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/;
const IPV4_PORT_RE = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/;

function isPrivateLanIpv4(ip: string): boolean {
  if (!ip || ip.includes(':') || ip.toLowerCase().endsWith('.local')) return false;
  if (ip === '127.0.0.1' || ip === '0.0.0.0') return false;
  return LAN_192_RE.test(ip) || LAN_10_RE.test(ip) || LAN_172_RE.test(ip);
}

function ipPriorityRank(ip: string): number {
  if (LAN_192_RE.test(ip)) return 0;
  if (LAN_10_RE.test(ip)) return 1;
  if (LAN_172_RE.test(ip)) return 2;
  return 3;
}

/**
 * Extracts ONLY private LAN IPv4 UDP `host` candidates (`192.168.x.x:port`,
 * `10.x.x.x:port`, `172.16-31.x.x:port`). Strictly ignores `.local` mDNS,
 * IPv6, loopback, TCP, srflx, and relay candidates.
 */
export function extractHostCandidates(sdp: string): string[] {
  const seen = new Set<string>();
  const found: Array<{ entry: string; ip: string }> = [];
  const regex = /^a=candidate:\S+\s+\d+\s+(\S+)\s+\d+\s+(\S+)\s+(\d+)\s+typ host(?:\s|$)/gim;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(sdp)) !== null) {
    const proto = match[1].toLowerCase();
    const addr = match[2].trim();
    const port = match[3].trim();

    if (proto !== 'udp') continue;
    if (!isPrivateLanIpv4(addr)) continue;

    const portNum = Number(port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) continue;

    const entry = `${addr}:${port}`;
    if (seen.has(entry)) continue;
    seen.add(entry);
    found.push({ entry, ip: addr });
  }

  found.sort((a, b) => ipPriorityRank(a.ip) - ipPriorityRank(b.ip));
  return found.map((item) => item.entry);
}

/**
 * Detects whether the SDP only has masked `.local` mDNS candidates (e.g. before
 * camera/mic permission is granted in Chrome Android).
 */
export function hasOnlyMdnsCandidates(sdp: string): boolean {
  const ipv4 = extractHostCandidates(sdp);
  if (ipv4.length > 0) return false;
  return /^a=candidate:[^\r\n]+\.local\s+\d+\s+typ host/im.test(sdp);
}

function normalizeFingerprintHex(raw: string): string {
  const hex = raw.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
  if (hex.length !== 64) {
    throw new Error('Fingerprint SHA-256 tidak valid (harus 64 karakter hex).');
  }
  return hex;
}

function formatFingerprintColons(hex64: string): string {
  const clean = normalizeFingerprintHex(hex64);
  return clean.match(/.{2}/g)!.join(':');
}

/**
 * Checks quickly whether a scanned QR string matches the minimal pipe format
 * (`o|ufrag|pwd|fingerprint|ip:port` or `a|ufrag|pwd|fingerprint|ip:port`).
 */
export function detectMinimalSdpType(rawInput: string): 'offer' | 'answer' | null {
  const trimmed = rawInput.trim();
  if (/^o\|[^|\s]+\|[^|\s]+\|[a-fA-F0-9:]+\|/i.test(trimmed)) return 'offer';
  if (/^a\|[^|\s]+\|[^|\s]+\|[a-fA-F0-9:]+\|/i.test(trimmed)) return 'answer';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<PairingPacket>;
      if (parsed.type === 'offer' || parsed.type === 'answer') return parsed.type;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Extracts ONLY the 5 essential LAN WebRTC parameters into an ultra-short
 * pipe-delimited token (< 180 chars, typically ~115 chars) so the QR Code
 * uses huge, sparse modules readable in ~0.2 seconds:
 *
 *   t|u|p|f|c
 *   - t: 'o' (offer) | 'a' (answer)
 *   - u: a=ice-ufrag
 *   - p: a=ice-pwd
 *   - f: a=fingerprint:sha-256 (64-char hex without colons)
 *   - c: comma-separated local IPv4 host candidates (192.168.x.x:port / 10.x.x.x:port)
 */
export function packMinimalSDP(desc: RTCSessionDescriptionInit): string {
  if (!desc?.sdp || (desc.type !== 'offer' && desc.type !== 'answer')) {
    throw new Error('SDP tidak valid untuk dipadatkan.');
  }

  const t: 'o' | 'a' = desc.type === 'offer' ? 'o' : 'a';
  const uMatch = /^a=ice-ufrag:([^\r\n\s]+)/m.exec(desc.sdp);
  const pMatch = /^a=ice-pwd:([^\r\n\s]+)/m.exec(desc.sdp);
  const fMatch = /^a=fingerprint:sha-256\s+([a-fA-F0-9:]+)/m.exec(desc.sdp);

  if (!uMatch || !pMatch || !fMatch) {
    throw new Error('Field ICE ufrag/pwd atau fingerprint SHA-256 tidak ditemukan di SDP.');
  }

  const u = uMatch[1].trim();
  const p = pMatch[1].trim();
  const f = normalizeFingerprintHex(fMatch[1]);

  // Keep up to 2 local private IPv4 UDP host candidates to stay well under 180 chars
  const c = extractHostCandidates(desc.sdp).slice(0, 2);

  return `${t}|${u}|${p}|${f}|${c.join(',')}`;
}

interface CodecHint {
  audioMid: string;
  videoMid: string;
  opusPt: string;
  vp8Pt: string;
  h264Pt: string | null;
  h264Fmtp: string;
}

function readLocalCodecHint(localSdp?: string): CodecHint {
  const defaults: CodecHint = {
    audioMid: '0',
    videoMid: '1',
    opusPt: '111',
    vp8Pt: '96',
    h264Pt: '102',
    h264Fmtp: 'level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42001f',
  };
  if (!localSdp) return defaults;

  const bundleMatch = /^a=group:BUNDLE\s+(\S+)\s+(\S+)/m.exec(localSdp);
  const audioMid = bundleMatch?.[1] || defaults.audioMid;
  const videoMid = bundleMatch?.[2] || defaults.videoMid;

  const opusMatch = /^a=rtpmap:(\d+)\s+opus\/48000\/2/im.exec(localSdp);
  const vp8Match = /^a=rtpmap:(\d+)\s+VP8\/90000/im.exec(localSdp);

  // Locate a matching H264 payload type only if present in the local offer
  let h264Pt: string | null = null;
  let h264Fmtp = defaults.h264Fmtp;
  const h264Matches = [...localSdp.matchAll(/^a=rtpmap:(\d+)\s+H264\/90000/gim)];
  for (const hm of h264Matches) {
    const pt = hm[1];
    const fmtpRe = new RegExp(`^a=fmtp:${pt}\\s+([^\\r\\n]+)`, 'im');
    const fm = fmtpRe.exec(localSdp);
    const params = fm?.[1]?.trim() || '';
    if (params.includes('packetization-mode=1') && /42[0e]01f/i.test(params)) {
      h264Pt = pt;
      h264Fmtp = params;
      break;
    }
    if (!h264Pt && params.includes('packetization-mode=1')) {
      h264Pt = pt;
      h264Fmtp = params;
    }
  }

  return {
    audioMid,
    videoMid,
    opusPt: opusMatch?.[1] || defaults.opusPt,
    vp8Pt: vp8Match?.[1] || defaults.vp8Pt,
    h264Pt,
    h264Fmtp,
  };
}

/**
 * Reconstructs a valid Unified-Plan bundled WebRTC SDP (`m=audio` Opus +
 * `m=video` VP8/H264, `a=setup:actpass`/`active`, and `a=candidate` lines)
 * from a short pipe-delimited token (`o|ufrag|pwd|fingerprint|192.168.1.10:54321`).
 *
 * When unpacking an Answer (`a|...`), passing the Host's `localDescription.sdp`
 * as `localSdpHint` aligns dynamic RTP payload types automatically across all
 * Android Chrome / WebView builds.
 */
export function unpackMinimalSDP(shortStr: string, localSdpHint?: string): PairingPacket {
  const cleaned = shortStr.trim();
  if (!cleaned) {
    throw new Error('Kode pairing kosong.');
  }

  // Plain JSON SDP fallback if operator manually pastes full JSON
  if (cleaned.startsWith('{')) {
    try {
      const parsed = JSON.parse(cleaned) as Partial<PairingPacket>;
      if ((parsed.type === 'offer' || parsed.type === 'answer') && typeof parsed.sdp === 'string') {
        return { type: parsed.type, sdp: parsed.sdp };
      }
    } catch {
      // fall through to validation error
    }
  }

  const compact = cleaned.replace(/\s+/g, '');
  const parts = compact.split('|');
  if (parts.length < 5) {
    throw new Error(
      'Format kode tidak valid. Gunakan format ringkas o|ufrag|pwd|fp|ip:port atau a|...'
    );
  }

  const rawType = parts[0].toLowerCase();
  if (rawType !== 'o' && rawType !== 'a') {
    throw new Error('Tipe kode harus diawali "o|" (Offer) atau "a|" (Answer).');
  }

  const type: 'offer' | 'answer' = rawType === 'o' ? 'offer' : 'answer';
  const ufrag = parts[1];
  const pwd = parts[2];
  const fpColons = formatFingerprintColons(parts[3]);
  const rawCands = parts
    .slice(4)
    .join(',')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!ufrag || !pwd) {
    throw new Error('ICE ufrag atau ice-pwd kosong pada kode pairing.');
  }

  const validCandidates: Array<{ ip: string; port: string }> = [];
  for (const item of rawCands) {
    const m = IPV4_PORT_RE.exec(item);
    if (!m) continue;
    const ip = m[1];
    const port = m[2];
    const portNum = Number(port);
    if (portNum < 1 || portNum > 65535) continue;
    if (ip.includes(':') || ip.toLowerCase().endsWith('.local')) continue;
    validCandidates.push({ ip, port });
  }

  if (validCandidates.length === 0) {
    throw new Error(
      'Kode tidak memiliki IP LAN lokal (192.168.x.x / 10.x.x.x). Pastikan izin kamera/mikrofon aktif dan kedua perangkat tersambung ke Wi-Fi AP lokal.'
    );
  }

  const primaryIp = validCandidates[0].ip;
  const setupRole = type === 'offer' ? 'actpass' : 'active';
  const hint = type === 'answer' ? readLocalCodecHint(localSdpHint) : readLocalCodecHint();

  const candidateLines = validCandidates.map(
    (c, idx) =>
      `a=candidate:${idx + 1} 1 udp ${2122260223 - idx * 100} ${c.ip} ${c.port} typ host`
  );

  // On Answer with a localSdpHint, keep strictly codecs offered by Host at matching PT
  const includeH264 =
    type === 'offer'
      ? true
      : localSdpHint
        ? hint.h264Pt !== null && hint.h264Pt !== hint.vp8Pt
        : true;

  const videoPts =
    includeH264 && hint.h264Pt ? `${hint.vp8Pt} ${hint.h264Pt}` : hint.vp8Pt;

  const videoCodecLines = [
    `a=rtpmap:${hint.vp8Pt} VP8/90000`,
    `a=rtcp-fb:${hint.vp8Pt} nack`,
    `a=rtcp-fb:${hint.vp8Pt} nack pli`,
  ];

  if (includeH264 && hint.h264Pt) {
    videoCodecLines.push(
      `a=rtpmap:${hint.h264Pt} H264/90000`,
      `a=fmtp:${hint.h264Pt} ${hint.h264Fmtp}`,
      `a=rtcp-fb:${hint.h264Pt} nack`,
      `a=rtcp-fb:${hint.h264Pt} nack pli`
    );
  }

  const sdpLines = [
    'v=0',
    'o=- 4210000000000000001 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    `a=group:BUNDLE ${hint.audioMid} ${hint.videoMid}`,
    'a=msid-semantic: WMS *',
    // Audio Section (Opus 48kHz stereo)
    `m=audio 9 UDP/TLS/RTP/SAVPF ${hint.opusPt}`,
    `c=IN IP4 ${primaryIp}`,
    'a=rtcp:9 IN IP4 0.0.0.0',
    ...candidateLines,
    'a=end-of-candidates',
    `a=ice-ufrag:${ufrag}`,
    `a=ice-pwd:${pwd}`,
    `a=fingerprint:sha-256 ${fpColons}`,
    `a=setup:${setupRole}`,
    `a=mid:${hint.audioMid}`,
    'a=sendrecv',
    'a=rtcp-mux',
    `a=rtpmap:${hint.opusPt} opus/48000/2`,
    `a=fmtp:${hint.opusPt} minptime=10;useinbandfec=1`,
    // Video Section (VP8 + H264)
    `m=video 9 UDP/TLS/RTP/SAVPF ${videoPts}`,
    `c=IN IP4 ${primaryIp}`,
    'a=rtcp:9 IN IP4 0.0.0.0',
    ...candidateLines,
    'a=end-of-candidates',
    `a=ice-ufrag:${ufrag}`,
    `a=ice-pwd:${pwd}`,
    `a=fingerprint:sha-256 ${fpColons}`,
    `a=setup:${setupRole}`,
    `a=mid:${hint.videoMid}`,
    'a=sendrecv',
    'a=rtcp-mux',
    'a=rtcp-rsize',
    ...videoCodecLines,
  ];

  return {
    type,
    sdp: `${sdpLines.join('\r\n')}\r\n`,
  };
}

export function parseMinimalSdpFields(shortStr: string): MinimalSdpFields | null {
  const parts = shortStr.trim().replace(/\s+/g, '').split('|');
  if (parts.length < 5) return null;
  const t = parts[0].toLowerCase();
  if (t !== 'o' && t !== 'a') return null;
  return {
    t,
    u: parts[1],
    p: parts[2],
    f: parts[3],
    c: parts
      .slice(4)
      .join(',')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
}
