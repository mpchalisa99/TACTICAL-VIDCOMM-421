import React, { useState } from 'react';
import { Shield, Wifi, WifiOff, Zap } from 'lucide-react';
import type { LinkStatus } from '../hooks/useTacticalVidcomm';

interface TacticalHeaderProps {
  linkStatus: LinkStatus;
  isScanning?: boolean;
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
        className="w-[clamp(28px,6vw,44px)] h-[clamp(28px,6vw,44px)] [@media(max-height:480px)]:w-7 [@media(max-height:480px)]:h-7 shrink-0 rounded-full border border-amber-400/60 bg-slate-900/90 flex flex-col items-center justify-center text-amber-300"
        aria-label={alt}
      >
        <Shield className="w-4 h-4 sm:w-5 sm:h-5" />
        <span className="text-[7px] sm:text-[8px] font-mono font-semibold leading-none mt-0.5">
          {fallbackLabel}
        </span>
      </div>
    );
  }

  return (
    <img
      src={sources[srcIndex]}
      alt={alt}
      width={44}
      height={44}
      loading="eager"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setSrcIndex((prev) => prev + 1)}
      className="w-[clamp(28px,6vw,44px)] h-[clamp(28px,6vw,44px)] [@media(max-height:480px)]:w-7 [@media(max-height:480px)]:h-7 object-contain shrink-0 drop-shadow-[0_2px_6px_rgba(0,0,0,0.92)] select-none"
    />
  );
};

export const MiniBatteryIcon: React.FC<{
  level: number;
  charging: boolean;
  segmented?: boolean;
}> = ({ level, charging, segmented = false }) => {
  const bars = Math.max(1, Math.min(4, Math.ceil(level / 25)));
  const fillColor = level <= 20 ? '#f87171' : '#34d399';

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
              fill={idx < bars ? fillColor : 'rgba(52,211,153,0.16)'}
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
  isScanning = false,
  wibTime,
  batteryLevel,
  batteryCharging,
  isBrowserOnline,
}) => {
  const isActive = linkStatus === 'active';

  const statusText = isActive
    ? 'LINK ACTIVE • LAN P2P'
    : isScanning
      ? 'MEMINDAI JARINGAN LOKAL...'
      : 'STANDBY • MENCARI KABIN LAWAN';

  const dotClass = isActive
    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
    : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.85)] animate-status-blink';

  const statusTextClass = isActive ? 'text-emerald-400' : 'text-amber-300';

  return (
    <header className="shrink-0 z-30 pt-safe px-safe w-full bg-slate-950/90 backdrop-blur border-b border-emerald-500/40 select-none overflow-hidden">
      {/* Main Tactical Title Row */}
      <div className="tactical-camo-header px-2 sm:px-5 py-1 sm:py-1.5 [@media(max-height:480px)]:py-0.5 flex items-center justify-between gap-2 sm:gap-4 border-b border-emerald-500/25">
        {/* KIRI ATAS: Logo Swa Bhuwana Paksa */}
        <EmblemImage
          sources={[
            './logo-tniau.png',
            '/logo-tniau.png',
            './assets/aistudio/swabhuwanapaksa_954409ac.jpg',
          ]}
          alt="Logo Swa Bhuwana Paksa TNI AU"
          fallbackLabel="AU"
        />

        {/* TENGAH ATAS: Judul Utama, Subjudul */}
        <div className="flex flex-col items-center justify-center text-center min-w-0 flex-1">
          <h1 className="font-display font-bold uppercase tracking-[0.04em] text-[clamp(14px,4.2vw,32px)] [@media(max-height:480px)]:text-[clamp(14px,3.2dvh,22px)] leading-[1.02] tactical-title-gold whitespace-nowrap truncate max-w-full">
            TACTICAL-VIDCOMM 421
          </h1>
          <p className="mt-0.5 font-display font-medium uppercase tracking-[0.09em] text-[clamp(7.5px,2vw,13px)] [@media(max-height:480px)]:text-[8.5px] text-white/95 leading-none whitespace-nowrap truncate max-w-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
            COMMAND POST ↔ FDC • OFFLINE LAN VIDEO INTERCOM
          </p>
        </div>

        {/* KANAN ATAS: Logo Satuan 421 Labda Anawaratha Wimardhana */}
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

      {/* Compact Status Sub-Strip (Battery + Wi-Fi | Single LED Dot Status | WIB Clock) */}
      <div className="bg-slate-950/90 px-2 sm:px-5 py-0.5 sm:py-1 [@media(max-height:480px)]:py-0.5 flex items-center justify-between gap-1.5 sm:gap-2 min-h-[20px] sm:min-h-[25px]">
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <MiniBatteryIcon level={batteryLevel} charging={batteryCharging} />
          {isBrowserOnline ? (
            <Wifi className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-400" aria-label="Wi-Fi LAN aktif" />
          ) : (
            <WifiOff className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-300" aria-label="Mode offline LAN" />
          )}
        </div>

        <div
          className="flex items-center justify-center gap-1.5 sm:gap-2 min-w-0 flex-1"
          role="status"
          aria-live="polite"
        >
          <span
            className={`h-2 w-2 sm:h-2.5 sm:w-2.5 rounded-full shrink-0 ${dotClass}`}
            aria-hidden="true"
          />
          <span
            className={`font-display tabular-nums font-semibold uppercase tracking-[0.06em] text-[clamp(9px,2.3vw,13px)] [@media(max-height:480px)]:text-[10px] leading-none whitespace-nowrap truncate ${statusTextClass}`}
          >
            {statusText}
          </span>
        </div>

        <div className="flex items-center shrink-0">
          <time className="font-display tabular-nums font-semibold tracking-[0.04em] text-[clamp(9px,2.3vw,13px)] [@media(max-height:480px)]:text-[10px] leading-none text-slate-100 whitespace-nowrap">
            {wibTime}
          </time>
        </div>
      </div>
    </header>
  );
};
