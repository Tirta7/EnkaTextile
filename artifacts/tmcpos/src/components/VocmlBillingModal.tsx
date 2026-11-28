import React, { useState, useEffect } from "react";
import { X, CheckCircle, MessageCircle, Ticket, AlertTriangle, Sparkles, RefreshCw, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface PackageItem {
  id?: string;
  type?: "quota" | "days";
  quota?: number;
  days?: number;
  name?: string;
  label?: string;
  price?: number;
  amount?: number;
  amount_text?: string;
  badge?: string;
  qris_image_url?: string;
}

interface VocmlBillingModalProps {
  isOpen: boolean;
  onClose?: () => void;
  license: {
    machineId?: string;
    product?: string;
    allowed?: boolean;
    isLocked?: boolean;
    isQuotaMode?: boolean;
    remainingDays?: number;
    daysLeft?: number;
    trial?: {
      enabled?: boolean;
      quota?: number;
      used?: number;
      remaining?: number;
      is_trial?: boolean;
    };
    billing?: {
      amount?: number;
      amount_text?: string;
      qris_image_url?: string;
      unique_code?: number;
      packages?: PackageItem[];
    };
  };
  onRefresh: () => void;
  onClaimVoucher?: (code: string) => Promise<{ ok: boolean; message?: string }>;
}

export default function VocmlBillingModal({
  isOpen,
  onClose,
  license,
  onRefresh,
  onClaimVoucher,
}: VocmlBillingModalProps) {
  const [activeTab, setActiveTab] = useState<"quota" | "days">("quota");
  const [selectedPackage, setSelectedPackage] = useState<PackageItem | null>(null);
  const [voucherCode, setVoucherCode] = useState("");
  const [claimingVoucher, setClaimingVoucher] = useState(false);
  const [voucherMessage, setVoucherMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const packages = license?.billing?.packages || [];
  const quotaPackages = packages.filter((p) => p.type === "quota");
  const dayPackages = packages.filter((p) => p.type === "days");

  // Inisialisasi tab dan paket yang terpilih secara cerdas
  useEffect(() => {
    const isQuotaEmpty = (license?.trial?.remaining ?? 0) <= 0 && license?.trial?.enabled;
    if (license?.isQuotaMode || isQuotaEmpty || quotaPackages.length > 0) {
      setActiveTab("quota");
      setSelectedPackage(quotaPackages[0] || packages[0] || null);
    } else {
      setActiveTab("days");
      setSelectedPackage(dayPackages[0] || packages[0] || null);
    }
  }, [license]);

  if (!isOpen) return null;

  const currentTabPackages = activeTab === "quota" ? quotaPackages : dayPackages;
  const debtDays = Math.abs(license?.remainingDays ?? license?.daysLeft ?? 0);
  const isExpiredDays = (license?.remainingDays ?? license?.daysLeft ?? 0) <= 0;

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voucherCode.trim() || !onClaimVoucher) return;
    setClaimingVoucher(true);
    setVoucherMessage(null);
    try {
      const res = await onClaimVoucher(voucherCode.trim());
      if (res.ok) {
        setVoucherMessage({ type: "success", text: res.message || "Voucher berhasil diklaim! Lisensi telah diperbarui." });
        setVoucherCode("");
        onRefresh();
      } else {
        setVoucherMessage({ type: "error", text: res.message || "Kode voucher tidak valid atau telah kedaluwarsa." });
      }
    } catch {
      setVoucherMessage({ type: "error", text: "Terjadi kesalahan saat mengklaim voucher." });
    } finally {
      setClaimingVoucher(false);
    }
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    await onRefresh();
    setTimeout(() => setIsRefreshing(false), 600);
  };

  const qrisUrl = selectedPackage?.qris_image_url || license?.billing?.qris_image_url;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-200">
      <div className="bg-[#0f172a] border border-slate-700/80 w-full max-w-4xl rounded-3xl shadow-2xl overflow-hidden flex flex-col md:flex-row text-white max-h-[92vh] overflow-y-auto">
        
        {/* ── KOLOM KIRI: QRIS TUNGGAL & TOTAL TAGIHAN ── */}
        <div className="w-full md:w-5/12 bg-[#1e293b]/95 p-6 flex flex-col items-center justify-between border-b md:border-b-0 md:border-r border-slate-700 text-center">
          <div className="w-full">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 rounded-full text-xs font-semibold mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              QRIS Pembayaran Otomatis
            </span>

            <div className="bg-white p-3.5 rounded-2xl shadow-xl border-2 border-slate-200 max-w-[240px] mx-auto">
              {/* ATURAN EMAS: HANYA SATU TAG <img> TUNGGAL TANPA CANVAS GANDA */}
              {qrisUrl ? (
                <img
                  src={qrisUrl}
                  alt="QRIS VOC ML EnkaTextile"
                  className="w-52 h-52 object-contain mx-auto"
                />
              ) : (
                <div className="w-52 h-52 flex flex-col items-center justify-center text-slate-400 text-xs">
                  <Loader2 className="w-8 h-8 animate-spin mb-2 text-violet-500" />
                  <span>Memuat kode QRIS...</span>
                </div>
              )}
            </div>

            <div className="mt-4">
              <p className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">
                Total Tagihan • {selectedPackage?.label || selectedPackage?.name || "Paket Lisensi"}
              </p>
              <p className="text-2xl font-black text-white mt-1 tracking-tight">
                {selectedPackage?.amount_text || (selectedPackage?.amount ? `Rp ${selectedPackage.amount.toLocaleString("id-ID")}` : license?.billing?.amount_text || "-")}
              </p>
              <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                Bisa di-scan dari BCA, Mandiri, BRI, BNI, DANA, OVO, GoPay, ShopeePay, atau LinkAja.
              </p>
            </div>
          </div>

          <div className="w-full mt-6 space-y-2.5">
            <Button
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="w-full h-11 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl transition flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/40 text-sm"
            >
              {isRefreshing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Memverifikasi...
                </>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4" />
                  Saya Sudah Bayar (Buka Sekarang)
                </>
              )}
            </Button>
            <a
              href="https://wa.me/628999964538?text=Halo%20Admin%20VOCML%2C%20saya%20ingin%20konfirmasi%20pembayaran%20lisensi%20EnkaTextile."
              target="_blank"
              rel="noreferrer"
              className="w-full py-2 bg-slate-800/80 hover:bg-slate-700 text-slate-300 font-medium rounded-xl text-xs flex items-center justify-center gap-1.5 transition border border-slate-700/60"
            >
              <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
              Hubungi Admin / Kirim Bukti Transfer
            </a>
          </div>
        </div>

        {/* ── KOLOM KANAN: PILIHAN PAKET (TAB KUOTA & TAB DURASI) ── */}
        <div className="w-full md:w-7/12 p-6 flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center mb-4">
              <div>
                <h2 className="text-xl font-bold flex items-center gap-2 text-white">
                  <span>Pilihan Paket Lisensi EnkaTextile</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Kode Unik Transfer: <span className="text-violet-400 font-semibold">+{license?.billing?.unique_code || 306}</span>
                </p>
              </div>
              {onClose && (
                <button
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                  title="Tutup"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>

            {/* TAB FILTER: KUOTA VS DURASI */}
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-800/80 rounded-2xl mb-4 border border-slate-700/80">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("quota");
                  setSelectedPackage(quotaPackages[0] || packages[0] || null);
                }}
                className={`py-2 px-3 text-xs font-bold rounded-xl transition flex items-center justify-center gap-2 ${
                  activeTab === "quota"
                    ? "bg-violet-600 text-white shadow-md shadow-violet-900/40"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                🎟️ Paket Kuota Nota ({quotaPackages.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("days");
                  setSelectedPackage(dayPackages[0] || packages[0] || null);
                }}
                className={`py-2 px-3 text-xs font-bold rounded-xl transition flex items-center justify-center gap-2 ${
                  activeTab === "days"
                    ? "bg-violet-600 text-white shadow-md shadow-violet-900/40"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                ⏳ Paket Durasi Hari ({dayPackages.length})
              </button>
            </div>

            {/* INFO KEUNGGULAN PAKET KUOTA (BEBAS TUNGGAKAN) */}
            {activeTab === "quota" && (
              <div className="mb-3.5 p-3 bg-violet-500/10 border border-violet-500/30 rounded-2xl text-xs text-violet-300">
                <p className="font-semibold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                  Top-Up Kuota Nota Kain (Bebas Potongan Tunggakan):
                </p>
                <p className="mt-1 text-violet-200/90 leading-relaxed">
                  Paket Kuota Nota <strong>bebas potongan tunggakan hari</strong>! Kuota nota kain ditambahkan 100% utuh dan aplikasi langsung aktif seketika.
                </p>
              </div>
            )}

            {/* INFO PELUNASAN / TUNGGAKAN HARI */}
            {activeTab === "days" && isExpiredDays && debtDays > 0 && (
              <div className="mb-3.5 p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-xs text-amber-300">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  Info Pelunasan Tunggakan:
                </p>
                <p className="mt-1 text-amber-200/90 leading-relaxed">
                  Lisensi telah kedaluwarsa {debtDays} hari lalu. Paket hari yang Anda pilih akan dipotong {debtDays} hari untuk menutup masa tunggakan.
                </p>
              </div>
            )}

            {/* DAFTAR KARTU PAKET */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto pr-1">
              {currentTabPackages.map((pkg) => {
                const isSelected = selectedPackage?.id === pkg.id || selectedPackage?.name === pkg.name;
                const isInsufficient = activeTab === "days" && isExpiredDays && (pkg.days || 0) <= debtDays;

                return (
                  <div
                    key={pkg.id || pkg.name}
                    onClick={() => setSelectedPackage(pkg)}
                    className={`cursor-pointer relative p-3 rounded-2xl border text-left transition flex flex-col justify-between ${
                      isSelected
                        ? "border-violet-500 bg-violet-600/20 shadow-md shadow-violet-900/30 ring-1 ring-violet-500/50"
                        : "border-slate-700/80 bg-slate-800/40 hover:bg-slate-800/80"
                    }`}
                  >
                    <div>
                      {pkg.badge && (
                        <span className="inline-block px-2 py-0.5 text-[9px] font-black uppercase rounded bg-rose-500 text-white mb-1.5">
                          {pkg.badge}
                        </span>
                      )}
                      <h4 className="font-bold text-sm text-white leading-tight">{pkg.name}</h4>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {pkg.type === "quota" ? `+${pkg.quota} Nota Kain` : `+${pkg.days} Hari Masa Aktif`}
                      </p>
                    </div>

                    <div className="mt-3 pt-2 border-t border-slate-700/60">
                      <p className="text-sm font-black text-emerald-400">
                        {pkg.amount_text || (pkg.amount ? `Rp ${pkg.amount.toLocaleString("id-ID")}` : "-")}
                      </p>
                      {isInsufficient && (
                        <p className="text-[9px] text-rose-400 font-semibold mt-1">
                          ⚠️ Belum melunasi {debtDays} hari
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* FORM KLAIM VOUCHER PROMO */}
          <div className="mt-4 pt-4 border-t border-slate-700/80">
            <form onSubmit={handleClaim} className="space-y-2">
              <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Ticket className="w-3.5 h-3.5 text-violet-400" />
                Punya Kode Voucher Promo / Trial?
              </label>
              <div className="flex gap-2">
                <Input
                  type="text"
                  placeholder="Contoh: PROMO-ENKA-2026"
                  value={voucherCode}
                  onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                  className="bg-slate-800/70 border-slate-700 text-white placeholder:text-slate-500 text-xs font-mono uppercase h-10 rounded-xl focus-visible:ring-violet-500"
                />
                <Button
                  type="submit"
                  disabled={claimingVoucher || !voucherCode.trim()}
                  className="bg-violet-600 hover:bg-violet-500 text-white font-semibold text-xs h-10 px-4 rounded-xl shrink-0"
                >
                  {claimingVoucher ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Klaim"}
                </Button>
              </div>
              {voucherMessage && (
                <p className={`text-xs ${voucherMessage.type === "success" ? "text-emerald-400" : "text-rose-400"}`}>
                  {voucherMessage.text}
                </p>
              )}
            </form>
          </div>

        </div>
      </div>
    </div>
  );
}
