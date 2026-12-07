import React, { useState } from 'react';
import { Shield, Wifi, WifiOff, Zap } from 'lucide-react';
import type { LinkStatus } from '../hooks/useTacticalVidcomm';

interface TacticalHeaderProps {
  linkStatus: LinkStatus;
  hostDisplay: string;
  wibTime: string;
  batteryLevel: number;
  batteryCharging: boolean;
  isBrowserOnline: boolean;
}

interface EmblemImageProps {
  sources: string[];
  alt: string;
  fallbackLabel: string;
}

const EmblemImage: React.FC<EmblemImageProps> = ({ sources, alt, fallbackLabel }) => {
  const [srcIndex, setSrcIndex] = useState(0);

  if (srcIndex >= sources.length) {
    return (
      <div
        className="w-[46px] h-[46px] sm:w-[54px] sm:h-[54px] shrink-0 rounded-full border border-amber-400/60 bg-slate-900/90 flex flex-col items-center justify-center text-amber-300"
        aria-label={alt}
      >
        <Shield className="w-5 h-5" />
        <span className="text-[8px] font-mono font-semibold leading-none mt-0.5">
          {fallbackLabel}
        </span>
      </div>
    );
  }

  return (
    <img
      src={sources[srcIndex]}
      alt={alt}
      width={54}
      height={54}
      loading="eager"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setSrcIndex((prev) => prev + 1)}
      className="w-[46px] h-[46px] sm:w-[54px] sm:h-[54px] object-contain shrink-0 drop-shadow-[0_2px_6px_rgba(0,0,0,0.92)] select-none"
    />
  );
};

export const MiniBatteryIcon: React.FC<{
  level: number;
  charging: boolean;
  segmented?: boolean;
}> = ({ level, charging, segmented = false }) => {
  const bars = Math.max(1, Math.min(4, Math.ceil(level / 25)));
  const fillColor = level <= 20 ? '#f87171' : '#5fd36f';

  return (
    <span
      className="inline-flex items-center gap-0.5 shrink-0"
      title={`Baterai: ${level}%${charging ? ' (Mengisi)' : ''}`}
      aria-label={`Baterai ${level} persen`}
    >
      <svg width="24" height="12" viewBox="0 0 24 12" className="block">
        <rect
          x="0.75"
          y="1"
          width="19.5"
          height="10"
          rx="1.5"
          fill="rgba(5,15,9,0.85)"
          stroke={fillColor}
          strokeWidth="1.2"
        />
        <rect x="21" y="3.6" width="2.2" height="4.8" rx="0.6" fill={fillColor} />
        {segmented ? (
          [0, 1, 2, 3].map((idx) => (
            <rect
              key={idx}
              x={2.6 + idx * 4.1}
              y="2.7"
              width="3.2"
              height="6.6"
              rx="0.4"
              fill={idx < bars ? fillColor : 'rgba(95,211,111,0.16)'}
            />
          ))
        ) : (
          <rect
            x="2.5"
            y="2.7"
            width={Math.max(2, (16 * Math.min(100, Math.max(0, level))) / 100)}
            height="6.6"
            rx="0.5"
            fill={fillColor}
          />
        )}
      </svg>
      {charging && <Zap className="w-2.5 h-2.5 text-amber-300 fill-amber-300" aria-hidden="true" />}
    </span>
  );
};

export const TacticalHeader: React.FC<TacticalHeaderProps> = ({
  linkStatus,
  hostDisplay,
  wibTime,
  batteryLevel,
  batteryCharging,
  isBrowserOnline,
}) => {
  const hostIpOnly = hostDisplay.split(':')[0] || hostDisplay;
  const isActive = linkStatus === 'active';
  const isReady = linkStatus === 'signaling-connected';
  const isNegotiating = linkStatus === 'negotiating';
  const isManual = linkStatus === 'manual-pairing';

  const statusText = isActive
    ? `LINK ACTIVE • LAN P2P (HOST: ${hostIpOnly})`
    : isNegotiating
      ? `HANDSHAKE SDP • LAN P2P (HOST: ${hostIpOnly})`
      : isReady
        ? `SIGNALING READY • LAN P2P (HOST: ${hostIpOnly})`
        : isManual
          ? `DIRECT QR READY • OFFLINE LAN (HOST: ${hostIpOnly})`
          : `SCANNING ${hostDisplay} • QR SIAGA`;

  const dotClass = isActive
    ? 'bg-emerald-400 shadow-[0_0_10px_rgba(74,222,128,0.95)]'
    : isReady
      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(74,222,128,0.75)]'
      : 'bg-amber-400 shadow-[0_0_9px_rgba(251,191,36,0.9)]';

  const statusTextClass = isActive || isReady ? 'text-[#5ee872]' : 'text-amber-300';

  return (
    <header className="shrink-0 z-30 pt-safe w-full select-none">
      {/* Row 1: Olive Woodland Camo Command Title Bar */}
      <div className="tactical-camo-header border-b border-emerald-500/35 px-3 sm:px-5 py-1.5 sm:py-2 flex items-center justify-between gap-2.5 sm:gap-5">
        {/* KIRI ATAS: Logo Bulat Swa Bhuwana Paksa */}
        <EmblemImage
          sources={[
            './logo-tniau.png',
            '/logo-tniau.png',
            './assets/aistudio/swabhuwanapaksa_954409ac.jpg',
          ]}
          alt="Logo Swa Bhuwana Paksa TNI AU"
          fallbackLabel="AU"
        />

        {/* TENGAH: Judul Stencil/Condensed Emas-Putih & Subjudul */}
        <div className="flex flex-col items-center justify-center text-center min-w-0 flex-1">
          <h1 className="font-display font-bold uppercase tracking-[0.045em] text-[22px] sm:text-[31px] lg:text-[36px] leading-[0.98] tactical-title-gold whitespace-nowrap truncate max-w-full">
            TACTICAL-VIDCOMM 421
          </h1>
          <p className="mt-0.5 sm:mt-1 font-display font-medium uppercase tracking-[0.11em] text-[10px] sm:text-[13px] lg:text-[14px] text-white/95 leading-none whitespace-nowrap truncate max-w-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
            COMMAND POST ↔ FDC • OFFLINE LAN VIDEO INTERCOM
          </p>
        </div>

        {/* KANAN ATAS: Logo Perisai 421 Labda Anawaratha Wimardhana */}
        <EmblemImage
          sources={[
            './logo-421.png',
            '/logo-421.png',
            './assets/aistudio/IMG_20261207_152659_555_890f4742.jpg',
          ]}
          alt="Logo Satuan 421 Labda Anawaratha Wimardhana"
          fallbackLabel="421"
        />
      </div>

      {/* Row 2: Tactical Digital Status Sub-Strip (Battery + Wi-Fi | Live Link Status | Digital WIB Clock) */}
      <div className="bg-slate-950/90 backdrop-blur border-b border-emerald-500/40 px-3 sm:px-5 py-1 flex items-center justify-between gap-2 min-h-[26px] sm:min-h-[28px]">
        {/* Left Indicators: Battery & Wi-Fi */}
        <div className="flex items-center gap-2 shrink-0">
          <MiniBatteryIcon level={batteryLevel} charging={batteryCharging} />
          {isBrowserOnline ? (
            <Wifi
              className="w-3.5 h-3.5 text-[#75d983]"
              aria-label="Wi-Fi LAN siap"
            />
          ) : (
            <WifiOff
              className="w-3.5 h-3.5 text-amber-300"
              aria-label="Mode cache offline"
            />
          )}
        </div>

        {/* Center Live Status Text */}
        <div
          className="flex items-center justify-center gap-1.5 min-w-0 flex-1"
          role="status"
          aria-live="polite"
        >
          <span
            className={`h-2 w-2 rounded-full shrink-0 animate-status-blink ${dotClass}`}
            aria-hidden="true"
          />
          <span
            className={`font-display tabular-nums font-semibold uppercase tracking-[0.06em] text-[11px] sm:text-[13px] lg:text-[14px] leading-none whitespace-nowrap truncate ${statusTextClass}`}
          >
            {statusText}
          </span>
        </div>

        {/* Right Digital Clock (WIB) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <time className="font-display tabular-nums font-semibold tracking-[0.05em] text-[11px] sm:text-[13px] lg:text-[14px] leading-none text-slate-100 whitespace-nowrap">
            {wibTime}
          </time>
        </div>
      </div>
    </header>
  );
};
