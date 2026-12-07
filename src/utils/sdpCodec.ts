import LZString from 'lz-string';

export interface PairingPacket {
  type: 'offer' | 'answer';
  sdp: string;
}

const PREFIX_OFFER = 'VC421:O:';
const PREFIX_ANSWER = 'VC421:A:';

const PRIVATE_IPV4_RE =
  /^(192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})$/;
const ANY_IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

interface MediaSection {
  kind: 'session' | 'audio' | 'video' | 'other';
  lines: string[];
}

function splitSdpSections(rawSdp: string): MediaSection[] {
  const rawLines = rawSdp
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const sections: MediaSection[] = [{ kind: 'session', lines: [] }];

  for (const line of rawLines) {
    if (line.startsWith('m=')) {
      const kind = line.startsWith('m=audio ')
        ? 'audio'
        : line.startsWith('m=video ')
          ? 'video'
          : 'other';
      sections.push({ kind, lines: [line] });
    } else {
      sections[sections.length - 1].lines.push(line);
    }
  }

  return sections;
}

function filterHostCandidates(lines: string[]): string[] {
  const candidateLines = lines.filter((l) => l.startsWith('a=candidate:'));
  if (candidateLines.length === 0) return lines;

  // Keep ONLY local LAN host candidates (drop srflx / relay / prflx)
  const hostCandidates = candidateLines.filter((l) => /\styp host(\s|$)/.test(l));

  // Extract address & protocol for smart prioritization
  const parseCand = (line: string) => {
    const parts = line.split(/\s+/);
    const proto = (parts[2] || '').toLowerCase();
    const addr = parts[4] || '';
    return { line, proto, addr };
  };

  const parsed = hostCandidates.map(parseCand);

  const privateUdpIpv4 = parsed.filter(
    (c) => c.proto === 'udp' && PRIVATE_IPV4_RE.test(c.addr)
  );
  const anyUdpIpv4 = parsed.filter(
    (c) => c.proto === 'udp' && ANY_IPV4_RE.test(c.addr)
  );
  const anyUdp = parsed.filter((c) => c.proto === 'udp');

  let keptSet: Set<string>;
  if (privateUdpIpv4.length > 0) {
    // Best case: concrete 192.168.x.x / 10.x.x.x / 172.16-31.x.x UDP host candidates
    keptSet = new Set(privateUdpIpv4.slice(0, 2).map((c) => c.line));
  } else if (anyUdpIpv4.length > 0) {
    keptSet = new Set(anyUdpIpv4.slice(0, 2).map((c) => c.line));
  } else if (anyUdp.length > 0) {
    // Fallback to mDNS .local / IPv6 UDP host candidates if IPv4 masked
    keptSet = new Set(anyUdp.slice(0, 2).map((c) => c.line));
  } else {
    keptSet = new Set(hostCandidates.slice(0, 2));
  }

  return lines.filter((line) => {
    if (!line.startsWith('a=candidate:')) return true;
    return keptSet.has(line);
  });
}

function slimMediaSection(section: MediaSection): string[] {
  if (section.kind !== 'audio' && section.kind !== 'video') {
    return section.lines;
  }

  const linesWithFilteredIce = filterHostCandidates(section.lines);
  const mLine = linesWithFilteredIce[0];
  const mParts = mLine.split(/\s+/);
  if (mParts.length < 4) return linesWithFilteredIce;

  const originalPts = mParts.slice(3);
  const rtpmap = new Map<string, string>();
  const fmtp = new Map<string, string>();

  for (const line of linesWithFilteredIce) {
    const rtpMatch = /^a=rtpmap:(\d+)\s+([^\s]+)/i.exec(line);
    if (rtpMatch) {
      rtpmap.set(rtpMatch[1], rtpMatch[2].toLowerCase());
    }
    const fmtpMatch = /^a=fmtp:(\d+)\s+(.+)$/i.exec(line);
    if (fmtpMatch) {
      fmtp.set(fmtpMatch[1], fmtpMatch[2].toLowerCase());
    }
  }

  const keptPts: string[] = [];

  if (section.kind === 'audio') {
    // Prefer primary Opus 48kHz stereo; fallback to PCMU/PCMA or first payload
    const opusPt = originalPts.find((pt) => rtpmap.get(pt)?.startsWith('opus/'));
    if (opusPt) keptPts.push(opusPt);
    if (keptPts.length === 0) {
      const pcmu = originalPts.find(
        (pt) => rtpmap.get(pt)?.startsWith('pcmu/') || rtpmap.get(pt)?.startsWith('pcma/')
      );
      if (pcmu) keptPts.push(pcmu);
    }
    if (keptPts.length === 0 && originalPts[0]) {
      keptPts.push(originalPts[0]);
    }
  } else if (section.kind === 'video') {
    // Keep 1 primary video codec (VP8 is universal across Android/Chrome/Safari/Firefox;
    // falls back to constrained-baseline H264 if VP8 isn't present) to make QR modules large & crisp.
    const vp8Pt = originalPts.find((pt) => rtpmap.get(pt)?.startsWith('vp8/'));
    if (vp8Pt) {
      keptPts.push(vp8Pt);
    } else {
      const h264Pts = originalPts.filter((pt) => rtpmap.get(pt)?.startsWith('h264/'));
      const h264Baseline =
        h264Pts.find((pt) => {
          const params = fmtp.get(pt) || '';
          return params.includes('42e01f') && params.includes('packetization-mode=1');
        }) ??
        h264Pts.find((pt) => (fmtp.get(pt) || '').includes('packetization-mode=1')) ??
        h264Pts[0];
      if (h264Baseline) keptPts.push(h264Baseline);
    }

    if (keptPts.length === 0 && originalPts[0]) {
      keptPts.push(originalPts[0]);
    }
  }

  const keptPtSet = new Set(keptPts);

  // Identify secondary RTX SSRCs from `a=ssrc-group:FID <primary> <rtx>` so removing RTX
  // leaves a strictly valid JSEP SDP without orphaned RTX SSRC lines.
  const droppedSsrcs = new Set<string>();
  for (const line of linesWithFilteredIce) {
    const fidMatch = /^a=ssrc-group:FID\s+(\d+)\s+(\d+)/i.exec(line);
    if (fidMatch) {
      droppedSsrcs.add(fidMatch[2]);
    }
  }

  const rebuiltMLine = `${mParts[0]} ${mParts[1]} ${mParts[2]} ${keptPts.join(' ')}`;
  const output: string[] = [rebuiltMLine];

  // Keep only strictly essential RTP header extensions (mid + orientation) for compact QR
  const keepExtmap = (line: string): boolean => {
    return line.includes('sdes:mid') || line.includes('video-orientation');
  };

  for (let i = 1; i < linesWithFilteredIce.length; i++) {
    let line = linesWithFilteredIce[i];

    // Strip optional candidate tail metadata (generation/network-id/network-cost)
    if (line.startsWith('a=candidate:')) {
      line = line
        .replace(/\s+generation\s+\d+/g, '')
        .replace(/\s+network-id\s+\d+/g, '')
        .replace(/\s+network-cost\s+\d+/g, '');
      output.push(line);
      continue;
    }

    // Drop RTX FID group since RTX codecs are stripped
    if (line.startsWith('a=ssrc-group:FID ')) {
      continue;
    }

    // Drop orphaned RTX SSRC lines and redundant legacy mslabel/label duplicates
    const ssrcMatch = /^a=ssrc:(\d+)\s+([^\s:]+)/.exec(line);
    if (ssrcMatch) {
      if (droppedSsrcs.has(ssrcMatch[1])) continue;
      if (ssrcMatch[2] === 'mslabel' || ssrcMatch[2] === 'label') continue;
    }

    // Filter payload-specific attribute lines
    const ptAttrMatch = /^a=(rtpmap|fmtp|rtcp-fb):(\d+)(\s|$)/.exec(line);
    if (ptAttrMatch) {
      const attrName = ptAttrMatch[1];
      const pt = ptAttrMatch[2];
      if (!keptPtSet.has(pt)) continue;
      // Keep only essential packet-loss recovery (nack / pli) for crisp low-latency LAN video
      if (attrName === 'rtcp-fb' && !line.includes(' nack')) {
        continue;
      }
      output.push(line);
      continue;
    }

    // Filter non-essential RTP extmaps
    if (line.startsWith('a=extmap:')) {
      if (!keepExtmap(line)) continue;
      output.push(line);
      continue;
    }

    // Drop non-essential trickle/extmap-allow-mixed lines (we wait for full ICE gathering)
    if (line === 'a=ice-options:trickle' || line === 'a=extmap-allow-mixed') {
      continue;
    }

    output.push(line);
  }

  return output;
}

/**
 * Strips non-local ICE candidates (retaining only LAN `host` / 192.168.x.x) and
 * reduces audio/video sections to primary codecs (Opus + VP8/H264) for ultra-clean QR codes.
 */
export function filterLocalSdp(rawSdp: string): string {
  const sections = splitSdpSections(rawSdp);
  const resultLines: string[] = [];

  for (const section of sections) {
    if (section.kind === 'session') {
      for (const line of section.lines) {
        if (line === 'a=extmap-allow-mixed') continue;
        resultLines.push(line);
      }
    } else {
      resultLines.push(...slimMediaSection(section));
    }
  }

  return resultLines.join('\r\n') + '\r\n';
}

// Lossless boilerplate prefix tokens (single ASCII control/rare markers replaced before LZ-String)
const SDP_TOKENS: ReadonlyArray<readonly [string, string]> = [
  ['~F', 'a=fingerprint:sha-256 '],
  ['~C', 'a=candidate:'],
  ['~U', 'a=ice-ufrag:'],
  ['~P', 'a=ice-pwd:'],
  ['~M', 'a=rtpmap:'],
  ['~R', 'a=rtcp-fb:'],
  ['~T', 'a=fmtp:'],
  ['~S', 'a=ssrc:'],
  ['~I', 'a=msid:'],
  ['~D', 'UDP/TLS/RTP/SAVPF '],
  ['~0', 'a=rtcp:9 IN IP4 0.0.0.0'],
  ['~X', 'a=rtcp-mux'],
  ['~Z', 'a=rtcp-rsize'],
  ['~B', 'a=sendrecv'],
  ['~G', 'a=setup:'],
  ['~H', ' typ host'],
  ['~E', 'a=extmap:'],
  ['~O', 'urn:3gpp:video-orientation'],
  ['~N', 'urn:ietf:params:rtp-hdrext:sdes:mid'],
  ['~W', 'a=msid-semantic: WMS '],
];

function stripFpColons(hexWithColons: string): string {
  return hexWithColons.replace(/:/g, '');
}

function restoreFpColons(compactHex: string): string {
  if (compactHex.includes(':')) return compactHex;
  return compactHex.match(/.{1,2}/g)?.join(':') ?? compactHex;
}

/**
 * Losslessly deduplicates repeated lines across bundled audio/video sections
 * (e.g. identical SHA-256 fingerprint, ice-ufrag, ice-pwd, setup) and replaces
 * verbose SDP keywords before LZ-String compression to dramatically enlarge QR modules.
 */
function packSlimSdp(slimSdp: string): string {
  const lines = slimSdp
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter(Boolean);

  const seenLineIndex = new Map<string, number>();
  const packed: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    // Deduplicate long repeated lines verbatim (e.g. fingerprint, ice-ufrag, ice-pwd, candidate)
    const prevIdx = seenLineIndex.get(line);
    if (prevIdx !== undefined && line.length >= 10) {
      packed.push(`=${prevIdx.toString(36)}`);
      continue;
    }
    seenLineIndex.set(line, i);

    // Strip colons inside SHA-256 fingerprint hex (saves 31 bytes of entropy)
    if (line.startsWith('a=fingerprint:sha-256 ')) {
      line = 'a=fingerprint:sha-256 ' + stripFpColons(line.slice('a=fingerprint:sha-256 '.length));
    }

    for (const [tok, full] of SDP_TOKENS) {
      if (line.includes(full)) {
        line = line.split(full).join(tok);
      }
    }
    packed.push(line);
  }

  return `!${packed.join('\n')}`;
}

function unpackSlimSdp(packedPayload: string): string {
  if (!packedPayload.startsWith('!')) {
    return packedPayload.endsWith('\r\n')
      ? packedPayload
      : packedPayload.replace(/\r?\n/g, '\r\n') + '\r\n';
  }

  const rawLines = packedPayload.slice(1).split('\n');
  const restored: string[] = [];

  for (const item of rawLines) {
    if (item.startsWith('=')) {
      const refIdx = parseInt(item.slice(1), 36);
      const refLine = restored[refIdx];
      if (!refLine) {
        throw new Error('Referensi baris SDP rusak.');
      }
      restored.push(refLine);
      continue;
    }

    let line = item;
    for (const [tok, full] of SDP_TOKENS) {
      if (line.includes(tok)) {
        line = line.split(tok).join(full);
      }
    }

    if (line.startsWith('a=fingerprint:sha-256 ')) {
      line =
        'a=fingerprint:sha-256 ' +
        restoreFpColons(line.slice('a=fingerprint:sha-256 '.length));
    }

    restored.push(line);
  }

  return restored.join('\r\n') + '\r\n';
}

/**
 * Compresses an RTCSessionDescriptionInit into a compact URI/QR-safe string
 * using local LAN SDP filtering + lossless line deduplication + LZString.compressToEncodedURIComponent.
 */
export function compressSDP(sdpObject: RTCSessionDescriptionInit): string {
  if (!sdpObject?.sdp || (sdpObject.type !== 'offer' && sdpObject.type !== 'answer')) {
    throw new Error('SDP tidak valid untuk dikompresi.');
  }
  const slimmed = filterLocalSdp(sdpObject.sdp);
  const packed = packSlimSdp(slimmed);
  const compressed = LZString.compressToEncodedURIComponent(packed);
  const prefix = sdpObject.type === 'offer' ? PREFIX_OFFER : PREFIX_ANSWER;
  return `${prefix}${compressed}`;
}

/**
 * Decompresses a VC421 LZ-String pairing token (or raw JSON SDP fallback)
 * back into a valid RTCSessionDescriptionInit packet.
 */
export function decompressSDP(rawInput: string): PairingPacket {
  const cleaned = rawInput.trim().replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('Kode SDP kosong.');
  }

  if (cleaned.startsWith(PREFIX_OFFER) || cleaned.startsWith(PREFIX_ANSWER)) {
    const type = cleaned.startsWith(PREFIX_OFFER) ? 'offer' : 'answer';
    const body = cleaned.slice(PREFIX_OFFER.length);
    const inflated = LZString.decompressFromEncodedURIComponent(body);
    if (inflated) {
      const sdp = inflated.startsWith('!') ? unpackSlimSdp(inflated) : inflated;
      if (sdp.startsWith('v=0')) {
        return { type, sdp };
      }
    }
    throw new Error(
      'Kode SDP tidak valid atau terpotong. Scan ulang QR atau salin kode lengkap.'
    );
  }

  // Fallback for raw LZString JSON packet or plain JSON SDP
  try {
    const maybeJson = LZString.decompressFromEncodedURIComponent(cleaned);
    if (maybeJson) {
      const parsed = JSON.parse(maybeJson) as Partial<PairingPacket>;
      if ((parsed.type === 'offer' || parsed.type === 'answer') && typeof parsed.sdp === 'string') {
        return { type: parsed.type, sdp: parsed.sdp };
      }
    }
  } catch {
    // ignore
  }

  try {
    const parsed = JSON.parse(rawInput.trim()) as Partial<PairingPacket>;
    if ((parsed.type === 'offer' || parsed.type === 'answer') && typeof parsed.sdp === 'string') {
      return { type: parsed.type, sdp: parsed.sdp };
    }
  } catch {
    // ignore
  }

  throw new Error('Format kode tidak dikenali. Harus diawali VC421:O: atau VC421:A:.');
}

// Keep semantic aliases used across hook imports
export const encodePairingPacket = compressSDP;
export const decodePairingPacket = decompressSDP;

/**
 * Extracts local LAN host candidate addresses (IPv4 192.168.x.x prioritized first).
 */
export function extractHostCandidates(sdp: string): string[] {
  const privateIpv4: string[] = [];
  const otherIpv4: string[] = [];
  const other: string[] = [];
  const seen = new Set<string>();
  const regex = /^a=candidate:\S+\s+\d+\s+\S+\s+\d+\s+(\S+)\s+(\d+)\s+typ host/gm;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(sdp)) !== null) {
    const addr = match[1];
    const port = match[2];
    const key = `${addr}:${port}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (PRIVATE_IPV4_RE.test(addr)) {
      privateIpv4.push(key);
    } else if (ANY_IPV4_RE.test(addr)) {
      otherIpv4.push(key);
    } else {
      other.push(key);
    }
  }
  return [...privateIpv4, ...otherIpv4, ...other];
}
