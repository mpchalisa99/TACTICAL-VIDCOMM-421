import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  Camera,
  Check,
  ClipboardPaste,
  Copy,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  QrCode,
  RefreshCw,
  ScanLine,
  SwitchCamera,
  X,
} from 'lucide-react';
import type {
  CabinRole,
  FacingMode,
  ManualPairingState,
} from '../hooks/useTacticalVidcomm';

export interface SharedQrCanvasProps {
  value: string;
  label: string;
  sizeClass?: string;
  onZoom?: () => void;
}

export const SharedQrCanvas: React.FC<SharedQrCanvasProps> = ({
  value,
  label,
  sizeClass = 'w-[144px] h-[144px] sm:w-[164px] sm:h-[164px]',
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
      margin: 3,
      width: 340,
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
      <div className="rounded-lg border border-amber-400/50 bg-amber-950/30 p-2.5 text-[11px] text-amber-200 leading-snug text-center max-w-[210px]">
        SDP melebihi 1 QR ({value.length} char). Gunakan tombol{' '}
        <strong>Salin Kode SDP</strong> di bawah.
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        onClick={onZoom}
        title="Ketuk untuk memperbesar QR Code"
        aria-label={`Perbesar ${label}`}
        className={`group relative rounded-lg bg-white p-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.7)] border-2 border-emerald-400/60 hover:border-amber-400 transition-colors ${
          onZoom ? 'cursor-pointer' : 'cursor-default'
        }`}
      >
        <canvas ref={canvasRef} className={`block rounded-sm ${sizeClass}`} />
        {onZoom && (
          <span className="pointer-events-none absolute top-1.5 right-1.5 rounded bg-slate-950/75 text-white p-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <Maximize2 className="w-3 h-3" />
          </span>
        )}
      </button>
      <span className="mt-1 font-mono tabular-nums text-[9.5px] text-emerald-200/80">
        {label} · {value.length}B
      </span>
    </div>
  );
};

interface SharedStreamQrScannerProps {
  active: boolean;
  stream: MediaStream | null;
  facingMode: FacingMode;
  isCameraSwitching: boolean;
  mediaError: string | null;
  expectedType: 'offer' | 'answer';
  hintLabel: string;
  compactHeight?: boolean;
  onDetected: (code: string) => void;
  onFlipLens: () => void;
  onRetryCamera: () => void;
  onStop?: () => void;
}

/**
 * Zero-conflict QR scanner that reuses the app's single live `localStream`
 * (never launches a competing getUserMedia call that causes NotReadableError on Android).
 * Always muted to prevent cabin acoustic feedback.
 */
const SharedStreamQrScanner: React.FC<SharedStreamQrScannerProps> = ({
  active,
  stream,
  facingMode,
  isCameraSwitching,
  mediaError,
  expectedType,
  hintLabel,
  compactHeight = false,
  onDetected,
  onFlipLens,
  onRetryCamera,
  onStop,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [wrongQrNotice, setWrongQrNotice] = useState<string | null>(null);
  const detectedRef = useRef(false);
  const onDetectedRef = useRef(onDetected);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  // Attach shared stream strictly muted
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = true;
    el.defaultMuted = true;
    el.volume = 0;
    if (active && stream) {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [active, stream]);

  // Throttled 10fps jsQR scan loop (downscaled to max 640px for fast Android decoding)
  useEffect(() => {
    if (!active || !stream || isCameraSwitching) return;

    let cancelled = false;
    let rafId = 0;
    let lastDecodeMs = 0;
    detectedRef.current = false;
    setWrongQrNotice(null);

    const expectedPrefix = expectedType === 'offer' ? 'VC421:O:' : 'VC421:A:';
    const oppositePrefix = expectedType === 'offer' ? 'VC421:A:' : 'VC421:O:';

    const loop = (now: number) => {
      if (cancelled || detectedRef.current) return;

      if (now - lastDecodeMs >= 100) {
        lastDecodeMs = now;
        const v = videoRef.current;
        const c = canvasRef.current;
        if (v && c && v.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) {
          const vw = v.videoWidth;
          const vh = v.videoHeight;
          if (vw > 0 && vh > 0) {
            const scale = vw > 640 ? 640 / vw : 1;
            const sw = Math.round(vw * scale);
            const sh = Math.round(vh * scale);
            if (c.width !== sw) c.width = sw;
            if (c.height !== sh) c.height = sh;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, sw, sh);
              const imgData = ctx.getImageData(0, 0, sw, sh);
              const decoded = jsQR(imgData.data, sw, sh, {
                inversionAttempts: 'attemptBoth',
              });
              const raw = decoded?.data?.trim();
              if (raw && raw.length > 16) {
                if (raw.startsWith(expectedPrefix) || raw.startsWith('{')) {
                  detectedRef.current = true;
                  setWrongQrNotice(null);
                  onDetectedRef.current(raw);
                  return;
                } else if (raw.startsWith(oppositePrefix)) {
                  setWrongQrNotice(
                    expectedType === 'offer'
                      ? 'Terdeteksi QR ANSWER — arahkan ke QR OFFER (HOST).'
                      : 'Terdeteksi QR OFFER — arahkan ke QR ANSWER (FDC).'
                  );
                }
              }
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [active, stream, isCameraSwitching, expectedType]);

  const hasLiveVideo = Boolean(
    stream && stream.getVideoTracks().some((t) => t.readyState === 'live')
  );

  return (
    <div className="w-full rounded-lg border border-emerald-400/55 bg-black overflow-hidden">
      <div className="flex items-center justify-between gap-1 px-2 py-1 bg-[#0a160f] border-b border-emerald-500/25">
        <span className="flex items-center gap-1 font-mono text-[9.5px] text-emerald-300 truncate">
          <ScanLine className="w-3 h-3 shrink-0" />
          <span className="truncate">{hintLabel}</span>
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={isCameraSwitching}
            onClick={onFlipLens}
            title="Ganti lensa kamera depan / belakang"
            className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-amber-400 text-[9.5px] font-mono text-slate-200 flex items-center gap-0.5 cursor-pointer disabled:opacity-50"
          >
            <SwitchCamera className="w-2.5 h-2.5 text-amber-300" />
            <span>{facingMode === 'user' ? 'DPN' : 'BLK'}</span>
          </button>
          {onStop && (
            <button
              type="button"
              onClick={onStop}
              aria-label="Hentikan pemindai"
              className="px-1 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          )}
        </div>
      </div>

      <div
        className={`relative w-full bg-black flex items-center justify-center overflow-hidden ${
          compactHeight ? 'h-[120px] sm:h-[138px]' : 'aspect-video max-h-[196px]'
        }`}
      >
        {isCameraSwitching ? (
          <div className="flex flex-col items-center gap-1 text-emerald-300">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span className="font-mono text-[10px]">Berpindah lensa...</span>
          </div>
        ) : hasLiveVideo ? (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${
                facingMode === 'user' ? 'scale-x-[-1]' : ''
              }`}
            />
            {/* Target scan frame corners */}
            <div
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
              aria-hidden="true"
            >
              <div
                className={`relative border border-emerald-400/75 rounded-md shadow-[0_0_0_9999px_rgba(0,0,0,0.34)] ${
                  compactHeight ? 'w-24 h-24 sm:w-28 sm:h-28' : 'w-32 h-32 sm:w-36 sm:h-36'
                }`}
              >
                <span className="absolute -top-0.5 -left-0.5 w-3 h-3 border-t-2 border-l-2 border-amber-300" />
                <span className="absolute -top-0.5 -right-0.5 w-3 h-3 border-t-2 border-r-2 border-amber-300" />
                <span className="absolute -bottom-0.5 -left-0.5 w-3 h-3 border-b-2 border-l-2 border-amber-300" />
                <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 border-b-2 border-r-2 border-amber-300" />
              </div>
            </div>
            <canvas ref={canvasRef} className="hidden" />
          </>
        ) : (
          <div className="px-3 text-center flex flex-col items-center gap-1.5">
            <Camera className="w-5 h-5 text-slate-500" />
            <span className="text-[10px] text-slate-300 leading-tight">
              {mediaError || 'Kamera belum aktif untuk scan QR.'}
            </span>
            <button
              type="button"
              onClick={onRetryCamera}
              className="px-2.5 py-1 rounded bg-emerald-600/80 hover:bg-emerald-500 text-white text-[10px] font-medium cursor-pointer"
            >
              Aktifkan Kamera
            </button>
          </div>
        )}
      </div>

      {wrongQrNotice && (
        <div className="px-2 py-1 bg-amber-950/75 border-t border-amber-500/40 text-[9.5px] font-mono text-amber-200 text-center">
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
  /** True when rendered embedded directly inside the main HUD radar stage */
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
  embedded = false,
  onMinimize,
}) => {
  // Host opens mini scanner automatically to receive Answer QR right next to Offer QR
  const [hostScannerOpen, setHostScannerOpen] = useState(true);
  // Client opens scanner when user taps the big "SCAN QR HOST" button
  const [clientScannerOpen, setClientScannerOpen] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [copiedType, setCopiedType] = useState<'offer' | 'answer' | null>(null);
  const [zoomedQr, setZoomedQr] = useState<{ value: string; label: string } | null>(null);
  const callFacingBeforeScanRef = useRef<FacingMode>('user');
  const upgradedOfferForIpv4Ref = useRef(false);

  // Step 1 (HOST): Automatically generate QR Code "OFFER" when offline pairing opens on Host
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

  // Once camera/mic permission is granted, Chrome exposes real 192.168.1.x IPv4 host candidates
  // instead of mDNS .local placeholders — auto-refresh Host QR once so LAN AP routing succeeds 100%.
  useEffect(() => {
    if (
      role === 'host' &&
      !linkActive &&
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
    localStream,
    manualPairing.localOfferCode,
    manualPairing.isBusy,
    manualPairing.hostCandidates,
    onCreateOffer,
  ]);

  // Reset UI helper states when switching role
  useEffect(() => {
    setShowPasteBox(false);
    setPasteText('');
    setZoomedQr(null);
    if (role === 'host') {
      setClientScannerOpen(false);
      setHostScannerOpen(true);
    } else {
      setHostScannerOpen(false);
      setClientScannerOpen(false);
    }
  }, [role]);

  // Close scanners automatically once live 2-way P2P video connects
  useEffect(() => {
    if (linkActive) {
      setHostScannerOpen(false);
      setClientScannerOpen(false);
      setZoomedQr(null);
    }
  }, [linkActive]);

  const handleCopy = useCallback(async (type: 'offer' | 'answer', value: string) => {
    const ok = await copyTextReliable(value);
    if (ok) {
      setCopiedType(type);
      window.setTimeout(() => setCopiedType(null), 1800);
    }
  }, []);

  const handleQuickPaste = useCallback(async () => {
    setShowPasteBox(true);
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (clip) {
        setPasteText(clip);
      }
    } catch {
      // Clipboard read requires user gesture or manual long-press paste inside textarea
    }
  }, []);

  // Client taps "SCAN QR HOST" -> cleanly switches to rear camera without NotReadableError
  const handleStartClientScan = useCallback(async () => {
    callFacingBeforeScanRef.current = facingMode;
    setShowPasteBox(false);
    setClientScannerOpen(true);
    if (facingMode !== 'environment') {
      await onSetCameraFacing('environment');
    }
  }, [facingMode, onSetCameraFacing]);

  // Client finishes scanning Host Offer -> immediately builds QR Answer & smoothly restores front call camera
  const handleClientOfferDetected = useCallback(
    async (offerCode: string) => {
      setClientScannerOpen(false);
      setPasteText('');
      const answerCode = await onAcceptOfferCreateAnswer(offerCode);
      if (answerCode && callFacingBeforeScanRef.current !== 'environment') {
        // Restore preferred call camera seamlessly in background so 2-way video starts face-to-face
        void onSetCameraFacing(callFacingBeforeScanRef.current);
      }
    },
    [onAcceptOfferCreateAnswer, onSetCameraFacing]
  );

  // Host finishes scanning Client Answer -> applies Answer & hands camera seamlessly to video call
  const handleHostAnswerDetected = useCallback(
    async (answerCode: string) => {
      setHostScannerOpen(false);
      setPasteText('');
      const ok = await onApplyAnswer(answerCode);
      if (ok && facingMode === 'environment' && callFacingBeforeScanRef.current === 'user') {
        void onSetCameraFacing('user');
      }
    },
    [onApplyAnswer, facingMode, onSetCameraFacing]
  );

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

  const activeQrCode =
    role === 'host' ? manualPairing.localOfferCode : manualPairing.localAnswerCode;

  return (
    <>
      <div
        className={`w-full rounded-xl bg-[#07120c]/92 backdrop-blur-md border border-emerald-500/45 shadow-[0_16px_42px_rgba(0,0,0,0.82)] text-left overflow-hidden flex flex-col ${
          embedded ? 'max-w-[560px] lg:max-w-[630px] max-h-full' : ''
        }`}
      >
        {/* Top Tactical Panel Header */}
        <div className="px-3 sm:px-4 py-2 bg-[#0c1d13]/95 border-b border-emerald-500/35 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-4 h-4 text-amber-300 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display font-bold uppercase tracking-[0.06em] text-[12.5px] sm:text-[14px] text-white leading-none truncate">
                OFFLINE PAIRING (TANPA SERVER)
              </h2>
              <p className="mt-0.5 font-mono text-[9.5px] text-emerald-300/80 truncate">
                Direct QR WebRTC • LAN Only (iceServers: [])
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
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
        <div className="p-2.5 sm:p-3.5 space-y-2.5 overflow-y-auto tactical-scroll">
          {/* Quick Role Selector */}
          <div
            className="grid grid-cols-2 gap-1.5"
            role="group"
            aria-label="Pilih Role Tablet"
          >
            <button
              type="button"
              onClick={() => onRoleChange('host')}
              className={`min-h-[36px] px-2 rounded-md border font-display font-semibold uppercase tracking-[0.04em] text-[10.5px] sm:text-[11.5px] transition-colors cursor-pointer whitespace-nowrap truncate ${
                role === 'host'
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                  : 'bg-slate-950/75 border-slate-700/85 text-slate-400 hover:text-slate-100 hover:border-slate-500'
              }`}
            >
              1. COMMAND POST (HOST)
            </button>
            <button
              type="button"
              onClick={() => onRoleChange('client')}
              className={`min-h-[36px] px-2 rounded-md border font-display font-semibold uppercase tracking-[0.04em] text-[10.5px] sm:text-[11.5px] transition-colors cursor-pointer whitespace-nowrap truncate ${
                role === 'client'
                  ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                  : 'bg-slate-950/75 border-slate-700/85 text-slate-400 hover:text-slate-100 hover:border-slate-500'
              }`}
            >
              2. CABIN FDC (CLIENT)
            </button>
          </div>

          {/* Live Gentle Feedback (Zero Red Server Error Banners!) */}
          {linkActive && (
            <div className="rounded-md border border-emerald-400/65 bg-emerald-950/50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>LINK ACTIVE • Video 2 arah LAN P2P terhubung!</span>
            </div>
          )}

          {manualPairing.error && (
            <div className="rounded-md border border-amber-400/60 bg-amber-950/40 px-2.5 py-1.5 text-[10.5px] text-amber-200 flex items-center justify-between gap-2">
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
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                {/* Step 1A: Auto-generated QR Code OFFER */}
                <div className="flex flex-col items-center rounded-lg bg-[#040b07]/85 border border-emerald-500/25 p-2.5">
                  <div className="w-full flex items-center justify-between gap-1 mb-1.5">
                    <span className="font-display font-semibold uppercase tracking-[0.04em] text-[10.5px] text-emerald-300">
                      A. QR OFFER (SCAN DARI FDC)
                    </span>
                    <button
                      type="button"
                      disabled={manualPairing.isBusy}
                      onClick={() => void onCreateOffer()}
                      title="Buat ulang QR Offer"
                      className="p-1 rounded border border-slate-700 hover:border-emerald-400 text-slate-300 hover:text-emerald-200 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${manualPairing.isBusy ? 'animate-spin' : ''}`}
                      />
                    </button>
                  </div>

                  {manualPairing.localOfferCode ? (
                    <SharedQrCanvas
                      value={manualPairing.localOfferCode}
                      label="OFFER QR"
                      sizeClass={
                        embedded
                          ? 'w-[126px] h-[126px] sm:w-[144px] sm:h-[144px]'
                          : 'w-[172px] h-[172px]'
                      }
                      onZoom={() =>
                        setZoomedQr({
                          value: manualPairing.localOfferCode,
                          label: 'QR OFFER — COMMAND POST (HOST)',
                        })
                      }
                    />
                  ) : (
                    <div className="w-[132px] h-[132px] rounded-lg border border-dashed border-emerald-500/40 bg-slate-950/80 flex flex-col items-center justify-center gap-1.5 px-2 text-center">
                      <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" />
                      <span className="font-mono text-[9.5px] text-emerald-200/80 leading-tight">
                        Mengumpulkan IP LAN lokal...
                      </span>
                    </div>
                  )}

                  {manualPairing.hostCandidates.length > 0 && (
                    <span className="mt-1 font-mono tabular-nums text-[9px] text-slate-400 truncate max-w-full">
                      ICE: {manualPairing.hostCandidates[0]}
                      {manualPairing.gatheringComplete ? ' ✓' : ''}
                    </span>
                  )}
                </div>

                {/* Step 1B: Inline Mini Scanner for ANSWER QR from Cabin FDC */}
                <div className="flex flex-col items-stretch rounded-lg bg-[#040b07]/85 border border-emerald-500/25 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-display font-semibold uppercase tracking-[0.04em] text-[10.5px] text-amber-300">
                      B. PINDAI QR ANSWER (FDC)
                    </span>
                    <button
                      type="button"
                      onClick={() => setHostScannerOpen((v) => !v)}
                      className="text-[9.5px] font-mono text-slate-300 hover:text-white underline cursor-pointer"
                    >
                      {hostScannerOpen ? 'Jeda' : 'Buka Scan'}
                    </button>
                  </div>

                  {hostScannerOpen ? (
                    <SharedStreamQrScanner
                      active={hostScannerOpen && !linkActive}
                      stream={localStream}
                      facingMode={facingMode}
                      isCameraSwitching={isCameraSwitching}
                      mediaError={mediaError}
                      expectedType="answer"
                      hintLabel="Tunjukkan QR ANSWER FDC"
                      compactHeight={embedded}
                      onDetected={(code) => void handleHostAnswerDetected(code)}
                      onFlipLens={() => {
                        callFacingBeforeScanRef.current = 'user';
                        void onFlipCamera();
                      }}
                      onRetryCamera={() => void onRetryLocalMedia()}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setHostScannerOpen(true)}
                      className="h-[120px] sm:h-[138px] rounded-lg border border-dashed border-amber-400/50 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <ScanLine className="w-6 h-6" />
                      <span className="font-display font-semibold uppercase text-xs tracking-wide">
                        AKTIFKAN SCAN ANSWER
                      </span>
                    </button>
                  )}

                  <p className="text-[9.5px] text-slate-400 leading-tight">
                    Setelah FDC scan QR Offer, arahkan QR Answer FDC ke kamera ini — video langsung
                    nyala otomatis.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* ==================== MODE CLIENT (CABIN FDC) ==================== */}
          {role === 'client' && (
            <div className="space-y-2.5">
              {manualPairing.localAnswerCode ? (
                /* Step 2B: Answer QR Ready to be scanned back by Command Post */
                <div className="rounded-lg bg-[#040b07]/85 border border-amber-400/45 p-3 flex flex-col sm:flex-row items-center gap-3.5">
                  <SharedQrCanvas
                    value={manualPairing.localAnswerCode}
                    label="ANSWER QR"
                    sizeClass={
                      embedded
                        ? 'w-[144px] h-[144px] sm:w-[158px] sm:h-[158px]'
                        : 'w-[184px] h-[184px]'
                    }
                    onZoom={() =>
                      setZoomedQr({
                        value: manualPairing.localAnswerCode,
                        label: 'QR ANSWER — CABIN FDC (CLIENT)',
                      })
                    }
                  />
                  <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
                    <div className="font-display font-bold uppercase tracking-[0.05em] text-sm text-amber-200">
                      QR ANSWER SIAP DIPINDAI!
                    </div>
                    <p className="text-[11px] text-slate-300 leading-snug">
                      Arahkan layar tablet <strong>CABIN FDC</strong> ini ke kamera tablet{' '}
                      <strong>COMMAND POST</strong>. Video call 2 arah akan aktif otomatis.
                    </p>
                    {manualPairing.hostCandidates.length > 0 && (
                      <p className="font-mono text-[9.5px] text-emerald-300/85 truncate">
                        LAN ICE: {manualPairing.hostCandidates[0]}
                        {manualPairing.gatheringComplete ? ' ✓' : ''}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onResetManual();
                        void handleStartClientScan();
                      }}
                      className="min-h-[34px] px-3 rounded-md border border-slate-700 hover:border-amber-400 text-slate-200 hover:text-amber-200 text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Scan Ulang QR Host</span>
                    </button>
                  </div>
                </div>
              ) : manualPairing.isBusy ? (
                <div className="rounded-lg bg-[#040b07]/85 border border-emerald-500/35 py-8 px-4 flex flex-col items-center gap-2 text-center">
                  <Loader2 className="w-7 h-7 text-emerald-400 animate-spin" />
                  <span className="font-display font-semibold uppercase tracking-wide text-sm text-emerald-200">
                    Menyiapkan QR ANSWER...
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    Mengumpulkan seluruh kandidat IP lokal (192.168.1.x)
                  </span>
                </div>
              ) : clientScannerOpen ? (
                <SharedStreamQrScanner
                  active={clientScannerOpen && !linkActive}
                  stream={localStream}
                  facingMode={facingMode}
                  isCameraSwitching={isCameraSwitching}
                  mediaError={mediaError}
                  expectedType="offer"
                  hintLabel="Pindai QR OFFER di layar COMMAND POST"
                  onDetected={(code) => void handleClientOfferDetected(code)}
                  onFlipLens={() => void onFlipCamera()}
                  onRetryCamera={() => void onRetryLocalMedia()}
                  onStop={() => setClientScannerOpen(false)}
                />
              ) : (
                /* Step 2A: Prominent "SCAN QR HOST" Primary Button */
                <div className="rounded-lg bg-[#040b07]/85 border border-emerald-500/30 p-3.5 sm:p-4 flex flex-col items-center text-center gap-2.5">
                  <p className="text-[11px] sm:text-xs text-slate-300 max-w-md leading-snug">
                    Pastikan tablet <strong>COMMAND POST (HOST)</strong> sedang menampilkan QR
                    OFFER di Wi-Fi Access Point yang sama, lalu ketuk tombol di bawah:
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleStartClientScan()}
                    className="w-full sm:w-auto min-w-[230px] min-h-[46px] px-6 rounded-full pill-btn-emerald border border-emerald-300/75 text-white font-display font-bold uppercase tracking-[0.07em] text-sm flex items-center justify-center gap-2 cursor-pointer transition-transform active:scale-[0.98]"
                  >
                    <ScanLine className="w-5 h-5" />
                    <span>SCAN QR HOST</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Compact Backup Row: Salin / Tempel Kode SDP (for screen glare situations) */}
          <div className="pt-1 border-t border-emerald-500/20 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                {activeQrCode && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(role === 'host' ? 'offer' : 'answer', activeQrCode)
                    }
                    className="min-h-[30px] px-2.5 rounded border border-emerald-500/40 bg-emerald-500/12 hover:bg-emerald-500/25 text-emerald-200 text-[10.5px] font-medium flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                  >
                    {copiedType ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>
                      {copiedType
                        ? 'Kode Tersalin!'
                        : role === 'host'
                          ? 'Salin Kode SDP'
                          : 'Salin Answer SDP'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    showPasteBox ? setShowPasteBox(false) : void handleQuickPaste()
                  }
                  className="min-h-[30px] px-2.5 rounded border border-slate-600/80 bg-slate-900/90 hover:border-amber-400/70 text-slate-200 hover:text-amber-200 text-[10.5px] font-medium flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  <span>
                    {showPasteBox
                      ? 'Tutup Kotak Kode'
                      : role === 'host'
                        ? 'Tempel Kode SDP'
                        : 'Tempel Offer SDP'}
                  </span>
                </button>
              </div>

              <span className="font-mono text-[9px] text-slate-400 truncate">
                {mixedContentBlocked
                  ? `PWA HTTPS • Auto-WS APK (${hostDisplay})`
                  : `WS LAN check senyap: ${hostDisplay}`}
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
                      ? 'Tempel kode ANSWER (VC421:A:...) dari FDC...'
                      : 'Tempel kode OFFER (VC421:O:...) dari HOST...'
                  }
                  className="flex-1 min-w-0 min-h-[36px] rounded-md bg-black/85 border border-emerald-500/45 focus:border-amber-400 px-2.5 font-mono text-[10.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!pasteText.trim() || manualPairing.isBusy}
                  onClick={() => void handleApplyPasted()}
                  className="min-h-[36px] px-3 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{role === 'host' ? 'Hubungkan' : 'Buat QR Answer'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Zoomed High-Contrast QR Lightbox for Long-Range Cabin Scanning */}
      {zoomedQr && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomedQr(null)}
        >
          <div
            className="flex flex-col items-center gap-3 bg-slate-950 border border-emerald-400/60 rounded-2xl p-5 shadow-2xl max-w-[92vw]"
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
            <SharedQrCanvas
              value={zoomedQr.value}
              label="KETUK LUAR UNTUK TUTUP"
              sizeClass="w-[260px] h-[260px] sm:w-[320px] sm:h-[320px]"
            />
          </div>
        </div>
      )}
    </>
  );
};
