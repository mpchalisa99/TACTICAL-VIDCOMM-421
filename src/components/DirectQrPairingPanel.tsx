import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import QRCode from 'qrcode';
import {
  Camera,
  Check,
  ClipboardPaste,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  QrCode,
  RefreshCw,
  ScanLine,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import type {
  CabinRole,
  FacingMode,
  ManualPairingState,
} from '../hooks/useTacticalVidcomm';

export interface UltraClearQrCanvasProps {
  value: string;
  label: string;
  /** Minimum 280px by default so modules are huge & scanned in milliseconds */
  sizePx?: number;
  onZoom?: () => void;
}

export const UltraClearQrCanvas: React.FC<UltraClearQrCanvasProps> = ({
  value,
  label,
  sizePx = 280,
  onZoom,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [qrTooLarge, setQrTooLarge] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;

    let cancelled = false;
    setQrTooLarge(false);

    QRCode.toCanvas(canvas, value, {
      errorCorrectionLevel: 'L',
      margin: 4,
      width: sizePx,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    }).catch(() => {
      if (!cancelled) setQrTooLarge(true);
    });

    return () => {
      cancelled = true;
    };
  }, [value, sizePx]);

  if (qrTooLarge) {
    return (
      <div className="rounded-lg border border-amber-400/55 bg-amber-950/35 p-3 text-xs text-amber-200 leading-snug text-center max-w-[280px]">
        SDP terlalu panjang ({value.length} char). Gunakan tombol{' '}
        <strong>BAGIKAN / SALIN KODE</strong> di bawah via Bluetooth / Nearby Share.
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center shrink-0">
      <button
        type="button"
        onClick={onZoom}
        title="Ketuk untuk memperbesar QR Code layar penuh"
        aria-label={`Perbesar ${label}`}
        className={`group relative rounded-xl bg-[#FFFFFF] p-1 shadow-[0_8px_28px_rgba(0,0,0,0.85)] border-2 border-emerald-400/75 hover:border-amber-400 transition-colors overflow-hidden ${
          onZoom ? 'cursor-pointer' : 'cursor-default'
        }`}
      >
        <canvas
          ref={canvasRef}
          width={sizePx}
          height={sizePx}
          className={`block qr-crisp-canvas bg-[#FFFFFF] ${
            sizePx >= 320
              ? 'w-[300px] h-[300px] sm:w-[340px] sm:h-[340px]'
              : 'min-w-[280px] min-h-[280px] w-[280px] h-[280px]'
          }`}
        />
        {onZoom && (
          <span className="pointer-events-none absolute top-2 right-2 rounded-md bg-black/75 text-white p-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
            <Maximize2 className="w-3.5 h-3.5" />
          </span>
        )}
      </button>
      <span className="mt-1.5 font-mono tabular-nums text-[10px] text-emerald-200/85">
        {label} · {value.length} char (LZ-String · ECC L)
      </span>
    </div>
  );
};

interface Html5QrScannerBoxProps {
  expectedType: 'offer' | 'answer';
  hintLabel: string;
  onReleaseLocalCamera: () => Promise<void>;
  onResumeLocalCamera: (target?: FacingMode) => Promise<MediaStream | null>;
  onDetected: (code: string) => Promise<void> | void;
  onClose: () => void;
}

/**
 * Responsive QR scanner powered by `html5-qrcode`:
 * - Uses rear camera (`facingMode: "environment"`, with graceful front/default fallback)
 * - Runs at `fps: 15`
 * - Strictly releases local video call camera BEFORE starting scanner
 * - Strictly awaits `scanner.stop()` + `scanner.clear()` BEFORE restarting video call camera
 *   so Android / Poco / Xiaomi MIUI / HyperOS never throws `NotReadableError`.
 */
const Html5QrScannerBox: React.FC<Html5QrScannerBoxProps> = ({
  expectedType,
  hintLabel,
  onReleaseLocalCamera,
  onResumeLocalCamera,
  onDetected,
  onClose,
}) => {
  const reactId = useId();
  const containerId = `vidcomm-qr-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const stoppingRef = useRef(false);
  const handledRef = useRef(false);
  const resumedRef = useRef(false);

  const [status, setStatus] = useState<'starting' | 'scanning' | 'stopping' | 'error'>(
    'starting'
  );
  const [errorText, setErrorText] = useState<string | null>(null);
  const [wrongQrNotice, setWrongQrNotice] = useState<string | null>(null);

  const onReleaseRef = useRef(onReleaseLocalCamera);
  const onResumeRef = useRef(onResumeLocalCamera);
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onReleaseRef.current = onReleaseLocalCamera;
    onResumeRef.current = onResumeLocalCamera;
    onDetectedRef.current = onDetected;
    onCloseRef.current = onClose;
  }, [onReleaseLocalCamera, onResumeLocalCamera, onDetected, onClose]);

  const stopScannerCompletely = useCallback(async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    const instance = scannerRef.current;
    scannerRef.current = null;

    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
      } catch {
        // Already stopped or camera detached
      }
      try {
        instance.clear();
      } catch {
        // Safe cleanup
      }
    }
  }, []);

  const resumeCallCameraOnce = useCallback(async () => {
    if (resumedRef.current) return;
    resumedRef.current = true;
    await onResumeRef.current();
  }, []);

  const handleManualStop = useCallback(async () => {
    setStatus('stopping');
    await stopScannerCompletely();
    await resumeCallCameraOnce();
    onCloseRef.current();
  }, [stopScannerCompletely, resumeCallCameraOnce]);

  useEffect(() => {
    let cancelled = false;
    stoppingRef.current = false;
    handledRef.current = false;
    resumedRef.current = false;

    const expectedPrefix = expectedType === 'offer' ? 'VC421:O:' : 'VC421:A:';
    const oppositePrefix = expectedType === 'offer' ? 'VC421:A:' : 'VC421:O:';

    const boot = async () => {
      setStatus('starting');
      setErrorText(null);
      setWrongQrNotice(null);

      // 1. Stop any active local video call camera track FIRST to eliminate Android camera conflict
      await onReleaseRef.current();
      if (cancelled) return;

      try {
        const html5Qr = new Html5Qrcode(containerId, { verbose: false });
        scannerRef.current = html5Qr;

        const scanConfig = {
          fps: 15,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
            const box = Math.max(160, Math.min(260, Math.floor(minEdge * 0.78)));
            return { width: box, height: box };
          },
          disableFlip: false,
        };

        const handleSuccess = (decodedText: string) => {
          if (cancelled || handledRef.current) return;
          const raw = decodedText.trim();
          if (!raw || raw.length < 16) return;

          if (raw.startsWith(expectedPrefix) || raw.startsWith('{')) {
            handledRef.current = true;
            setWrongQrNotice(null);
            setStatus('stopping');
            void (async () => {
              // 2. Strictly wait for scanner.stop() to finish BEFORE restarting call camera!
              await stopScannerCompletely();
              await resumeCallCameraOnce();
              await onDetectedRef.current(raw);
            })();
          } else if (raw.startsWith(oppositePrefix)) {
            setWrongQrNotice(
              expectedType === 'offer'
                ? 'Terbaca QR ANSWER — arahkan ke QR OFFER (COMMAND POST).'
                : 'Terbaca QR OFFER — arahkan ke QR ANSWER (CABIN FDC).'
            );
          }
        };

        // 3. Explicitly prefer rear camera (`facingMode: "environment"`), fallback to front/default
        try {
          await html5Qr.start(
            { facingMode: 'environment' },
            scanConfig,
            handleSuccess,
            () => {
              // Ignore per-frame decode misses at 15 fps
            }
          );
        } catch {
          if (cancelled) return;
          await html5Qr.start(
            { facingMode: 'user' },
            scanConfig,
            handleSuccess,
            () => {}
          );
        }

        if (cancelled) {
          await stopScannerCompletely();
          return;
        }
        setStatus('scanning');
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (/NotAllowedError|Permission/i.test(msg)) {
          setErrorText(
            'Izin kamera ditolak. Izinkan kamera di Chrome atau gunakan tombol Tempel Kode SDP.'
          );
        } else if (/NotFoundError|device/i.test(msg)) {
          setErrorText(
            'Kamera tidak ditemukan pada perangkat ini. Gunakan tombol Bagikan / Salin & Tempel Kode.'
          );
        } else {
          setErrorText(
            'Gagal membuka kamera belakang scanner. Tutup aplikasi kamera lain atau tempel kode SDP.'
          );
        }
        setStatus('error');
      }
    };

    void boot();

    return () => {
      cancelled = true;
      void (async () => {
        await stopScannerCompletely();
        await resumeCallCameraOnce();
      })();
    };
  }, [containerId, expectedType, stopScannerCompletely, resumeCallCameraOnce]);

  return (
    <div className="w-full max-w-[340px] mx-auto rounded-xl border-2 border-emerald-400/70 bg-black overflow-hidden shadow-[0_12px_32px_rgba(0,0,0,0.85)]">
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0b1b12] border-b border-emerald-500/35">
        <span className="flex items-center gap-1.5 font-mono text-[10.5px] text-emerald-300 truncate">
          <ScanLine className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{hintLabel}</span>
        </span>
        <button
          type="button"
          disabled={status === 'stopping'}
          onClick={() => void handleManualStop()}
          className="px-2 py-0.5 rounded bg-slate-900 border border-slate-600 hover:border-amber-400 text-[10.5px] font-medium text-slate-200 hover:text-white flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
        >
          <X className="w-3 h-3" />
          <span>Batal</span>
        </button>
      </div>

      <div className="relative w-full min-h-[250px] bg-black flex items-center justify-center overflow-hidden">
        <div
          id={containerId}
          className="vidcomm-qr-reader w-full h-[260px] bg-black overflow-hidden"
        />

        {(status === 'starting' || status === 'stopping') && (
          <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center gap-2 text-emerald-300 px-4 text-center">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span className="font-mono text-[11px]">
              {status === 'starting'
                ? 'Membuka kamera belakang (15 FPS)...'
                : 'Menutup scanner & mengaktifkan kamera call...'}
            </span>
          </div>
        )}

        {status === 'error' && (
          <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center gap-2.5 px-4 text-center">
            <Camera className="w-7 h-7 text-amber-300/80" />
            <p className="text-xs text-slate-200 leading-snug">{errorText}</p>
            <button
              type="button"
              onClick={() => void handleManualStop()}
              className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-medium text-white cursor-pointer"
            >
              Kembali ke Kode SDP
            </button>
          </div>
        )}
      </div>

      <div className="px-3 py-1.5 bg-[#08130d] border-t border-emerald-500/20 flex items-center justify-between text-[10px] font-mono text-slate-400">
        <span>Rear Cam · 15 FPS · html5-qrcode</span>
        <span className="text-emerald-300">
          {status === 'scanning' ? '● MEMINDAI' : status.toUpperCase()}
        </span>
      </div>

      {wrongQrNotice && (
        <div className="px-3 py-1.5 bg-amber-950/85 border-t border-amber-400/50 text-[10.5px] font-mono text-amber-200 text-center">
          {wrongQrNotice}
        </div>
      )}
    </div>
  );
};

async function copyTextReliable(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'true');
      ta.className = 'fixed opacity-0 pointer-events-none';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export interface DirectQrPairingPanelProps {
  role: CabinRole;
  onRoleChange: (role: CabinRole) => void;
  hostDisplay: string;
  mixedContentBlocked: boolean;
  linkActive: boolean;
  localStream: MediaStream | null;
  manualPairing: ManualPairingState;
  onCreateOffer: () => Promise<string | null>;
  onAcceptOfferCreateAnswer: (offerCode: string) => Promise<string | null>;
  onApplyAnswer: (answerCode: string) => Promise<boolean>;
  onResetManual: () => void;
  onReleaseLocalCamera: () => Promise<void>;
  onResumeLocalCamera: (target?: FacingMode) => Promise<MediaStream | null>;
  onOpenXiaomiHelp: () => void;
  embedded?: boolean;
  onMinimize?: () => void;
}

export const DirectQrPairingPanel: React.FC<DirectQrPairingPanelProps> = ({
  role,
  onRoleChange,
  hostDisplay,
  mixedContentBlocked,
  linkActive,
  localStream,
  manualPairing,
  onCreateOffer,
  onAcceptOfferCreateAnswer,
  onApplyAnswer,
  onResetManual,
  onReleaseLocalCamera,
  onResumeLocalCamera,
  onOpenXiaomiHelp,
  embedded = false,
  onMinimize,
}) => {
  const [hostScannerOpen, setHostScannerOpen] = useState(false);
  const [clientScannerOpen, setClientScannerOpen] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [zoomedQr, setZoomedQr] = useState<{ value: string; label: string } | null>(null);
  const upgradedOfferForIpv4Ref = useRef(false);

  // Step 1 (HOST): Auto-generate compressed QR Code "OFFER" when opening offline pairing
  useEffect(() => {
    if (
      role === 'host' &&
      !linkActive &&
      !manualPairing.localOfferCode &&
      !manualPairing.isBusy &&
      !manualPairing.error
    ) {
      upgradedOfferForIpv4Ref.current = false;
      void onCreateOffer();
    }
  }, [
    role,
    linkActive,
    manualPairing.localOfferCode,
    manualPairing.isBusy,
    manualPairing.error,
    onCreateOffer,
  ]);

  // Once camera/mic permission reveals concrete 192.168.x.x IPv4 host candidates,
  // auto-refresh the Host Offer QR once so local Wi-Fi AP routing is 100% direct.
  useEffect(() => {
    if (
      role === 'host' &&
      !linkActive &&
      !hostScannerOpen &&
      !upgradedOfferForIpv4Ref.current &&
      localStream &&
      localStream.getTracks().length > 0 &&
      manualPairing.localOfferCode &&
      !manualPairing.isBusy &&
      !manualPairing.hostCandidates.some((c) => /^\d{1,3}(\.\d{1,3}){3}:/.test(c))
    ) {
      upgradedOfferForIpv4Ref.current = true;
      void onCreateOffer();
    }
  }, [
    role,
    linkActive,
    hostScannerOpen,
    localStream,
    manualPairing.localOfferCode,
    manualPairing.isBusy,
    manualPairing.hostCandidates,
    onCreateOffer,
  ]);

  useEffect(() => {
    setHostScannerOpen(false);
    setClientScannerOpen(false);
    setShowPasteBox(false);
    setPasteText('');
    setZoomedQr(null);
  }, [role]);

  useEffect(() => {
    if (linkActive) {
      setHostScannerOpen(false);
      setClientScannerOpen(false);
      setZoomedQr(null);
    }
  }, [linkActive]);

  // "BAGIKAN / SALIN KODE" — Native Share Sheet (Bluetooth / Nearby Share / Wi-Fi Direct) + Clipboard Copy
  const handleShareOrCopy = useCallback(async (label: string, code: string) => {
    const copied = await copyTextReliable(code);

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `TACTICAL-VIDCOMM 421 • ${label}`,
          text: code,
        });
        setShareFeedback('Kode dibagikan & tersalin!');
        window.setTimeout(() => setShareFeedback(null), 2200);
        return;
      } catch (err) {
        const domErr = err as DOMException | undefined;
        // AbortError = user closed share sheet; clipboard still holds the copied code!
        if (domErr?.name === 'AbortError' && copied) {
          setShareFeedback('Kode tersalin ke clipboard!');
          window.setTimeout(() => setShareFeedback(null), 2200);
          return;
        }
      }
    }

    setShareFeedback(copied ? 'Kode tersalin ke clipboard!' : 'Gagal menyalin kode.');
    window.setTimeout(() => setShareFeedback(null), 2200);
  }, []);

  const handleQuickPaste = useCallback(async () => {
    setShowPasteBox(true);
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (clip) setPasteText(clip);
    } catch {
      // Allow manual long-press paste inside input box
    }
  }, []);

  const handleApplyPasted = useCallback(async () => {
    const trimmed = pasteText.trim();
    if (!trimmed) return;
    if (role === 'host') {
      const ok = await onApplyAnswer(trimmed);
      if (ok) {
        setShowPasteBox(false);
        setPasteText('');
        setHostScannerOpen(false);
      }
    } else {
      const code = await onAcceptOfferCreateAnswer(trimmed);
      if (code) {
        setShowPasteBox(false);
        setPasteText('');
        setClientScannerOpen(false);
      }
    }
  }, [pasteText, role, onApplyAnswer, onAcceptOfferCreateAnswer]);

  const activeCode =
    role === 'host' ? manualPairing.localOfferCode : manualPairing.localAnswerCode;

  return (
    <>
      <div
        className={`w-full rounded-xl bg-[#07120c]/94 backdrop-blur-md border border-emerald-500/45 shadow-[0_18px_46px_rgba(0,0,0,0.88)] text-left overflow-hidden flex flex-col ${
          embedded ? 'max-w-[680px] max-h-full' : ''
        }`}
      >
        {/* Top Tactical Panel Header */}
        <div className="px-3.5 sm:px-4 py-2 bg-[#0c1d13]/95 border-b border-emerald-500/35 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-4 h-4 text-amber-300 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display font-bold uppercase tracking-[0.06em] text-[12.5px] sm:text-[14px] text-white leading-none truncate">
                OFFLINE PAIRING (TANPA SERVER)
              </h2>
              <p className="mt-0.5 font-mono text-[9.5px] text-emerald-300/80 truncate">
                QR Ultra-Jelas 280px • LZ-String SDP • LAN Host Only
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenXiaomiHelp}
              title="Info izin PWA untuk HP Poco / Xiaomi (MIUI / HyperOS)"
              className="h-7 px-2 rounded border border-amber-400/50 bg-amber-500/12 hover:bg-amber-500/25 text-amber-200 text-[10px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Smartphone className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">Poco/Xiaomi</span>
            </button>

            {embedded && onMinimize && (
              <button
                type="button"
                onClick={onMinimize}
                title="Perkecil panel pairing ke radar standby"
                aria-label="Perkecil panel pairing"
                className="h-7 px-2 rounded border border-slate-700 hover:border-emerald-400/60 bg-slate-950/80 text-slate-300 hover:text-white text-[10px] font-mono flex items-center gap-1 cursor-pointer"
              >
                <Minimize2 className="w-3 h-3" />
                <span className="hidden sm:inline">Radar</span>
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="p-3 sm:p-4 space-y-3 overflow-y-auto tactical-scroll">
          {/* Quick Role Selector */}
          <div
            className="grid grid-cols-2 gap-1.5"
            role="group"
            aria-label="Pilih Role Tablet"
          >
            <button
              type="button"
              onClick={() => onRoleChange('host')}
              className={`min-h-[38px] px-2.5 rounded-md border font-display font-semibold uppercase tracking-[0.04em] text-[11px] sm:text-xs transition-colors cursor-pointer whitespace-nowrap truncate ${
                role === 'host'
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                  : 'bg-slate-950/80 border-slate-700/85 text-slate-400 hover:text-slate-100 hover:border-slate-500'
              }`}
            >
              1. COMMAND POST (HOST)
            </button>
            <button
              type="button"
              onClick={() => onRoleChange('client')}
              className={`min-h-[38px] px-2.5 rounded-md border font-display font-semibold uppercase tracking-[0.04em] text-[11px] sm:text-xs transition-colors cursor-pointer whitespace-nowrap truncate ${
                role === 'client'
                  ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                  : 'bg-slate-950/80 border-slate-700/85 text-slate-400 hover:text-slate-100 hover:border-slate-500'
              }`}
            >
              2. CABIN FDC (CLIENT)
            </button>
          </div>

          {linkActive && (
            <div className="rounded-md border border-emerald-400/65 bg-emerald-950/50 px-3 py-2 text-xs font-medium text-emerald-200 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>LINK ACTIVE • Video 2 arah LAN P2P terhubung!</span>
            </div>
          )}

          {manualPairing.error && (
            <div className="rounded-md border border-amber-400/60 bg-amber-950/40 px-3 py-2 text-[11px] text-amber-200 flex items-center justify-between gap-2">
              <span>{manualPairing.error}</span>
              <button
                type="button"
                onClick={() =>
                  role === 'host' ? void onCreateOffer() : onResetManual()
                }
                className="shrink-0 underline font-semibold text-amber-100 hover:text-white cursor-pointer"
              >
                Ulang
              </button>
            </div>
          )}

          {/* ==================== MODE HOST (COMMAND POST) ==================== */}
          {role === 'host' && (
            <div className="space-y-3">
              {hostScannerOpen ? (
                <Html5QrScannerBox
                  expectedType="answer"
                  hintLabel="Pindai QR ANSWER di layar CABIN FDC"
                  onReleaseLocalCamera={onReleaseLocalCamera}
                  onResumeLocalCamera={onResumeLocalCamera}
                  onDetected={async (code) => {
                    setHostScannerOpen(false);
                    setPasteText('');
                    await onApplyAnswer(code);
                  }}
                  onClose={() => setHostScannerOpen(false)}
                />
              ) : (
                <div className="flex flex-col md:flex-row items-center md:items-start gap-4 rounded-xl bg-[#040b07]/90 border border-emerald-500/30 p-3 sm:p-4">
                  {/* Large Ultra-Clear 280x280px Pure White/Black QR OFFER */}
                  <div className="flex flex-col items-center shrink-0">
                    {manualPairing.localOfferCode ? (
                      <UltraClearQrCanvas
                        value={manualPairing.localOfferCode}
                        label="QR OFFER (HOST)"
                        sizePx={280}
                        onZoom={() =>
                          setZoomedQr({
                            value: manualPairing.localOfferCode,
                            label: 'QR OFFER — COMMAND POST (HOST)',
                          })
                        }
                      />
                    ) : (
                      <div className="w-[280px] h-[280px] rounded-xl border-2 border-dashed border-emerald-500/45 bg-slate-950/90 flex flex-col items-center justify-center gap-2 px-4 text-center">
                        <Loader2 className="w-7 h-7 text-emerald-400 animate-spin" />
                        <span className="font-mono text-xs text-emerald-200/85">
                          Menyaring kandidat LAN (192.168.x.x) &amp; mengompresi SDP...
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Right Column Instructions + Step 2 Scan Button */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-3 w-full">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-bold uppercase tracking-[0.05em] text-sm text-emerald-300">
                          LANGKAH 1 • TUNJUKKAN QR OFFER
                        </span>
                        <button
                          type="button"
                          disabled={manualPairing.isBusy}
                          onClick={() => void onCreateOffer()}
                          title="Buat ulang QR Offer"
                          className="p-1.5 rounded-md border border-slate-700 hover:border-emerald-400 text-slate-300 hover:text-emerald-200 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${manualPairing.isBusy ? 'animate-spin' : ''}`}
                          />
                        </button>
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">
                        1. Pindai QR putih di samping menggunakan tablet{' '}
                        <strong>CABIN FDC (CLIENT)</strong>.<br />
                        2. Setelah FDC menampilkan <strong>QR ANSWER</strong>, ketuk tombol di
                        bawah untuk memindai balik — video call 2 arah langsung aktif!
                      </p>

                      {manualPairing.hostCandidates.length > 0 && (
                        <p className="font-mono tabular-nums text-[10.5px] text-emerald-300/90 break-all">
                          IP LAN: {manualPairing.hostCandidates[0]}
                          {manualPairing.gatheringComplete ? ' ✓ Lengkap' : ''}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2 pt-1">
                      <button
                        type="button"
                        disabled={!manualPairing.localOfferCode || manualPairing.isBusy}
                        onClick={() => setHostScannerOpen(true)}
                        className="w-full min-h-[46px] px-4 rounded-full pill-btn-emerald border border-emerald-300/75 text-white font-display font-bold uppercase tracking-[0.06em] text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 transition-transform active:scale-[0.98]"
                      >
                        <ScanLine className="w-4 h-4 sm:w-5 sm:h-5" />
                        <span>SCAN QR ANSWER (FDC)</span>
                      </button>

                      {activeCode && (
                        <button
                          type="button"
                          onClick={() => void handleShareOrCopy('OFFER HOST', activeCode)}
                          className="w-full min-h-[40px] px-3.5 rounded-lg border border-amber-400/60 bg-amber-500/15 hover:bg-amber-500/25 text-amber-100 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                        >
                          {shareFeedback ? (
                            <Check className="w-4 h-4 text-emerald-300" />
                          ) : (
                            <Share2 className="w-4 h-4 text-amber-300" />
                          )}
                          <span>
                            {shareFeedback || 'BAGIKAN / SALIN KODE'}
                          </span>
                        </button>
                      )}

                      <p className="text-[10px] text-slate-400 leading-tight text-center">
                        Bisa kirim via Bluetooth / Nearby Share / Wi-Fi Direct tanpa scan kamera
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== MODE CLIENT (CABIN FDC) ==================== */}
          {role === 'client' && (
            <div className="space-y-3">
              {manualPairing.localAnswerCode ? (
                /* Step 2B: Ultra-Clear 280x280px Pure White/Black QR ANSWER */
                <div className="flex flex-col md:flex-row items-center md:items-start gap-4 rounded-xl bg-[#040b07]/90 border border-amber-400/50 p-3 sm:p-4">
                  <UltraClearQrCanvas
                    value={manualPairing.localAnswerCode}
                    label="QR ANSWER (FDC)"
                    sizePx={280}
                    onZoom={() =>
                      setZoomedQr({
                        value: manualPairing.localAnswerCode,
                        label: 'QR ANSWER — CABIN FDC (CLIENT)',
                      })
                    }
                  />

                  <div className="flex-1 min-w-0 space-y-3 w-full text-center md:text-left">
                    <div className="space-y-1.5">
                      <div className="font-display font-bold uppercase tracking-[0.05em] text-sm sm:text-base text-amber-200">
                        QR ANSWER SIAP DIPINDAI!
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        Arahkan layar tablet <strong>CABIN FDC</strong> ini ke kamera belakang{' '}
                        <strong>COMMAND POST (HOST)</strong>, atau ketuk tombol bagikan di bawah.
                        Video 2 arah akan aktif otomatis.
                      </p>
                      {manualPairing.hostCandidates.length > 0 && (
                        <p className="font-mono tabular-nums text-[10.5px] text-emerald-300/90 break-all">
                          IP LAN: {manualPairing.hostCandidates[0]}
                          {manualPairing.gatheringComplete ? ' ✓ Lengkap' : ''}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() =>
                          void handleShareOrCopy('ANSWER FDC', manualPairing.localAnswerCode)
                        }
                        className="w-full min-h-[42px] px-4 rounded-lg border border-amber-400/65 bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                      >
                        {shareFeedback ? (
                          <Check className="w-4 h-4 text-emerald-300" />
                        ) : (
                          <Share2 className="w-4 h-4 text-amber-300" />
                        )}
                        <span>{shareFeedback || 'BAGIKAN / SALIN KODE'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onResetManual();
                          setClientScannerOpen(true);
                        }}
                        className="w-full min-h-[38px] px-3 rounded-lg border border-slate-700 hover:border-emerald-400 text-slate-200 hover:text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Scan Ulang QR Host</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : manualPairing.isBusy ? (
                <div className="rounded-xl bg-[#040b07]/90 border border-emerald-500/35 py-10 px-4 flex flex-col items-center gap-2.5 text-center">
                  <Loader2 className="w-7 h-7 text-emerald-400 animate-spin" />
                  <span className="font-display font-semibold uppercase tracking-wide text-sm text-emerald-200">
                    Membuat QR ANSWER Ultra-Jelas...
                  </span>
                  <span className="font-mono text-[10.5px] text-slate-400">
                    Menyaring kandidat IP lokal (192.168.x.x) &amp; mengompresi LZ-String
                  </span>
                </div>
              ) : clientScannerOpen ? (
                <Html5QrScannerBox
                  expectedType="offer"
                  hintLabel="Pindai QR OFFER di layar COMMAND POST"
                  onReleaseLocalCamera={onReleaseLocalCamera}
                  onResumeLocalCamera={onResumeLocalCamera}
                  onDetected={async (code) => {
                    setClientScannerOpen(false);
                    setPasteText('');
                    await onAcceptOfferCreateAnswer(code);
                  }}
                  onClose={() => setClientScannerOpen(false)}
                />
              ) : (
                <div className="rounded-xl bg-[#040b07]/90 border border-emerald-500/30 p-5 flex flex-col items-center text-center gap-3">
                  <p className="text-xs text-slate-300 max-w-md leading-relaxed">
                    Pastikan kedua perangkat terhubung ke <strong>Wi-Fi Access Point lokal</strong>{' '}
                    yang sama, lalu tekan tombol di bawah untuk memindai QR OFFER pada layar{' '}
                    <strong>COMMAND POST (HOST)</strong>:
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPasteBox(false);
                      setClientScannerOpen(true);
                    }}
                    className="w-full sm:w-auto min-w-[240px] min-h-[48px] px-7 rounded-full pill-btn-emerald border border-emerald-300/75 text-white font-display font-bold uppercase tracking-[0.07em] text-sm flex items-center justify-center gap-2 cursor-pointer transition-transform active:scale-[0.98]"
                  >
                    <ScanLine className="w-5 h-5" />
                    <span>SCAN QR HOST</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Compact Backup Row: Tempel Kode SDP (from Bluetooth / Nearby Share / Wi-Fi Direct) */}
          <div className="pt-2 border-t border-emerald-500/20 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  showPasteBox ? setShowPasteBox(false) : void handleQuickPaste()
                }
                className="min-h-[32px] px-3 rounded-md border border-slate-600/85 bg-slate-900/90 hover:border-amber-400/75 text-slate-200 hover:text-amber-200 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>
                  {showPasteBox
                    ? 'Tutup Kotak Tempel'
                    : role === 'host'
                      ? 'Tempel Kode ANSWER SDP'
                      : 'Tempel Kode OFFER SDP'}
                </span>
              </button>

              <span className="font-mono text-[9.5px] text-slate-400 truncate">
                {mixedContentBlocked
                  ? `PWA HTTPS • Auto-WS APK (${hostDisplay})`
                  : `Silent WS check: ${hostDisplay}`}
              </span>
            </div>

            {showPasteBox && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
                <input
                  type="text"
                  spellCheck={false}
                  autoComplete="off"
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={
                    role === 'host'
                      ? 'Tempel kode ANSWER (VC421:A:...) dari Bluetooth / Nearby Share...'
                      : 'Tempel kode OFFER (VC421:O:...) dari Bluetooth / Nearby Share...'
                  }
                  className="flex-1 min-w-0 min-h-[38px] rounded-md bg-black/90 border border-emerald-500/45 focus:border-amber-400 px-3 font-mono text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!pasteText.trim() || manualPairing.isBusy}
                  onClick={() => void handleApplyPasted()}
                  className="min-h-[38px] px-4 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{role === 'host' ? 'Hubungkan' : 'Buat QR Answer'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Fullscreen High-Contrast White QR Lightbox */}
      {zoomedQr && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/92 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomedQr(null)}
        >
          <div
            className="flex flex-col items-center gap-3 bg-slate-950 border border-emerald-400/65 rounded-2xl p-5 shadow-2xl max-w-[95vw]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between gap-4">
              <span className="font-display font-bold uppercase tracking-wide text-sm text-amber-200">
                {zoomedQr.label}
              </span>
              <button
                type="button"
                onClick={() => setZoomedQr(null)}
                aria-label="Tutup perbesaran QR"
                className="p-1.5 rounded-lg border border-slate-700 text-slate-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <UltraClearQrCanvas
              value={zoomedQr.value}
              label="KETUK LUAR UNTUK TUTUP"
              sizePx={340}
            />
          </div>
        </div>
      )}
    </>
  );
};
