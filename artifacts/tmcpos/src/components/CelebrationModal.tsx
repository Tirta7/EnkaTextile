import React from "react";
import { CheckCircle2, Sparkles, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

interface CelebrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: {
    isQuota?: boolean;
    packageName?: string;
    amountText?: string;
    quotaAdded?: number;
    quotaRemaining?: number;
    expiresAt?: string;
  } | null;
}

export default function CelebrationModal({ isOpen, onClose, data }: CelebrationModalProps) {
  if (!isOpen || !data) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in zoom-in-95 duration-200">
      <div className="bg-[#0f172a] border border-emerald-500/40 w-full max-w-md rounded-3xl shadow-2xl p-6 text-center text-white relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-emerald-400 via-teal-300 to-emerald-500" />
        
        <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center mx-auto mb-4 text-emerald-400 shadow-lg shadow-emerald-900/30">
          <CheckCircle2 className="w-8 h-8" />
        </div>

        <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 rounded-full text-xs font-semibold mb-3">
          <Sparkles className="w-3.5 h-3.5" />
          Pembayaran Berhasil Diterima!
        </span>

        <h3 className="text-xl font-black tracking-tight text-white mt-1">
          {data.isQuota ? "🎉 TOP-UP KUOTA BERHASIL!" : "🎉 LISENSI AKTIF KEMBALI!"}
        </h3>

        <p className="text-xs text-slate-400 mt-2">
          {data.packageName || "Paket Pembayaran"}
        </p>

        <div className="my-5 p-4 bg-slate-800/80 border border-slate-700/80 rounded-2xl space-y-2 text-left text-xs">
          {data.isQuota ? (
            <>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">Kuota Ditambahkan:</span>
                <span className="font-bold text-emerald-400">+{data.quotaAdded || 0} Nota Kain</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">Total Sisa Saldo Kuota:</span>
                <span className="font-bold text-white text-sm">{data.quotaRemaining ?? 0} Nota</span>
              </div>
            </>
          ) : (
            <div className="flex justify-between items-center">
              <span className="text-slate-400">Masa Aktif Baru Sampai:</span>
              <span className="font-bold text-white">{data.expiresAt || "-"}</span>
            </div>
          )}
          {data.amountText && (
            <div className="flex justify-between items-center pt-2 border-t border-slate-700/60">
              <span className="text-slate-400">Total Dibayar:</span>
              <span className="font-semibold text-emerald-400">{data.amountText}</span>
            </div>
          )}
        </div>

        <Button
          onClick={onClose}
          className="w-full h-11 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/30 text-sm"
        >
          <span>Mulai Operasional Kasir</span>
          <ArrowRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}
