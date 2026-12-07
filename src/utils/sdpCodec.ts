import { deflateRaw, inflateRaw } from 'pako';

export interface PairingPacket {
  type: 'offer' | 'answer';
  sdp: string;
}

const PREFIX_OFFER = 'VC421:O:';
const PREFIX_ANSWER = 'VC421:A:';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (padded.length % 4)) % 4;
  const base64 = padded + '='.repeat(padLength);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Keeps only pure local LAN Host ICE candidates (strips srflx/relay and redundant
 * TCP host candidates when at least one UDP host candidate is present) so QR codes
 * remain less dense and faster for Android tablet cameras to decode offline.
 */
function compactSdp(rawSdp: string): string {
  const lines = rawSdp
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const hasUdpHost = lines.some(
    (line) =>
      line.startsWith('a=candidate:') &&
      line.includes(' typ host') &&
      /\s(udp|UDP)\s/.test(line)
  );

  const filtered = lines.filter((line) => {
    if (line.startsWith('a=candidate:')) {
      if (!line.includes(' typ host')) return false;
      if (hasUdpHost && /\s(tcp|TCP)\s/.test(line)) return false;
    }
    return true;
  });

  return filtered.join('\r\n') + '\r\n';
}

/**
 * Compresses an RTCSessionDescription into a compact QR-safe pairing token.
 */
export function encodePairingPacket(desc: RTCSessionDescriptionInit): string {
  if (!desc.sdp || (desc.type !== 'offer' && desc.type !== 'answer')) {
    throw new Error('SDP tidak valid untuk dikodekan.');
  }
  const normalized = compactSdp(desc.sdp);
  const utf8 = new TextEncoder().encode(normalized);
  const compressed = deflateRaw(utf8, { level: 9 });
  const encoded = toBase64Url(compressed);
  const prefix = desc.type === 'offer' ? PREFIX_OFFER : PREFIX_ANSWER;
  return `${prefix}${encoded}`;
}

/**
 * Decodes a compact VC421 pairing token (or raw JSON SDP fallback) back to RTCSessionDescriptionInit.
 */
export function decodePairingPacket(rawInput: string): PairingPacket {
  const cleaned = rawInput.trim().replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('Kode pairing kosong.');
  }

  if (cleaned.startsWith(PREFIX_OFFER) || cleaned.startsWith(PREFIX_ANSWER)) {
    const type = cleaned.startsWith(PREFIX_OFFER) ? 'offer' : 'answer';
    const body = cleaned.slice(PREFIX_OFFER.length);
    try {
      const compressed = fromBase64Url(body);
      const inflated = inflateRaw(compressed);
      const sdp = new TextDecoder().decode(inflated);
      if (!sdp.startsWith('v=0')) {
        throw new Error('Struktur SDP rusak.');
      }
      return { type, sdp };
    } catch {
      throw new Error(
        'Kode SDP tidak valid atau terpotong. Scan ulang QR atau salin kode lengkap.'
      );
    }
  }

  // Fallback for raw JSON SDP pasted from external tools
  try {
    const parsed = JSON.parse(rawInput.trim()) as Partial<PairingPacket>;
    if ((parsed.type === 'offer' || parsed.type === 'answer') && typeof parsed.sdp === 'string') {
      return { type: parsed.type, sdp: parsed.sdp };
    }
  } catch {
    // ignore JSON parse failure
  }

  throw new Error('Format kode tidak dikenali. Harus diawali VC421:O: atau VC421:A:.');
}

/**
 * Extracts local LAN host candidate addresses (IPv4 / mDNS) from an SDP string.
 */
export function extractHostCandidates(sdp: string): string[] {
  const ipv4: string[] = [];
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
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(addr)) {
      ipv4.push(key);
    } else {
      other.push(key);
    }
  }
  // Prefer concrete LAN IPv4 addresses (e.g. 192.168.1.x) first
  return [...ipv4, ...other];
}
