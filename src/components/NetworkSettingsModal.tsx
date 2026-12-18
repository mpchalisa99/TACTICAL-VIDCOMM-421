import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  Columns2,
  Copy,
  Network,
  PhoneOff,
  PictureInPicture2,
  Power,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Terminal,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AutoRole,
  LinkStatus,
  RoleControlMode,
  VideoLayoutMode,
} from '../hooks/useTacticalVidcomm';
import { ManualRoleControlPanel } from './ManualRoleControlPanel';

interface NetworkSettingsModalProps {
  open: boolean;
  onClose: () => void;
  roleMode: RoleControlMode;
  manualHostIp: string;
  autoRole: AutoRole;
  activeWsUrl: string;
  localIp: string | null;
  peerLocalIp: string | null;
  isDetectingIp: boolean;
  isScanningSubnet: boolean;
  isRefreshing: boolean;
  discoveredHost: string | null;
  layoutMode: VideoLayoutMode;
  onLayoutModeChange: (mode: VideoLayoutMode) => void;
  linkStatus: LinkStatus;
  wsConnected: boolean;
  iceState: RTCIceConnectionState;
  localCandidates: string[];
  wakeLockActive: boolean;
  wakeLockSupported: boolean;
  onForceHost: () => void;
  onForceClient: (optionalIp?: string) => void;
  onConnectManualHost: (rawIpInput: string) => boolean;
  onResetToAuto: () => void;
  onRefreshConnection: () => Promise<void>;
  onDisconnectCall: () => void;
  onRequestExit: () => void;
}

const SIGNALING_SERVER_SNIPPET = `// Server WebSocket LAN (port 8080) & UDP Discovery (port 8888) — tertanam otomatis di APK Android
// Untuk pengujian Node.js di PC: npm init -y && npm i ws && node signaling-server.mjs
import { WebSocketServer } from 'ws';

const wss = new WebSocketServer({ host: '0.0.0.0', port: 8080 });
const peers = new Set();

wss.on('connection', (ws) => {
  peers.add(ws);
  ws.on('message', (data) => {
    const text = data.toString();
    for (const client of peers) {
      if (client !== ws && client.readyState === 1) client.send(text);
    }
  });
  ws.on('close', () => {
    peers.delete(ws);
    const bye = JSON.stringify({ type: 'peer-left' });
    for (const client of peers) {
      if (client.readyState === 1) client.send(bye);
    }
  });
});`;

export const NetworkSettingsModal: React.FC<NetworkSettingsModalProps> = ({
  open,
  onClose,
  roleMode,
  manualHostIp,
  activeWsUrl,
  localIp,
  peerLocalIp,
  isDetectingIp,
  isScanningSubnet,
  isRefreshing,
  discoveredHost,
  layoutMode,
  onLayoutModeChange,
  linkStatus,
  wsConnected,
  iceState,
  localCandidates,
  wakeLockActive,
  wakeLockSupported,
  onForceHost,
  onForceClient,
  onConnectManualHost,
  onResetToAuto,
  onRefreshConnection,
  onDisconnectCall,
  onRequestExit,
}) => {
  const [showEmergencyIp, setShowEmergencyIp] = useState(false);
  const [showServerRef, setShowServerRef] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  if (!open) return null;

  const isBusy = isRefreshing || isScanningSubnet;

  const roleStatusText =
    roleMode === 'host'
      ? 'COMMAND POST (HOST • UDP :8888)'
      : roleMode === 'client'
        ? `CABIN FDC (CLIENT • ${discoveredHost || manualHostIp || 'mendengar :8888'})`
        : 'SIAGA (Belum memilih peran)';

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(SIGNALING_SERVER_SNIPPET);
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-xl bg-[var(--hud-bg)] border border-[var(--hud-border)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-[var(--hud-border-subtle)] bg-[var(--hud-panel)]">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 text-[var(--hud-accent-bright)]" />
            <h2
              id="settings-modal-title"
              className="font-display font-bold uppercase tracking-[0.06em] text-sm sm:text-base text-[var(--hud-text)]"
            >
              Diagnostik &amp; Pengaturan LAN
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup diagnostik"
            className="min-h-[38px] min-w-[38px] rounded-lg border border-[var(--hud-border-subtle)] hover:border-[var(--hud-border-strong)] text-[var(--hud-text-muted)] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto tactical-scroll p-4 sm:p-5 space-y-5">
          {/* Device IP & Refresh Readout */}
          <div className="rounded-lg bg-[var(--hud-panel)] border border-[var(--hud-border)] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider text-[var(--hud-text-muted)]">
                <Network className="w-3.5 h-3.5 text-[var(--hud-accent-bright)]" />
                <span>IP PERANGKAT INI</span>
              </span>
              <span
                className={`font-mono tabular-nums font-bold text-xs ${
                  localIp ? 'text-[var(--hud-accent-bright)]' : 'text-[var(--hud-indicator)]'
                }`}
              >
                {localIp
                  ? localIp
                  : isDetectingIp
                    ? 'Mendeteksi IP Wi-Fi...'
                    : 'Menunggu Wi-Fi aktif'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider text-[var(--hud-text-muted)]">
                <Wifi className="w-3.5 h-3.5 text-[var(--hud-accent-bright)]" />
                <span>STATUS PERAN</span>
              </span>
              <span className="font-mono text-[11px] font-semibold text-[var(--hud-text-accent)] text-right">
                {roleStatusText}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void onRefreshConnection()}
              disabled={isRefreshing}
              className="w-full min-h-[40px] px-4 rounded-lg bg-[var(--hud-panel-elevated)] hover:brightness-110 disabled:opacity-80 border border-[var(--hud-border)] text-[var(--hud-text)] font-display font-bold uppercase tracking-[0.07em] text-xs flex items-center justify-center gap-2 cursor-pointer transition-all"
            >
              <RefreshCw
                className={`w-4 h-4 text-[var(--hud-accent-bright)] ${isBusy ? 'animate-spin' : ''}`}
              />
              <span>{isBusy ? 'MENYAMBUNGKAN ULANG...' : 'REFRESH KONEKSI'}</span>
            </button>
          </div>

          {/* Video Layout Mode */}
          <div className="space-y-2 border-t border-[var(--hud-border-subtle)] pt-4">
            <p className="text-xs font-semibold text-[var(--hud-text)]">Mode Tampilan Video</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onLayoutModeChange('pip')}
                className={`min-h-[42px] px-3 rounded-lg border flex items-center justify-center gap-2 text-xs font-medium cursor-pointer transition-colors ${
                  layoutMode === 'pip'
                    ? 'bg-[var(--hud-accent-soft)] border-[var(--hud-border-strong)] text-white'
                    : 'bg-[var(--hud-panel)] border-[var(--hud-border-subtle)] text-[var(--hud-text-muted)] hover:border-[var(--hud-border)]'
                }`}
              >
                <PictureInPicture2 className="w-4 h-4" />
                <span>Fullscreen + PiP</span>
              </button>
              <button
                type="button"
                onClick={() => onLayoutModeChange('split')}
                className={`min-h-[42px] px-3 rounded-lg border flex items-center justify-center gap-2 text-xs font-medium cursor-pointer transition-colors ${
                  layoutMode === 'split'
                    ? 'bg-[var(--hud-accent-soft)] border-[var(--hud-border-strong)] text-white'
                    : 'bg-[var(--hud-panel)] border-[var(--hud-border-subtle)] text-[var(--hud-text-muted)] hover:border-[var(--hud-border)]'
                }`}
              >
                <Columns2 className="w-4 h-4" />
                <span>Split 50 / 50</span>
              </button>
            </div>
          </div>

          {/* Collapsed Emergency Menu: Manual IP Input & Forced Role Switch */}
          <div className="border-t border-[var(--hud-border-subtle)] pt-4 space-y-3">
            <button
              type="button"
              onClick={() => setShowEmergencyIp((prev) => !prev)}
              aria-expanded={showEmergencyIp}
              className="w-full min-h-[40px] px-3 rounded-lg bg-[var(--hud-panel)] hover:bg-[var(--hud-panel-elevated)] border border-[var(--hud-border)] text-[var(--hud-text-accent)] text-xs font-medium flex items-center justify-between cursor-pointer transition-colors"
            >
              <span className="flex items-center gap-2">
                <Wrench className="w-3.5 h-3.5 text-[var(--hud-indicator)]" />
                <span>Mode Darurat (Ganti Peran / Input IP Manual)</span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[var(--hud-accent-bright)] transition-transform ${
                  showEmergencyIp ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showEmergencyIp && (
              <div className="rounded-lg border border-[var(--hud-border)] bg-[var(--hud-panel-deep)] p-3">
                <ManualRoleControlPanel
                  roleMode={roleMode}
                  manualHostIp={manualHostIp}
                  localIp={localIp}
                  wsConnected={wsConnected}
                  discoveredHost={discoveredHost}
                  onForceHost={onForceHost}
                  onForceClient={onForceClient}
                  onConnectManualHost={onConnectManualHost}
                  onResetToAuto={onResetToAuto}
                  onConnectedAction={onClose}
                />
              </div>
            )}
          </div>

          {/* Operational Metadata */}
          <div className="border-t border-[var(--hud-border-subtle)] pt-4 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-[var(--hud-text)]">
              <span className="text-[var(--hud-text-muted)]">App ID (Capacitor APK)</span>
              <span className="font-mono text-[11px] text-[var(--hud-text)]">
                id.mil.tniau.tacticalvidcomm421
              </span>
            </div>
            <div className="flex items-center justify-between text-[var(--hud-text)]">
              <span className="text-[var(--hud-text-muted)]">Target Signaling</span>
              <span className="font-mono text-[11px] text-[var(--hud-accent-bright)]">
                {activeWsUrl}
              </span>
            </div>
            {peerLocalIp && (
              <div className="flex items-center justify-between text-[var(--hud-text)]">
                <span className="text-[var(--hud-text-muted)]">IP Kabin Lawan</span>
                <span className="font-mono text-[11px] text-emerald-300">{peerLocalIp}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-[var(--hud-text)]">
              <span className="text-[var(--hud-text-muted)]">Server WebSocket</span>
              <span
                className={`font-mono ${wsConnected ? 'text-emerald-400' : 'text-[var(--hud-indicator)]'}`}
              >
                {wsConnected ? 'TERHUBUNG' : 'MENYAMBUNGKAN'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[var(--hud-text)]">
              <span className="flex items-center gap-1.5 text-[var(--hud-text-muted)]">
                <Sun className="w-3.5 h-3.5" /> Screen Wake Lock
              </span>
              <span className="font-mono text-[var(--hud-text)]">
                {wakeLockActive
                  ? 'AKTIF'
                  : wakeLockSupported
                    ? 'SIAGA (Sentuh layar)'
                    : 'Tidak didukung'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[var(--hud-text)]">
              <span className="text-[var(--hud-text-muted)]">ICE State</span>
              <span className="font-mono uppercase text-[var(--hud-text)]">{iceState}</span>
            </div>
            {localCandidates.length > 0 && (
              <div className="flex items-start justify-between gap-4 text-[var(--hud-text)]">
                <span className="text-[var(--hud-text-muted)] shrink-0">IP LAN Lokal</span>
                <span className="font-mono text-[11px] text-[var(--hud-accent-bright)] text-right break-all">
                  {localCandidates.slice(0, 3).join(', ')}
                </span>
              </div>
            )}
          </div>

          {/* Optional Reference Script for Desktop LAN WebSocket Relay */}
          <div className="border-t border-[var(--hud-border-subtle)] pt-4 space-y-2">
            <button
              type="button"
              onClick={() => setShowServerRef((prev) => !prev)}
              className="w-full min-h-[38px] px-3 rounded-lg bg-[var(--hud-panel)] hover:bg-[var(--hud-panel-elevated)] border border-[var(--hud-border-subtle)] text-[var(--hud-text)] text-xs font-medium flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-[var(--hud-accent-bright)]" />
                <span>Skrip Server WebSocket LAN (port 8080)</span>
              </span>
              <span className="font-mono text-[10px] text-[var(--hud-text-muted)]">
                {showServerRef ? 'Tutup' : 'Lihat'}
              </span>
            </button>

            {showServerRef && (
              <div className="rounded-lg border border-[var(--hud-border-subtle)] bg-black overflow-hidden">
                <div className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--hud-border-subtle)]">
                  <span className="font-mono text-[10.5px] text-[var(--hud-text-muted)]">
                    signaling-server.mjs
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopySnippet()}
                    className="px-2 py-1 rounded border border-[var(--hud-border)] hover:border-[var(--hud-border-strong)] text-[11px] text-[var(--hud-text)] flex items-center gap-1 cursor-pointer"
                  >
                    {copiedScript ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedScript ? 'Tersalin' : 'Salin'}</span>
                  </button>
                </div>
                <pre className="p-3 overflow-x-auto font-mono text-[10px] leading-relaxed text-slate-200">
                  {SIGNALING_SERVER_SNIPPET}
                </pre>
              </div>
            )}
          </div>

          {/* Disconnect active call */}
          {linkStatus === 'active' && (
            <div className="border-t border-[var(--hud-border-subtle)] pt-4">
              <button
                type="button"
                onClick={() => {
                  onDisconnectCall();
                  onClose();
                }}
                className="w-full min-h-[42px] rounded-lg bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/50 text-amber-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <PhoneOff className="w-4 h-4" />
                <span>Putus &amp; Sambung Ulang Video</span>
              </button>
            </div>
          )}

          {/* Exit APK button */}
          <div className="border-t border-[var(--hud-border-subtle)] pt-4">
            <button
              type="button"
              onClick={() => {
                onClose();
                onRequestExit();
              }}
              className="w-full min-h-[44px] rounded-lg bg-rose-600/25 hover:bg-rose-600/40 border border-rose-500/60 text-rose-100 font-display font-bold uppercase tracking-[0.07em] text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Power className="w-4 h-4 text-rose-300" />
              <span>KELUAR APLIKASI (EXIT APK)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
