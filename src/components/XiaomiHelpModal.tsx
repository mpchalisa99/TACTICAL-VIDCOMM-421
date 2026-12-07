import React from 'react';
import { CheckCircle2, Smartphone, X } from 'lucide-react';

interface XiaomiHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export const XiaomiHelpModal: React.FC<XiaomiHelpModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="xiaomi-help-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl bg-[#07110b] border border-amber-400/55 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#0c1c12] border-b border-emerald-500/25">
          <div className="flex items-center gap-2 min-w-0">
            <Smartphone className="w-4 h-4 text-amber-300 shrink-0" />
            <h2
              id="xiaomi-help-title"
              className="font-display font-bold uppercase tracking-[0.06em] text-sm text-white truncate"
            >
              Bantuan PWA • Poco / Xiaomi (MIUI / HyperOS)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup bantuan Poco Xiaomi"
            className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-700 hover:border-slate-500 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs text-slate-200 leading-relaxed">
          <p className="rounded-lg border border-amber-400/45 bg-amber-950/30 px-3.5 py-2.5 text-amber-100 font-medium">
            Info Perangkat Poco/Xiaomi: Pastikan izin &apos;Pintasan Layar Utama&apos; pada aplikasi
            Chrome diaktifkan agar ikon PWA dapat dibuka.
          </p>

          <div className="space-y-2">
            <p className="font-semibold text-emerald-300 text-[11px] uppercase tracking-wider font-mono">
              Langkah Pengaturan (MIUI / HyperOS):
            </p>
            <ol className="space-y-1.5 list-decimal list-inside text-slate-300">
              <li>
                Buka <strong>Setelan (Settings)</strong> → <strong>Aplikasi</strong> →{' '}
                <strong>Kelola Aplikasi</strong>.
              </li>
              <li>
                Pilih <strong>Google Chrome</strong> → ketuk <strong>Perizinan Lainnya</strong>{' '}
                (<em>Other permissions</em>).
              </li>
              <li>
                Aktifkan <strong>Pintasan Layar Utama</strong> (<em>Home screen shortcuts</em>) ke{' '}
                <strong>Selalu Izinkan</strong>.
              </li>
              <li>
                Buka kembali aplikasi ini sekali saat ada internet, lalu pilih{' '}
                <strong>Tambahkan ke Layar Utama / Instal Aplikasi</strong>.
              </li>
            </ol>
          </div>

          <div className="flex items-start gap-2 text-[11px] text-emerald-200/85 pt-1 border-t border-slate-800">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Setelah terpasang, matikan data seluler dan sambungkan kedua perangkat ke Wi-Fi Access
              Point lokal yang sama — aplikasi siap dibuka penuh secara offline.
            </span>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-slate-800 bg-[#050c08] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            Mengerti
          </button>
        </div>
      </div>
    </div>
  );
};
