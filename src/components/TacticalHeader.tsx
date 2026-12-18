import React, { useState } from 'react';
import { Shield } from 'lucide-react';
import type { LinkStatus, RoleControlMode } from '../hooks/useTacticalVidcomm';

interface TacticalHeaderProps {
  linkStatus: LinkStatus;
  roleMode?: RoleControlMode;
  isScanning?: boolean;
  wibTime: string;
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
        className="w-[clamp(26px,5.2vw,38px)] h-[clamp(26px,5.2vw,38px)] [@media(max-height:480px)]:w-6 [@media(max-height:480px)]:h-6 shrink-0 rounded-full border border-amber-400/60 bg-slate-900/90 flex flex-col items-center justify-center text-amber-300"
        aria-label={alt}
      >
        <Shield className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        <span className="text-[6.5px] font-mono font-semibold leading-none">
          {fallbackLabel}
        </span>
      </div>
    );
  }

  return (
    <img
      src={sources[srcIndex]}
      alt={alt}
      width={38}
      height={38}
      loading="eager"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setSrcIndex((prev) => prev + 1)}
      className="w-[clamp(26px,5.2vw,38px)] h-[clamp(26px,5.2vw,38px)] [@media(max-height:480px)]:w-6 [@media(max-height:480px)]:h-6 object-contain shrink-0 drop-shadow-[0_2px_5px_rgba(0,0,0,0.92)] select-none"
    />
  );
};

export const TacticalHeader: React.FC<TacticalHeaderProps> = ({
  linkStatus,
  roleMode = 'idle',
  isScanning = false,
  wibTime,
}) => {
  const isActive = linkStatus === 'active';

  const statusText = isActive
    ? 'LINK ACTIVE • LAN P2P'
    : roleMode === 'host'
      ? 'HOST AKTIF • SIARAN UDP :8888'
      : roleMode === 'client'
        ? isScanning
          ? 'CLIENT AKTIF • MENCARI HOST (:8888)'
          : 'CLIENT AKTIF • MENYAMBUNGKAN P2P...'
        : 'SIAGA • PILIH MODE POSKO / KABIN';

  const dotClass = isActive
    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
    : roleMode === 'host'
      ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)] animate-status-blink'
      : roleMode === 'client'
        ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.85)] animate-status-blink'
        : 'bg-sky-400/80';

  const statusTextClass = isActive
    ? 'text-emerald-400'
    : roleMode === 'host'
      ? 'text-sky-300'
      : roleMode === 'client'
        ? 'text-amber-300'
        : 'text-sky-200';

  return (
    <header className="shrink-0 z-30 pt-safe px-safe w-full bg-[#050b18]/95 backdrop-blur border-b border-sky-500/35 select-none overflow-hidden">
      {/* Slim Compact Tactical Title Row */}
      <div className="tactical-camo-header py-1.5 px-3 [@media(max-height:480px)]:py-0.5 flex items-center justify-between gap-2 sm:gap-3 border-b border-sky-500/25">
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

        {/* TENGAH ATAS: Judul Utama & Subjudul Padat */}
        <div className="flex flex-col items-center justify-center text-center min-w-0 flex-1 leading-none">
          <h1 className="font-display font-bold uppercase tracking-[0.04em] text-[clamp(14px,4vw,26px)] [@media(max-height:480px)]:text-[15px] leading-none tactical-title-gold whitespace-nowrap truncate max-w-full">
            TACTICAL-VIDCOMM 421
          </h1>
          <p className="mt-0.5 font-display font-medium uppercase tracking-[0.08em] text-[clamp(7px,1.8vw,11px)] [@media(max-height:480px)]:hidden text-sky-100/90 leading-none whitespace-nowrap truncate max-w-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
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

      {/* Single Thin Merged Status Strip */}
      <div className="h-6 px-3 bg-[#040914]/95 flex items-center justify-between gap-2 text-xs">
        <div
          className="flex items-center gap-1.5 min-w-0 flex-1"
          role="status"
          aria-live="polite"
        >
          <span
            className={`h-2 w-2 rounded-full shrink-0 ${dotClass}`}
            aria-hidden="true"
          />
          <span
            className={`font-display tabular-nums font-semibold uppercase tracking-[0.06em] text-[clamp(10px,2.5vw,12px)] leading-none whitespace-nowrap truncate ${statusTextClass}`}
          >
            {statusText}
          </span>
        </div>

        <time className="font-display tabular-nums font-semibold tracking-[0.04em] text-[clamp(10px,2.5vw,12px)] leading-none text-slate-100 whitespace-nowrap shrink-0">
          {wibTime}
        </time>
      </div>
    </header>
  );
};
