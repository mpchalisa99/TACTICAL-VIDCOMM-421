import React, { useEffect, useState } from 'react';
import {
  Check,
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
  X,
} from 'lucide-react';
import {
  HOST_LOCAL_ADDRESS,
  type CabinRole,
  type LinkStatus,
  type RefreshConnectionOptions,
  type VideoLayoutMode,
} from '../hooks/useTacticalVidcomm';

interface NetworkSettingsModalProps {
  open: boolean;
  onClose: () => void;
  role: CabinRole;
  onRoleChange: (role: CabinRole) => void;
  hostAddress: string;
  activeWsUrl: string;
  localIp: string | null;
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
  onRefreshConnection: (options?: RefreshConnectionOptions) => Promise<void>;
  onDisconnectCall: () => void;
  onRequestExit: () => void;
}

const SIGNALING_SERVER_SNIPPET = `// Server WebSocket LAN (port 8080) — untuk APK Command Post / Mini-PC Host
// npm init -y && npm i ws && node signaling-server.mjs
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
  role,
  onRoleChange,
  hostAddress,
  activeWsUrl,
  localIp,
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
  onRefreshConnection,
  onDisconnectCall,
  onRequestExit,
}) => {
  const [draftHost, setDraftHost] = useState(hostAddress);
  const [showServerRef, setShowServerRef] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  useEffect(() => {
    setDraftHost(hostAddress);
  }, [hostAddress, open]);

  if (!open) return null;

  const isBusy = isRefreshing || (role === 'client' && isScanningSubnet);

  const applyManualHost = () => {
    const cleaned = draftHost.trim();
    if (cleaned) {
      void onRefreshConnection({ manualHost: cleaned });
    } else {
      void onRefreshConnection({ clearSavedIp: true });
    }
  };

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-xl bg-slate-950 border border-emerald-500/40 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
            <h2
              id="settings-modal-title"
              className="font-display font-bold uppercase tracking-[0.06em] text-sm sm:text-base text-slate-100"
            >
              Pengaturan Pos &amp; Jaringan LAN
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan"
            className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-800 hover:border-slate-600 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto tactical-scroll p-4 sm:p-5 space-y-5">
          {/* Detected Local Device IP + Prominent REFRESH KONEKSI */}
          <div className="rounded-lg bg-slate-900/90 border border-emerald-500/35 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider text-slate-300">
                <Network className="w-3.5 h-3.5 text-emerald-400" />
                <span>IP PERANGKAT INI</span>
              </span>
              <span
                className={`font-mono tabular-nums font-bold text-xs ${
                  localIp ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {localIp
                  ? localIp
                  : isDetectingIp
                    ? 'Mendeteksi IP Wi-Fi...'
                    : 'Menunggu Wi-Fi / izin'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void onRefreshConnection({ clearSavedIp: role === 'client' })}
              disabled={isRefreshing}
              className="w-full min-h-[44px] px-4 rounded-lg bg-emerald-600/25 hover:bg-emerald-500/35 disabled:opacity-80 border border-emerald-400/75 text-emerald-100 font-display font-bold uppercase tracking-[0.07em] text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw
                className={`w-4 h-4 text-emerald-300 ${isBusy ? 'animate-spin' : ''}`}
              />
              <span>
                {isRefreshing
                  ? 'MEMINDAI JARINGAN LOKAL...'
                  : 'REFRESH KONEKSI (SCAN ULANG LAN)'}
              </span>
            </button>
          </div>

          {/* Role Selection */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-200">
              Posisi Pos Tablet (tersimpan otomatis)
            </p>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => onRoleChange('host')}
                className={`min-h-[50px] px-3.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  role === 'host'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                <span className="block font-display font-bold uppercase tracking-[0.04em] text-xs sm:text-sm">
                  COMMAND POST (HOST)
                </span>
                <span className="block font-mono text-[10.5px] text-emerald-300/85">
                  Terhubung ke server lokal APK: ws://{HOST_LOCAL_ADDRESS}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onRoleChange('client')}
                className={`min-h-[50px] px-3.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  role === 'client'
                    ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                <span className="block font-display font-bold uppercase tracking-[0.04em] text-xs sm:text-sm">
                  CABIN FDC (CLIENT)
                </span>
                <span className="block font-mono text-[10.5px] text-amber-200/85">
                  Auto-scan semua subnet Wi-Fi &amp; Hotspot (port :8080)
                </span>
              </button>
            </div>
          </div>

          {/* Optional Client Host WebSocket IP */}
          <div className="space-y-2 border-t border-slate-800 pt-4">
            <label htmlFor="settings-host-ip" className="block text-xs font-semibold text-slate-200">
              IP Host Command Post — Opsional (untuk mode CABIN FDC)
            </label>
            <div className="flex items-center gap-2">
              <div className="flex-1 flex items-center rounded-lg bg-slate-900 border border-slate-700 focus-within:border-emerald-400 px-3 min-h-[42px]">
                <span className="font-mono text-xs text-emerald-400/80 mr-1 select-none">
                  {/^wss?:\/\//i.test(draftHost.trim()) ? '' : 'ws://'}
                </span>
                <input
                  id="settings-host-ip"
                  type="text"
                  inputMode="url"
                  spellCheck={false}
                  value={draftHost}
                  onChange={(e) => setDraftHost(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyManualHost();
                    }
                  }}
                  placeholder="Otomatis / 192.168.43.1:8080"
                  className="w-full bg-transparent font-mono tabular-nums text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={applyManualHost}
                className="min-h-[42px] px-4 rounded-lg bg-slate-800 hover:bg-emerald-600/30 border border-slate-600 hover:border-emerald-400 font-display font-bold uppercase tracking-[0.06em] text-xs text-slate-100 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
              >
                OK
              </button>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Target aktif:{' '}
              <span className="font-mono text-emerald-300">
                {discoveredHost ? `ws://${discoveredHost}` : activeWsUrl}
              </span>
              . Mendukung segmen <span className="font-mono text-slate-300">192.168.x.x</span>,{' '}
              <span className="font-mono text-slate-300">10.x.x.x</span>, dan{' '}
              <span className="font-mono text-slate-300">172.16–31.x.x</span> secara otomatis (
              <span className="font-mono text-slate-300">iceServers: []</span>).
            </p>
          </div>

          {/* Video Layout Mode */}
          <div className="space-y-2 border-t border-slate-800 pt-4">
            <p className="text-xs font-semibold text-slate-200">Mode Tampilan Video</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onLayoutModeChange('pip')}
                className={`min-h-[42px] px-3 rounded-lg border flex items-center justify-center gap-2 text-xs font-medium cursor-pointer transition-colors ${
                  layoutMode === 'pip'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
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
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                <Columns2 className="w-4 h-4" />
                <span>Split 50 / 50</span>
              </button>
            </div>
          </div>

          {/* Operational Metadata */}
          <div className="border-t border-slate-800 pt-4 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span className="text-slate-400">App ID (Capacitor APK)</span>
              <span className="font-mono text-[11px] text-slate-200">
                id.mil.tniau.tacticalvidcomm421
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span className="text-slate-400">Server WebSocket</span>
              <span
                className={`font-mono ${wsConnected ? 'text-emerald-400' : 'text-amber-300'}`}
              >
                {wsConnected ? 'TERHUBUNG' : 'MENCARI (2s)'}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span className="flex items-center gap-1.5 text-slate-400">
                <Sun className="w-3.5 h-3.5" /> Screen Wake Lock
              </span>
              <span className="font-mono text-slate-100">
                {wakeLockActive
                  ? 'AKTIF'
                  : wakeLockSupported
                    ? 'SIAGA (Sentuh layar)'
                    : 'Tidak didukung'}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span className="text-slate-400">ICE State</span>
              <span className="font-mono uppercase text-slate-100">{iceState}</span>
            </div>
            {localCandidates.length > 0 && (
              <div className="flex items-start justify-between gap-4 text-slate-300">
                <span className="text-slate-400 shrink-0">IP LAN Lokal</span>
                <span className="font-mono text-[11px] text-emerald-300 text-right break-all">
                  {localCandidates.slice(0, 3).join(', ')}
                </span>
              </div>
            )}
          </div>

          {/* Optional Reference Script for LAN WebSocket Relay */}
          <div className="border-t border-slate-800 pt-4 space-y-2">
            <button
              type="button"
              onClick={() => setShowServerRef((prev) => !prev)}
              className="w-full min-h-[38px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                <span>Skrip Server WebSocket LAN (port 8080)</span>
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                {showServerRef ? 'Tutup' : 'Lihat'}
              </span>
            </button>

            {showServerRef && (
              <div className="rounded-lg border border-slate-800 bg-black overflow-hidden">
                <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-800">
                  <span className="font-mono text-[10.5px] text-slate-400">
                    signaling-server.mjs
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopySnippet()}
                    className="px-2 py-1 rounded border border-slate-700 hover:border-emerald-400 text-[11px] text-slate-200 flex items-center gap-1 cursor-pointer"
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
            <div className="border-t border-slate-800 pt-4">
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
          <div className="border-t border-slate-800 pt-4">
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
