import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, QrCode, RotateCcw, Terminal, X } from 'lucide-react';
import type {
  CabinRole,
  FacingMode,
  ManualPairingState,
} from '../hooks/useTacticalVidcomm';
import { DirectQrPairingPanel } from './DirectQrPairingPanel';

interface QrPairingModalProps {
  open: boolean;
  onClose: () => void;
  role: CabinRole;
  onRoleChange: (role: CabinRole) => void;
  hostDisplay: string;
  mixedContentBlocked: boolean;
  linkActive: boolean;
  localStream: MediaStream | null;
  facingMode: FacingMode;
  isCameraSwitching: boolean;
  mediaError: string | null;
  manualPairing: ManualPairingState;
  onCreateOffer: () => Promise<string | null>;
  onAcceptOfferCreateAnswer: (offerCode: string) => Promise<string | null>;
  onApplyAnswer: (answerCode: string) => Promise<boolean>;
  onResetManual: () => void;
  onSetCameraFacing: (target: FacingMode) => Promise<MediaStream | null>;
  onFlipCamera: () => Promise<void>;
  onRetryLocalMedia: () => Promise<void>;
}

const LAN_SIGNALING_SNIPPET = `// signaling-server.mjs — Jalankan di tablet Host / mini PC (192.168.1.10)
// npm init -y && npm i ws && node signaling-server.mjs
import { WebSocketServer } from 'ws';

const wss = new WebSocketServer({ host: '0.0.0.0', port: 8080 });
const peers = new Set();

wss.on('connection', (ws) => {
  peers.add(ws);
  ws.on('message', (data) => {
    const text = data.toString();
    for (const client of peers) {
      if (client !== ws && client.readyState === 1) {
        client.send(text);
      }
    }
  });
  ws.on('close', () => {
    peers.delete(ws);
    const bye = JSON.stringify({ type: 'peer-left' });
    for (const client of peers) {
      if (client.readyState === 1) client.send(bye);
    }
  });
});

console.log('VIDCOMM 421 LAN Signaling aktif di ws://0.0.0.0:8080');`;

export const QrPairingModal: React.FC<QrPairingModalProps> = ({
  open,
  onClose,
  role,
  onRoleChange,
  hostDisplay,
  mixedContentBlocked,
  linkActive,
  localStream,
  facingMode,
  isCameraSwitching,
  mediaError,
  manualPairing,
  onCreateOffer,
  onAcceptOfferCreateAnswer,
  onApplyAnswer,
  onResetManual,
  onSetCameraFacing,
  onFlipCamera,
  onRetryLocalMedia,
}) => {
  const [tab, setTab] = useState<'qr' | 'server'>('qr');
  const [copiedServer, setCopiedServer] = useState(false);

  useEffect(() => {
    if (linkActive && open && tab === 'qr') {
      const id = window.setTimeout(() => onClose(), 850);
      return () => window.clearTimeout(id);
    }
  }, [linkActive, open, tab, onClose]);

  const copyServerScript = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(LAN_SIGNALING_SNIPPET);
      setCopiedServer(true);
      window.setTimeout(() => setCopiedServer(false), 1800);
    } catch {
      // ignore
    }
  }, []);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92dvh] flex flex-col rounded-xl bg-[#07100b] border border-emerald-500/45 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-emerald-500/25 bg-[#0b1811]">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-5 h-5 text-amber-300 shrink-0" />
            <h2
              id="qr-modal-title"
              className="font-display font-bold uppercase tracking-[0.06em] text-sm sm:text-base text-white truncate"
            >
              DIRECT QR / SERVER LAN OFFLINE
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel pairing"
            className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-700 hover:border-slate-500 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switch Tabs */}
        <div className="px-4 pt-2.5 pb-2 border-b border-slate-800/80">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-950 border border-slate-800">
            <button
              type="button"
              onClick={() => setTab('qr')}
              className={`min-h-[36px] px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                tab === 'qr'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/45'
                  : 'text-slate-400 hover:text-slate-100 border border-transparent'
              }`}
            >
              Direct QR Offline (PWA)
            </button>
            <button
              type="button"
              onClick={() => setTab('server')}
              className={`min-h-[36px] px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                tab === 'server'
                  ? 'bg-slate-800 text-amber-200 border border-amber-400/45'
                  : 'text-slate-400 hover:text-slate-100 border border-transparent'
              }`}
            >
              Auto-WS Server / APK Capacitor
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto tactical-scroll p-3.5 sm:p-4">
          {tab === 'qr' ? (
            <DirectQrPairingPanel
              role={role}
              onRoleChange={onRoleChange}
              hostDisplay={hostDisplay}
              mixedContentBlocked={mixedContentBlocked}
              linkActive={linkActive}
              localStream={localStream}
              facingMode={facingMode}
              isCameraSwitching={isCameraSwitching}
              mediaError={mediaError}
              manualPairing={manualPairing}
              onCreateOffer={onCreateOffer}
              onAcceptOfferCreateAnswer={onAcceptOfferCreateAnswer}
              onApplyAnswer={onApplyAnswer}
              onResetManual={onResetManual}
              onSetCameraFacing={onSetCameraFacing}
              onFlipCamera={onFlipCamera}
              onRetryLocalMedia={onRetryLocalMedia}
            />
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-slate-300 leading-relaxed">
                Pemeriksaan WebSocket <span className="font-mono text-emerald-300">ws://{hostDisplay}</span>{' '}
                berjalan <strong>senyap di latar belakang</strong> tanpa memunculkan error di PWA
                HTTPS. Saat dibungkus menjadi <strong>APK Android Capacitor</strong> (atau dijalankan
                di HTTP lokal dengan relay berikut), mode <em>zero-click auto-connect</em> langsung
                mengambil alih otomatis:
              </p>

              <div className="rounded-lg border border-slate-800 bg-slate-950 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
                  <span className="flex items-center gap-1.5 font-mono text-[11px] text-slate-300">
                    <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                    signaling-server.mjs (port 8080)
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyServerScript()}
                    className="px-2.5 py-1 rounded border border-slate-700 hover:border-emerald-400/60 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                  >
                    {copiedServer ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedServer ? 'Tersalin' : 'Salin Skrip'}</span>
                  </button>
                </div>
                <pre className="p-3 overflow-x-auto font-mono text-[10.5px] leading-relaxed text-slate-200">
                  {LAN_SIGNALING_SNIPPET}
                </pre>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Untuk native Android WebSocket server di dalam APK Capacitor, hubungkan langsung ke{' '}
                <span className="font-mono text-amber-200">
                  window.__CAPACITOR_VIDCOMM_BRIDGE__
                </span>{' '}
                (<span className="font-mono">send</span> &amp;{' '}
                <span className="font-mono">subscribe</span>).
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-800 bg-[#060d09]">
          <button
            type="button"
            onClick={onResetManual}
            className="min-h-[34px] px-3 rounded-lg border border-slate-700 hover:border-slate-500 text-slate-300 hover:text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Sesi Pairing</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[34px] px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
