import React, { useState } from 'react';
import { Shield } from 'lucide-react';
import { HUD_THEME_OPTIONS, type HudThemeId } from '../hooks/useHudTheme';
import type { LinkStatus, RoleControlMode } from '../hooks/useTacticalVidcomm';

interface TacticalHeaderProps {
  linkStatus: LinkStatus;
  roleMode?: RoleControlMode;
  isScanning?: boolean;
  wibTime: string;
  hudTheme: HudThemeId;
  onSelectTheme: (theme: HudThemeId) => void;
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
        className="w-[clamp(26px,5.2vw,38px)] h-[clamp(26px,5.2vw,38px)] [@media(max-height:480px)]:w-6 [@media(max-height:480px)]:h-6 shrink-0 rounded-full border border-[var(--hud-border-strong)] bg-[var(--hud-panel)] flex flex-col items-center justify-center text-[var(--hud-indicator)]"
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
  hudTheme,
  onSelectTheme,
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
      ? 'bg-[var(--hud-accent-bright)] shadow-[0_0_8px_var(--hud-indicator-glow)] animate-status-blink'
      : roleMode === 'client'
        ? 'bg-[var(--hud-indicator)] shadow-[0_0_8px_var(--hud-indicator-glow)] animate-status-blink'
        : 'bg-[var(--hud-accent)]';

  const statusTextClass = isActive
    ? 'text-emerald-400'
    : roleMode === 'host'
      ? 'text-[var(--hud-accent-bright)]'
      : roleMode === 'client'
        ? 'text-[var(--hud-indicator)]'
        : 'text-[var(--hud-text-accent)]';

  return (
    <header className="shrink-0 z-30 pt-safe px-safe w-full bg-[var(--hud-bg)] border-b border-[var(--hud-border)] hud-theme-transition select-none overflow-hidden">
      {/* Slim Compact Tactical Title Row */}
      <div className="tactical-camo-header py-1.5 px-3 [@media(max-height:480px)]:py-0.5 flex items-center justify-between gap-2 sm:gap-3 border-b border-[var(--hud-border-subtle)] hud-theme-transition">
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
          <p className="mt-0.5 font-display font-medium uppercase tracking-[0.08em] text-[clamp(7px,1.8vw,11px)] [@media(max-height:480px)]:hidden text-[var(--hud-text-accent)] leading-none whitespace-nowrap truncate max-w-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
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

      {/* Single Thin Merged Status Strip + Mini Theme Color Swatches */}
      <div className="h-6 px-3 bg-[var(--hud-strip)] hud-theme-transition flex items-center justify-between gap-2 text-xs">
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

        <div className="flex items-center gap-2.5 shrink-0">
          {/* 3 Mini HUD Theme Color Swatches (12px-14px) */}
          <div
            role="radiogroup"
            aria-label="Pilih tema warna HUD"
            className="flex items-center gap-1.5 shrink-0"
          >
            {HUD_THEME_OPTIONS.map((opt) => {
              const isSelected = hudTheme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-label={`Tema ${opt.label}`}
                  title={`Tema ${opt.label}`}
                  onClick={() => onSelectTheme(opt.id)}
                  className={`w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full cursor-pointer transition-transform active:scale-90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white ${opt.swatchClass} ${
                    isSelected
                      ? `border border-white scale-110 ${opt.activeGlowClass}`
                      : 'border border-white/35 opacity-70 hover:opacity-100'
                  }`}
                />
              );
            })}
          </div>

          <time className="font-display tabular-nums font-semibold tracking-[0.04em] text-[clamp(10px,2.5vw,12px)] leading-none text-[var(--hud-text)] whitespace-nowrap shrink-0">
            {wibTime}
          </time>
        </div>
      </div>
    </header>
  );
};
