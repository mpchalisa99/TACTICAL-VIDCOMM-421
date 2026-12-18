import React from 'react';
import {
  Loader2,
  Network,
  Radio,
  Server,
  SlidersHorizontal,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  AutoRole,
  LinkStatus,
  RoleControlMode,
  ScanProgress,
} from '../hooks/useTacticalVidcomm';

interface StandbyOverlayProps {
  roleMode: RoleControlMode;
  autoRole: AutoRole;
  linkStatus: LinkStatus;
  wsConnected: boolean;
  localIp: string | null;
  isDetectingIp: boolean;
  isScanningSubnet: boolean;
  scanProgress: ScanProgress | null;
  isRefreshing: boolean;
  discoveredHost: string | null;
  isNetworkOffline: boolean;
  onForceHost: () => void;
  onForceClient: (optionalIp?: string) => void;
  onOpenSettings: () => void;
  compact?: boolean;
}

/**
 * Clean thin HUD corner brackets framing the video feed.
 * Zero radar sweeps, zero concentric circles, zero crosshair lines.
 */
export const TacticalCornerFrame: React.FC = () => (
  <div className="pointer-events-none absolute inset-0 z-10" aria-hidden="true">
    <span className="absolute top-1.5 left-1.5 w-4 h-4 sm:w-5 sm:h-5 border-t-2 border-l-2 border-[var(--hud-border-strong)] hud-theme-transition" />
    <span className="absolute top-1.5 right-1.5 w-4 h-4 sm:w-5 sm:h-5 border-t-2 border-r-2 border-[var(--hud-border-strong)] hud-theme-transition" />
    <span className="absolute bottom-1.5 left-1.5 w-4 h-4 sm:w-5 sm:h-5 border-b-2 border-l-2 border-[var(--hud-border-strong)] hud-theme-transition" />
    <span className="absolute bottom-1.5 right-1.5 w-4 h-4 sm:w-5 sm:h-5 border-b-2 border-r-2 border-[var(--hud-border-strong)] hud-theme-transition" />
  </div>
);

/**
 * Theme-adaptive Standby Screen with 2 big buttons:
 * - COMMAND POST (HOST)
 * - CABIN FDC (CLIENT)
 * Manual IP input is hidden inside Settings -> Mode Darurat.
 */
export const StandbyOverlay: React.FC<StandbyOverlayProps> = ({
  roleMode,
  autoRole,
  linkStatus,
  wsConnected,
  localIp,
  isDetectingIp,
  isScanningSubnet,
  scanProgress,
  discoveredHost,
  isNetworkOffline,
  onForceHost,
  onForceClient,
  onOpenSettings,
  compact = false,
}) => {
  const isHost = roleMode === 'host';
  const isClient = roleMode === 'client';
  const isNegotiating = linkStatus === 'negotiating';

  const localIpText = localIp
    ? localIp
    : isNetworkOffline
      ? 'Wi-Fi / Hotspot Nonaktif'
      : isDetectingIp
        ? 'Mendeteksi IP...'
        : 'Menunggu Wi-Fi / Hotspot...';

  const statusBadgeText = isNetworkOffline
    ? 'JARINGAN OFFLINE'
    : isNegotiating
      ? 'MENGHUBUNGKAN VIDEO P2P...'
      : isHost
        ? wsConnected
          ? 'HOST SIAGA • UDP :8888 AKTIF'
          : 'MENYIAPKAN SERVER HOST...'
        : isClient
          ? wsConnected && discoveredHost
            ? `TERHUBUNG KE ${discoveredHost}`
            : discoveredHost
              ? `MENYAMBUNG KE ${discoveredHost}...`
              : 'MENDENGARKAN HOST UDP :8888...'
          : 'PILIH MODE PERANGKAT';

  const hostButtonSubtitle = isHost
    ? localIp
      ? `Menyiarkan UDP :8888 (${localIp}:8080)`
      : 'Menyiarkan sinyal Host (UDP :8888)...'
    : 'Posko Utama / Hotspot Host (Siar UDP :8888)';

  const clientButtonSubtitle = isClient
    ? wsConnected && discoveredHost
      ? `Terhubung ke Host ws://${discoveredHost}`
      : isScanningSubnet && scanProgress
        ? `Memindai ${scanProgress.subnetPrefix ?? 'LAN'} (${scanProgress.scanned}/${scanProgress.total})`
        : 'Mendengar sinyal Host otomatis (UDP :8888)...'
    : 'Kabin Lawan / Tablet Client (Auto UDP :8888)';

  return (
    <div className="relative h-full w-full flex flex-col items-center justify-center px-3 sm:px-5 py-2 tactical-stage-bg hud-theme-transition overflow-hidden">
      <div
        className={`relative z-20 w-full rounded-2xl bg-[var(--hud-panel)] border border-[var(--hud-border)] hud-theme-transition shadow-[0_20px_50px_rgba(0,0,0,0.88)] text-center my-auto max-h-full overflow-y-auto tactical-scroll ${
          compact
            ? 'max-w-sm px-3.5 py-3'
            : 'max-w-[clamp(280px,94vw,460px)] px-4 sm:px-6 py-4 sm:py-5 [@media(max-height:540px)]:py-2.5 [@media(max-height:540px)]:px-3.5'
        }`}
      >
        {/* Top Status & Local IP Pill */}
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--hud-border-subtle)]">
          <div className="inline-flex items-center gap-2 min-w-0">
            <span
              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                isNetworkOffline
                  ? 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.85)]'
                  : isHost && wsConnected
                    ? 'bg-[var(--hud-accent-bright)] shadow-[0_0_8px_var(--hud-indicator-glow)] animate-status-blink'
                    : isClient && wsConnected
                      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                      : isClient
                        ? 'bg-[var(--hud-indicator)] shadow-[0_0_8px_var(--hud-indicator-glow)] animate-status-blink'
                        : 'bg-[var(--hud-accent)]'
              }`}
              aria-hidden="true"
            />
            <span className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--hud-text-accent)] truncate">
              {statusBadgeText}
            </span>
          </div>

          <span className="inline-flex items-center gap-1 rounded border border-[var(--hud-border)] bg-[var(--hud-panel-deep)] px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[var(--hud-text-accent)] shrink-0">
            {isNetworkOffline ? (
              <WifiOff className="w-3 h-3 text-rose-300" aria-hidden="true" />
            ) : (
              <Wifi className="w-3 h-3 text-[var(--hud-accent-bright)]" aria-hidden="true" />
            )}
            <span>{autoRole === 'idle' ? 'SIAGA' : autoRole.toUpperCase()}</span>
          </span>
        </div>

        {/* Local Device IP Bar */}
        <div className="mt-2.5 rounded-lg bg-[var(--hud-panel-deep)] border border-[var(--hud-border-subtle)] px-3 py-1.5 flex items-center justify-center gap-2 flex-wrap">
          <Network className="w-3.5 h-3.5 text-[var(--hud-accent-bright)] shrink-0" aria-hidden="true" />
          <span className="font-mono text-[10px] sm:text-[11px] uppercase tracking-[0.06em] text-[var(--hud-text-muted)]">
            IP PERANGKAT INI:
          </span>
          <span
            className={`font-mono tabular-nums font-bold text-[11px] sm:text-xs ${
              localIp ? 'text-[var(--hud-accent-bright)]' : 'text-[var(--hud-indicator)]'
            }`}
          >
            {localIpText}
          </span>
        </div>

        {/* 2 BIG PRIMARY ROLE BUTTONS */}
        <div className="mt-3 sm:mt-4 grid grid-cols-1 gap-2.5 sm:gap-3">
          {/* 1. COMMAND POST (HOST) */}
          <button
            type="button"
            onClick={onForceHost}
            className={`w-full rounded-xl border-2 text-left cursor-pointer transition-all active:scale-[0.99] flex items-center justify-between gap-3 ${
              compact ? 'min-h-[54px] px-3.5 py-2.5' : 'min-h-[64px] sm:min-h-[70px] px-4 py-3'
            } ${
              isHost
                ? 'bg-[linear-gradient(90deg,var(--hud-host-from),var(--hud-host-to))] border-[var(--hud-border-strong)] text-white shadow-[0_0_24px_var(--hud-accent-soft)]'
                : 'bg-[linear-gradient(90deg,var(--hud-host-idle-from),var(--hud-host-idle-to))] border-[var(--hud-border)] hover:border-[var(--hud-border-strong)] text-[var(--hud-text)] shadow-[0_8px_20px_rgba(0,0,0,0.45)]'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border ${
                  isHost
                    ? 'bg-white/15 border-white/55 text-white'
                    : 'bg-[var(--hud-accent-soft)] border-[var(--hud-border)] text-[var(--hud-accent-bright)]'
                }`}
              >
                <Server className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <span className="block font-display font-bold uppercase tracking-[0.06em] text-base sm:text-lg leading-tight truncate">
                  COMMAND POST (HOST)
                </span>
                <span className="block mt-0.5 font-mono text-[10px] sm:text-[11px] text-[var(--hud-text-accent)] truncate">
                  {hostButtonSubtitle}
                </span>
              </div>
            </div>
            {isHost && (
              <span className="shrink-0 rounded-md bg-white/15 border border-white/60 px-2 py-1 font-mono text-[9.5px] font-bold uppercase text-white">
                AKTIF
              </span>
            )}
          </button>

          {/* 2. CABIN FDC (CLIENT) */}
          <button
            type="button"
            onClick={() => onForceClient()}
            className={`w-full rounded-xl border-2 text-left cursor-pointer transition-all active:scale-[0.99] flex items-center justify-between gap-3 ${
              compact ? 'min-h-[54px] px-3.5 py-2.5' : 'min-h-[64px] sm:min-h-[70px] px-4 py-3'
            } ${
              isClient
                ? 'bg-gradient-to-r from-emerald-600/80 to-teal-700/75 border-emerald-300 text-white shadow-[0_0_24px_rgba(52,211,153,0.3)]'
                : 'bg-[linear-gradient(90deg,var(--hud-client-idle-from),var(--hud-client-idle-to))] border-[var(--hud-border)] hover:border-[var(--hud-border-strong)] text-[var(--hud-text)] shadow-[0_8px_20px_rgba(0,0,0,0.45)]'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border ${
                  isClient
                    ? 'bg-emerald-300/20 border-emerald-200/70 text-white'
                    : 'bg-[var(--hud-accent-soft)] border-[var(--hud-border)] text-[var(--hud-accent-bright)]'
                }`}
              >
                {isClient && !wsConnected ? (
                  <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Radio className="w-5 h-5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <span className="block font-display font-bold uppercase tracking-[0.06em] text-base sm:text-lg leading-tight truncate">
                  CABIN FDC (CLIENT)
                </span>
                <span className="block mt-0.5 font-mono text-[10px] sm:text-[11px] text-[var(--hud-text-accent)] truncate">
                  {clientButtonSubtitle}
                </span>
              </div>
            </div>
            {isClient && (
              <span className="shrink-0 rounded-md bg-white/15 border border-emerald-200/70 px-2 py-1 font-mono text-[9.5px] font-bold uppercase text-white">
                AKTIF
              </span>
            )}
          </button>
        </div>

        {/* Subtle footer guidance + hidden emergency settings trigger */}
        <div className="mt-3 pt-2.5 border-t border-[var(--hud-border-subtle)] flex items-center justify-between gap-2 text-left">
          <span className="text-[10.5px] text-[var(--hud-text-muted)] leading-snug">
            {roleMode === 'idle'
              ? 'Pilih HOST di HP Pusat/Hotspot dan CLIENT di tablet lainnya.'
              : isHost
                ? 'Menunggu Cabin FDC bergabung ke jaringan...'
                : 'Otomatis tersambung dalam 1–2 detik setelah Host aktif.'}
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="shrink-0 inline-flex items-center gap-1 rounded-md border border-[var(--hud-border)] hover:border-[var(--hud-border-strong)] bg-[var(--hud-panel-deep)] px-2 py-1 font-mono text-[9.5px] uppercase tracking-wider text-[var(--hud-text-accent)] hover:text-white cursor-pointer transition-colors"
          >
            <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
            <span>Darurat</span>
          </button>
        </div>
      </div>
    </div>
  );
};
