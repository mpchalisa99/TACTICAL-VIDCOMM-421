import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  Camera,
  Check,
  Copy,
  Link2,
  Loader2,
  QrCode,
  RotateCcw,
  Terminal,
  X,
} from 'lucide-react';
import type { CabinRole, ManualPairingState } from '../hooks/useTacticalVidcomm';

interface QrPairingModalProps {
  open: boolean;
  onClose: () => void;
  role: CabinRole;
  hostDisplay: string;
  linkActive: boolean;
  manualPairing: ManualPairingState;
  onCreateOffer: () => Promise<string | null>;
  onAcceptOfferCreateAnswer: (offerCode: string) => Promise<string | null>;
  onApplyAnswer: (answerCode: string) => Promise<boolean>;
  onResetManual: () => void;
}

type ModalTab = 'host' | 'client' | 'server';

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

interface QrCanvasProps {
  value: string;
  caption: string;
}

const QrCanvas: React.FC<QrCanvasProps> = ({ value, caption }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [qrTooLarge, setQrTooLarge] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;

    let cancelled = false;
    setQrTooLarge(false);

    QRCode.toCanvas(canvas, value, {
      errorCorrectionLevel: 'L',
      margin: 2,
      width: 240,
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    }).catch(() => {
      if (!cancelled) setQrTooLarge(true);
    });

    return () => {
      cancelled = true;
    };
  }, [value]);

  if (qrTooLarge) {
    return (
      <div className="rounded-lg border border-amber-500/40 bg-amber-950/25 p-3 text-xs text-amber-200">
        SDP perangkat ini melebihi kapasitas 1 QR tunggal ({value.length} karakter). Gunakan tombol{' '}
        <strong>Salin Kode</strong> di samping untuk tukar kode teks secara offline.
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center">
      <div className="rounded-lg bg-white p-2 shadow-lg">
        <canvas ref={canvasRef} className="block w-[200px] h-[200px] sm:w-[228px] sm:h-[228px]" />
      </div>
      <span className="mt-1.5 font-mono text-[10px] text-slate-400">
        {caption} · {value.length} byte
      </span>
    </div>
  );
};

interface InlineQrScannerProps {
  onDetected: (code: string) => void;
  onCancel: () => void;
}

const InlineQrScanner: React.FC<InlineQrScannerProps> = ({ onDetected, onCancel }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let rafId = 0;
    let stream: MediaStream | null = null;

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setScanError('Kamera tidak tersedia pada browser ini.');
        return;
      }
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }

        const tick = () => {
          if (!active) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) {
            const w = v.videoWidth;
            const h = v.videoHeight;
            if (w > 0 && h > 0) {
              if (c.width !== w) c.width = w;
              if (c.height !== h) c.height = h;
              const ctx = c.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, w, h);
                const imageData = ctx.getImageData(0, 0, w, h);
                const result = jsQR(imageData.data, w, h, {
                  inversionAttempts: 'dontInvert',
                });
                if (result?.data && result.data.trim().length > 10) {
                  active = false;
                  onDetected(result.data.trim());
                  return;
                }
              }
            }
          }
          rafId = window.requestAnimationFrame(tick);
        };

        rafId = window.requestAnimationFrame(tick);
      } catch {
        setScanError('Gagal membuka kamera scanner. Tempel kode teks secara manual.');
      }
    };

    void start();

    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onDetected]);

  return (
    <div className="rounded-lg border border-emerald-500/50 bg-black overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 bg-slate-900/90 border-b border-slate-800">
        <span className="font-mono text-[11px] text-emerald-300">
          Arahkan kamera ke QR tablet lawan
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs text-slate-300 hover:text-white px-2 py-0.5 rounded border border-slate-700 cursor-pointer"
        >
          Tutup Scan
        </button>
      </div>
      {scanError ? (
        <div className="p-4 text-xs text-rose-300 text-center">{scanError}</div>
      ) : (
        <div className="relative aspect-video max-h-[240px] w-full bg-black">
          <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
          <div
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
            aria-hidden="true"
          >
            <div className="w-40 h-40 border-2 border-emerald-400/80 rounded-lg shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
          </div>
          <canvas ref={canvasRef} className="hidden" />
        </div>
      )}
    </div>
  );
};

export const QrPairingModal: React.FC<QrPairingModalProps> = ({
  open,
  onClose,
  role,
  hostDisplay,
  linkActive,
  manualPairing,
  onCreateOffer,
  onAcceptOfferCreateAnswer,
  onApplyAnswer,
  onResetManual,
}) => {
  const [tab, setTab] = useState<ModalTab>(role === 'host' ? 'host' : 'client');
  const [answerInput, setAnswerInput] = useState('');
  const [offerInput, setOfferInput] = useState('');
  const [scanningTarget, setScanningTarget] = useState<'offer' | 'answer' | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTab(role === 'host' ? 'host' : 'client');
      setScanningTarget(null);
    }
  }, [open, role]);

  useEffect(() => {
    if (linkActive && open && tab !== 'server') {
      const timer = window.setTimeout(() => {
        onClose();
      }, 900);
      return () => window.clearTimeout(timer);
    }
  }, [linkActive, open, tab, onClose]);

  const handleCopy = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Fallback selection copy
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    }
  }, []);

  const handlePaste = useCallback(async (setter: (v: string) => void) => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setter(text.trim());
    } catch {
      // Clipboard read may require permission; manual Ctrl+V / long-press paste works
    }
  }, []);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-pairing-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-xl bg-slate-950 border border-emerald-500/40 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <QrCode className="w-5 h-5 text-amber-300 shrink-0" />
            <div className="min-w-0">
              <h2
                id="qr-pairing-title"
                className="font-display font-bold uppercase tracking-[0.06em] text-sm sm:text-base text-slate-100 truncate"
              >
                QR / Kode Pairing Cepat (Offline)
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Koneksi WebRTC LAN murni di Chrome tanpa server WebSocket lokal
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel pairing"
            className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-800 hover:border-slate-600 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Segmented Tabs */}
        <div className="px-4 sm:px-5 pt-3 pb-2 border-b border-slate-800/80">
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-900 border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setTab('host');
                setScanningTarget(null);
              }}
              className={`min-h-[38px] px-2 rounded-md text-[11px] sm:text-xs font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                tab === 'host'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/45'
                  : 'text-slate-400 hover:text-slate-100 border border-transparent'
              }`}
            >
              1. Host (Offer)
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('client');
                setScanningTarget(null);
              }}
              className={`min-h-[38px] px-2 rounded-md text-[11px] sm:text-xs font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                tab === 'client'
                  ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/45'
                  : 'text-slate-400 hover:text-slate-100 border border-transparent'
              }`}
            >
              2. Client (Answer)
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('server');
                setScanningTarget(null);
              }}
              className={`min-h-[38px] px-2 rounded-md text-[11px] sm:text-xs font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                tab === 'server'
                  ? 'bg-slate-800 text-amber-200 border border-amber-400/40'
                  : 'text-slate-400 hover:text-slate-100 border border-transparent'
              }`}
            >
              Server LAN / APK
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto tactical-scroll p-4 sm:p-5 space-y-4">
          {linkActive && tab !== 'server' && (
            <div className="rounded-lg border border-emerald-400/60 bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>LINK ACTIVE • Jalur video LAN P2P sudah terhubung.</span>
            </div>
          )}

          {manualPairing.error && tab !== 'server' && (
            <div className="rounded-lg border border-rose-500/50 bg-rose-950/35 px-3.5 py-2.5 text-xs text-rose-200">
              {manualPairing.error}
            </div>
          )}

          {manualPairing.statusNote && !manualPairing.error && tab !== 'server' && (
            <div className="text-xs font-mono text-emerald-300/90">
              {manualPairing.statusNote}
            </div>
          )}

          {/* TAB 1: HOST (COMMAND POST — CREATE OFFER & APPLY ANSWER) */}
          {tab === 'host' && (
            <div className="space-y-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Langkah 1 — Buat Kode Offer (COMMAND POST)
                  </h3>
                  <button
                    type="button"
                    disabled={manualPairing.isBusy}
                    onClick={() => void onCreateOffer()}
                    className="min-h-[38px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                  >
                    {manualPairing.isBusy && !manualPairing.localOfferCode ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <QrCode className="w-3.5 h-3.5" />
                    )}
                    <span>{manualPairing.localOfferCode ? 'Buat Ulang Offer' : 'Buat QR Offer'}</span>
                  </button>
                </div>

                {manualPairing.localOfferCode && (
                  <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-4 pt-1 items-start">
                    <QrCanvas value={manualPairing.localOfferCode} caption="OFFER QR (VC421:O)" />
                    <div className="space-y-2 min-w-0">
                      <label className="block text-[11px] font-medium text-slate-300">
                        Kode Offer Kompak (salin jika tidak scan QR):
                      </label>
                      <textarea
                        readOnly
                        rows={5}
                        value={manualPairing.localOfferCode}
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 p-2.5 font-mono text-[10px] text-emerald-200 break-all focus:outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopy('offer', manualPairing.localOfferCode)}
                          className="min-h-[38px] px-3 rounded-lg border border-emerald-500/45 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedKey === 'offer' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedKey === 'offer' ? 'Tersalin' : 'Salin Offer'}</span>
                        </button>
                        {manualPairing.hostCandidates.length > 0 && (
                          <span className="font-mono text-[10px] text-slate-400 truncate">
                            Host: {manualPairing.hostCandidates[0]}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-slate-800 pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Langkah 2 — Scan / Tempel Answer dari CABIN FDC
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handlePaste(setAnswerInput)}
                      className="min-h-[34px] px-2.5 rounded-md border border-slate-700 hover:border-slate-500 text-slate-300 text-xs cursor-pointer"
                    >
                      Tempel
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setScanningTarget((cur) => (cur === 'answer' ? null : 'answer'))
                      }
                      className="min-h-[34px] px-2.5 rounded-md border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Scan QR</span>
                    </button>
                  </div>
                </div>

                {scanningTarget === 'answer' && (
                  <InlineQrScanner
                    onDetected={(code) => {
                      setScanningTarget(null);
                      setAnswerInput(code);
                      void onApplyAnswer(code);
                    }}
                    onCancel={() => setScanningTarget(null)}
                  />
                )}

                <textarea
                  rows={3}
                  value={answerInput}
                  onChange={(e) => setAnswerInput(e.target.value)}
                  placeholder="Tempel kode Answer (VC421:A:...) dari tablet CABIN FDC..."
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 focus:border-emerald-400 p-2.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />

                <button
                  type="button"
                  disabled={!answerInput.trim() || !manualPairing.localOfferCode || manualPairing.isBusy}
                  onClick={() => void onApplyAnswer(answerInput)}
                  className="w-full min-h-[44px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold uppercase tracking-[0.06em] flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Link2 className="w-4 h-4" />
                  <span>Hubungkan Video LAN Sekarang</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: CLIENT (CABIN FDC — ACCEPT OFFER & GENERATE ANSWER) */}
          {tab === 'client' && (
            <div className="space-y-5">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Langkah 1 — Scan / Tempel Offer dari COMMAND POST
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handlePaste(setOfferInput)}
                      className="min-h-[34px] px-2.5 rounded-md border border-slate-700 hover:border-slate-500 text-slate-300 text-xs cursor-pointer"
                    >
                      Tempel
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setScanningTarget((cur) => (cur === 'offer' ? null : 'offer'))
                      }
                      className="min-h-[34px] px-2.5 rounded-md border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-xs font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Scan QR</span>
                    </button>
                  </div>
                </div>

                {scanningTarget === 'offer' && (
                  <InlineQrScanner
                    onDetected={(code) => {
                      setScanningTarget(null);
                      setOfferInput(code);
                      void onAcceptOfferCreateAnswer(code);
                    }}
                    onCancel={() => setScanningTarget(null)}
                  />
                )}

                <textarea
                  rows={3}
                  value={offerInput}
                  onChange={(e) => setOfferInput(e.target.value)}
                  placeholder="Tempel kode Offer (VC421:O:...) dari tablet COMMAND POST..."
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 focus:border-emerald-400 p-2.5 font-mono text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />

                <button
                  type="button"
                  disabled={!offerInput.trim() || manualPairing.isBusy}
                  onClick={() => void onAcceptOfferCreateAnswer(offerInput)}
                  className="w-full min-h-[44px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold uppercase tracking-[0.06em] flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  {manualPairing.isBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <QrCode className="w-4 h-4" />
                  )}
                  <span>Proses Offer &amp; Buat QR Answer</span>
                </button>
              </div>

              {manualPairing.localAnswerCode && (
                <div className="border-t border-slate-800 pt-4 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Langkah 2 — Tunjukkan QR Answer ini ke Tablet COMMAND POST
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-4 items-start">
                    <QrCanvas value={manualPairing.localAnswerCode} caption="ANSWER QR (VC421:A)" />
                    <div className="space-y-2 min-w-0">
                      <label className="block text-[11px] font-medium text-slate-300">
                        Kode Answer Kompak:
                      </label>
                      <textarea
                        readOnly
                        rows={5}
                        value={manualPairing.localAnswerCode}
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 p-2.5 font-mono text-[10px] text-amber-200 break-all focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopy('answer', manualPairing.localAnswerCode)}
                        className="min-h-[38px] px-3 rounded-lg border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedKey === 'answer' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === 'answer' ? 'Tersalin' : 'Salin Answer'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: LAN WEBSOCKET SERVER & CAPACITOR BRIDGE REFERENCE */}
          {tab === 'server' && (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs text-slate-300 leading-relaxed">
                  Untuk <strong>zero-click auto-connect</strong> setiap 2 detik di jaringan Wi-Fi AP
                  lokal (<span className="font-mono text-emerald-300">ws://{hostDisplay}</span>),
                  jalankan relay WebSocket ringan berikut di Termux Android Host atau mini PC, atau
                  hubungkan via native APK bridge{' '}
                  <span className="font-mono text-amber-200">window.__CAPACITOR_VIDCOMM_BRIDGE__</span>.
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-900/95 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
                  <span className="flex items-center gap-1.5 font-mono text-[11px] text-slate-300">
                    <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                    signaling-server.mjs (port 8080)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('server', LAN_SIGNALING_SNIPPET)}
                    className="px-2.5 py-1 rounded border border-slate-700 hover:border-emerald-400/60 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === 'server' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedKey === 'server' ? 'Tersalin' : 'Salin Skrip'}</span>
                  </button>
                </div>
                <pre className="p-3 overflow-x-auto font-mono text-[10.5px] leading-relaxed text-slate-200">
                  {LAN_SIGNALING_SNIPPET}
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-t border-slate-800 bg-slate-950">
          <button
            type="button"
            onClick={() => {
              setAnswerInput('');
              setOfferInput('');
              setScanningTarget(null);
              onResetManual();
            }}
            className="min-h-[38px] px-3 rounded-lg border border-slate-700 hover:border-slate-500 text-slate-300 hover:text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Kembali ke Auto-Scan WS</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
