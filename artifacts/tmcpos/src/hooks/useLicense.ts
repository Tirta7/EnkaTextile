import { useState, useEffect, useCallback, useRef } from "react";

export type LicenseStatus = "checking" | "active" | "expired" | "not_activated" | "offline_cached" | "locked" | "trial";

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

export interface LicenseTrial {
  enabled: boolean;
  quota: number;
  used: number;
  remaining: number;
  is_trial: boolean;
}

export interface LicenseBilling {
  amount?: number;
  amount_text?: string;
  qris_image_url?: string;
  unique_code?: number;
  packages?: PackageItem[];
}

export interface LicenseData {
  status: LicenseStatus;
  allowed: boolean;
  isValid: boolean;
  isLocked: boolean;
  isQuotaMode: boolean;
  expiresAt: string | null;
  daysLeft: number;
  remainingDays: number;
  storeName?: string;
  machineId?: string;
  product?: string;
  reason?: string;
  trial: LicenseTrial;
  billing: LicenseBilling | null;
  uniqueCode?: number;
}

const playChime = () => {
  try {
    const audio = new Audio("https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3");
    audio.play().catch(() => {});
  } catch {}
};

export function useLicense() {
  const [data, setData] = useState<LicenseData>({
    status: "checking",
    allowed: true,
    isValid: true,
    isLocked: false,
    isQuotaMode: false,
    expiresAt: null,
    daysLeft: 0,
    remainingDays: 0,
    trial: { enabled: false, quota: 0, used: 0, remaining: 0, is_trial: false },
    billing: null,
  });

  const [showCelebration, setShowCelebration] = useState(false);
  const [celebrationData, setCelebrationData] = useState<{
    isQuota?: boolean;
    packageName?: string;
    amountText?: string;
    quotaAdded?: number;
    quotaRemaining?: number;
    expiresAt?: string;
  } | null>(null);

  const [showBillingModal, setShowBillingModal] = useState(false);
  const pollRef = useRef<NodeJS.Timeout | null>(null);

  const checkLicense = useCallback(async () => {
    try {
      const response = await fetch("/api/license/status");
      if (response.ok) {
        const result = await response.json();
        const isQuota = Boolean(result.trial?.enabled && (result.trial?.quota > 0 || result.trial?.remaining > 0));
        
        setData((prev) => ({
          ...prev,
          status: result.status,
          allowed: result.allowed !== false,
          isValid: result.isValid !== false,
          isLocked: !result.allowed,
          isQuotaMode: isQuota,
          expiresAt: result.expiresAt || null,
          daysLeft: result.daysLeft ?? 0,
          remainingDays: result.remainingDays ?? result.daysLeft ?? 0,
          storeName: result.storeName,
          machineId: result.machineId,
          product: result.product || "enkatextile",
          reason: result.reason || undefined,
          trial: result.trial || prev.trial,
          billing: result.billing || prev.billing,
          uniqueCode: result.uniqueCode,
        }));
        return result;
      } else if (response.status === 404) {
        setData((prev) => ({ ...prev, status: "not_activated", allowed: false, isValid: false, isLocked: true }));
      }
    } catch (error) {
      console.warn("[VOCML] License check network error, keeping cache...", error);
    }
    return null;
  }, []);

  // Handler saat lisensi/kuota diperbarui via QRIS (< 2 Detik)
  const handleRenew = useCallback(async (payload: any = {}) => {
    playChime();

    const isFullyUnlocked = payload.allowed !== false;
    const isQuotaPkg = payload.package_type === "quota" || Boolean(payload.quota);

    // Ambil data lisensi terbaru dari server untuk memastikan tanggal expiresAt terisi
    const latest = await checkLicense();
    const rawExp = payload.expires_at || payload.expiresAt || latest?.expiresAt || "";

    let formattedExp = "";
    if (rawExp) {
      try {
        const d = new Date(rawExp);
        if (!isNaN(d.getTime())) {
          formattedExp = new Intl.DateTimeFormat("id-ID", { dateStyle: "long" }).format(d);
        } else {
          formattedExp = String(rawExp);
        }
      } catch {
        formattedExp = String(rawExp);
      }
    }

    if (isFullyUnlocked) {
      setData((prev) => ({
        ...prev,
        status: "active",
        allowed: true,
        isValid: true,
        isLocked: false,
        expiresAt: latest?.expiresAt || payload.expires_at || prev.expiresAt,
        remainingDays: latest?.remainingDays ?? payload.remaining_days ?? prev.remainingDays,
        daysLeft: latest?.daysLeft ?? payload.remaining_days ?? prev.daysLeft,
        trial: {
          ...prev.trial,
          quota: latest?.trial?.quota ?? payload.trial_quota ?? ((prev.trial?.quota || 0) + (payload.quota || 0)),
          remaining: latest?.trial?.remaining ?? payload.trial_remaining ?? ((prev.trial?.remaining || 0) + (payload.quota || 0)),
        },
      }));

      setCelebrationData({
        isQuota: isQuotaPkg,
        packageName: payload.package || (isQuotaPkg ? "Top-Up Kuota Nota Kain" : "Perpanjangan Lisensi"),
        amountText: payload.amount_text || "",
        quotaAdded: payload.quota || 0,
        quotaRemaining: latest?.trial?.remaining ?? payload.trial_remaining,
        expiresAt: formattedExp,
      });
      setShowCelebration(true);
      setShowBillingModal(false);
    }
  }, [checkLicense]);

  // Handler saat dikunci remote dari VOC ML (< 2 Detik)
  const handleLocked = useCallback((payload: any = {}) => {
    setData((prev) => ({
      ...prev,
      allowed: false,
      isValid: false,
      status: "locked",
      isLocked: true,
      reason: payload.reason || "Aplikasi terkunci oleh server lisensi VOC ML",
    }));
  }, []);

  // 1. Initial check
  useEffect(() => {
    checkLicense();
    // Regular refresh every 60 seconds
    const interval = setInterval(checkLicense, 60000);
    return () => clearInterval(interval);
  }, [checkLicense]);

  // 2. Engine 1: Server-Sent Events (SSE) Stream Real-Time (< 150ms)
  useEffect(() => {
    if (!data.machineId) return;

    const mid = data.machineId;
    const prod = data.product || "enkatextile";
    const sseUrl = `https://vocml.vocpos.id/api/v1/stream?machine_id=${mid}&product=${prod}`;

    let sse: EventSource | null = null;
    try {
      sse = new EventSource(sseUrl);

      sse.addEventListener("renew", (e: any) => {
        try { handleRenew(JSON.parse(e.data)); } catch { handleRenew(); }
      });
      sse.addEventListener("unlock", (e: any) => {
        try { handleRenew(JSON.parse(e.data)); } catch { handleRenew(); }
      });
      sse.addEventListener("lock", (e: any) => {
        try { handleLocked(JSON.parse(e.data)); } catch { handleLocked(); }
      });
      sse.addEventListener("update", () => checkLicense());
      sse.addEventListener("billing", () => checkLicense());
    } catch (err) {
      console.warn("[VOCML] SSE connection failed:", err);
    }

    return () => {
      if (sse) sse.close();
    };
  }, [data.machineId, data.product, checkLicense, handleRenew, handleLocked]);

  // 3. Engine 2: Fast Polling Fail-Safe (1.5 Detik Saat Terkunci atau Modal Terbuka)
  useEffect(() => {
    if (data.isLocked || showBillingModal) {
      pollRef.current = setInterval(async () => {
        const latest = await checkLicense();
        if (latest && latest.allowed) {
          if (pollRef.current) clearInterval(pollRef.current);
          handleRenew(latest);
        }
      }, 1500);
    } else {
      if (pollRef.current) clearInterval(pollRef.current);
    }
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [data.isLocked, showBillingModal, checkLicense, handleRenew]);

  const activateLicense = async (licenseKey: string) => {
    try {
      const response = await fetch("/api/license/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ licenseKey }),
      });

      const result = await response.json();
      if (response.ok && result.valid) {
        await checkLicense();
        return { ok: true };
      }
      return { ok: false, error: result.error || "Gagal mengaktifkan lisensi" };
    } catch (error) {
      return { ok: false, error: "Tidak dapat terhubung ke server lisensi" };
    }
  };

  const claimVoucher = async (code: string) => {
    try {
      const response = await fetch("/api/license/voucher/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const result = await response.json();
      if (response.ok) {
        await checkLicense();
        return { ok: true, message: result.message || "Voucher berhasil diklaim!" };
      }
      return { ok: false, message: result.error || "Voucher tidak valid" };
    } catch {
      return { ok: false, message: "Gagal terhubung ke server lisensi" };
    }
  };

  return {
    status: data.status,
    allowed: data.allowed,
    isValid: data.isValid,
    isLocked: data.isLocked,
    isQuotaMode: data.isQuotaMode,
    daysLeft: data.daysLeft,
    remainingDays: data.remainingDays,
    expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
    storeName: data.storeName,
    machineId: data.machineId,
    product: data.product,
    reason: data.reason,
    trial: data.trial,
    billing: data.billing,
    uniqueCode: data.uniqueCode,
    license: data,

    // UI state
    showBillingModal,
    openBillingModal: () => setShowBillingModal(true),
    closeBillingModal: () => setShowBillingModal(false),

    showCelebration,
    celebrationData,
    closeCelebration: () => setShowCelebration(false),

    // Actions
    activateLicense,
    claimVoucher,
    refreshLicense: checkLicense,
  };
}
