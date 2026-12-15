import { useState, useMemo, useRef } from "react";
import { PaginationControl } from "../components/PaginationControl";
import { useListCashEntries, useCreateCashEntry, getListCashEntriesQueryKey, getGetCashBalanceQueryKey, useListReturns } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerDescription, DrawerFooter } from "@/components/ui/drawer";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, Search, BookOpen, ArrowUpFromLine, ArrowDownToLine, Share2, Copy, Image as ImageIcon, FileText, ChevronDown, Loader2, ArrowUpDown } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useSettings } from "@/hooks/useSettings";
import { useForm } from "react-hook-form";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { formatRupiah, formatDate } from "@/lib/utils";
import { DateRangeFilter, filterByDateRange } from "@/components/DateRangeFilter";
import { ReturnInvoiceModal } from "@/components/ReturnInvoiceModal";
import * as htmlToImage from "html-to-image";
import { downloadElementAsPdf } from "@/lib/pdfExport";

const schema = z.object({
  type: z.enum(["income", "expense"]),
  amount: z.number().min(1, "Jumlah harus lebih dari 0"),
  description: z.string().min(1, "Keterangan wajib diisi"),
  reference: z.string().optional(),
});

type FormData = z.infer<typeof schema>;

function isIncomeEntry(type: string) {
  return type === "income" || type === "masuk";
}

function formatYmdLong(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatDateShort(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("id-ID", { day: "2-digit", month: "short" });
}

export default function BukuKas() {
  const [currentPage, setCurrentPage] = useState(1);
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<"semua" | "income" | "expense">("semua");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [isOpen, setIsOpen] = useState(false);
  const [previewReturnId, setPreviewReturnId] = useState<number | null>(null);
  const [exportMode, setExportMode] = useState<"idle" | "png" | "pdf">("idle");
  const exportCardRef = useRef<HTMLDivElement>(null);

  const { data: returns } = useListReturns();
  const { data: settings } = useSettings();
  const { data: entries, isLoading } = useListCashEntries({}, { query: { queryKey: getListCashEntriesQueryKey({}) } });
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const appName = (settings?.["app_name"] || "Enka Textile").trim();

  const form = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { type: "income", amount: 0, description: "", reference: "" },
  });

  const createMutation = useCreateCashEntry({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListCashEntriesQueryKey({}) });
        queryClient.invalidateQueries({ queryKey: getGetCashBalanceQueryKey() });
        setIsOpen(false);
        form.reset({ type: "income", amount: 0, description: "", reference: "" });
        toast({ title: "Entri kas berhasil ditambahkan" });
      }
    }
  });

  const onSubmit = (data: FormData) => createMutation.mutate({ data });

  // 1. Filter (search + tab + rentang tanggal) & Sortir Tanggal (ASC / DESC)
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = (entries ?? []).filter((e) => {
      const desc = (e.description || "").toLowerCase();
      const ref = String((e as any).reference || "").toLowerCase();
      const matchSearch = !q || desc.includes(q) || ref.includes(q);
      const income = isIncomeEntry(e.type);
      const matchType =
        activeTab === "semua" ||
        (activeTab === "income" && income) ||
        (activeTab === "expense" && !income);
      return matchSearch && matchType;
    });

    const dateFiltered = filterByDateRange(base, dateFrom, dateTo);

    return [...dateFiltered].sort((a, b) => {
      const ta = new Date(a.createdAt).getTime();
      const tb = new Date(b.createdAt).getTime();
      if (ta !== tb) return sortOrder === "asc" ? ta - tb : tb - ta;
      return sortOrder === "asc" ? (a.id ?? 0) - (b.id ?? 0) : (b.id ?? 0) - (a.id ?? 0);
    });
  }, [entries, search, activeTab, dateFrom, dateTo, sortOrder]);

  // 2. Ringkasan 100% akurat mengikuti filter tanggal, tab, dan pencarian aktif
  const { totalIn, totalOut, saldoKas } = useMemo(() => {
    let masuk = 0;
    let keluar = 0;
    for (const e of filtered) {
      const amt = Number((e as any).amount || 0);
      if (isIncomeEntry(e.type)) masuk += amt;
      else keluar += amt;
    }
    return {
      totalIn: masuk,
      totalOut: keluar,
      saldoKas: masuk - keluar,
    };
  }, [filtered]);

  const hasAnyFilter = Boolean(dateFrom || dateTo || search.trim() || activeTab !== "semua");

  const periodLabel = useMemo(() => {
    if (!dateFrom && !dateTo) return "Semua Periode";
    if (dateFrom && dateTo && dateFrom === dateTo) return formatYmdLong(dateFrom);
    return `${dateFrom ? formatYmdLong(dateFrom) : "Awal"} s/d ${dateTo ? formatYmdLong(dateTo) : "Sekarang"}`;
  }, [dateFrom, dateTo]);

  const tabLabel =
    activeTab === "income" ? "Pemasukan" : activeTab === "expense" ? "Pengeluaran" : "Semua Transaksi";

  const sortLabel = sortOrder === "desc" ? "Terbaru → Terlama" : "Terlama → Terbaru";

  const fileSlug = useMemo(() => {
    const raw =
      dateFrom && dateTo
        ? dateFrom === dateTo
          ? dateFrom
          : `${dateFrom}_sd_${dateTo}`
        : dateFrom || dateTo || new Date().toISOString().slice(0, 10);
    return raw.replace(/[^a-zA-Z0-9_-]/g, "-");
  }, [dateFrom, dateTo]);

  const toggleDateSort = () => {
    setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"));
    setCurrentPage(1);
  };

  // 3A. Salin Teks WhatsApp
  const handleCopyWhatsApp = async () => {
    if (filtered.length === 0) {
      toast({ title: "Tidak ada data untuk di-export", variant: "destructive" });
      return;
    }

    const incomeRows = filtered.filter((e) => isIncomeEntry(e.type));
    const expenseRows = filtered.filter((e) => !isIncomeEntry(e.type));

    const nowText = new Date().toLocaleString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).replace(/\./g, ":");

    const lines: string[] = [
      `📊 *LAPORAN BUKU KAS — ${appName.toUpperCase()}*`,
      `📅 Periode: *${periodLabel}*`,
      `🔖 Filter: ${tabLabel} (${sortLabel})`,
    ];
    if (search.trim()) {
      lines.push(`🔎 Kata Kunci: "${search.trim()}"`);
    }
    lines.push("━━━━━━━━━━━━━━━━━━━━━━");

    if (activeTab !== "expense") {
      lines.push("");
      lines.push(`💚 *PEMASUKAN (${incomeRows.length} transaksi)*`);
      if (incomeRows.length === 0) {
        lines.push("_Tidak ada pemasukan_");
      } else {
        incomeRows.forEach((e, i) => {
          const ref = (e as any).reference ? ` [${(e as any).reference}]` : "";
          lines.push(`${i + 1}. ${formatDateShort(e.createdAt)} · ${e.description}${ref} — *${formatRupiah(Number((e as any).amount || 0))}*`);
        });
      }
      lines.push(`➤ *Total Masuk:* ${formatRupiah(totalIn)}`);
    }

    if (activeTab !== "income") {
      lines.push("");
      lines.push(`🔴 *PENGELUARAN (${expenseRows.length} transaksi)*`);
      if (expenseRows.length === 0) {
        lines.push("_Tidak ada pengeluaran_");
      } else {
        expenseRows.forEach((e, i) => {
          const ref = (e as any).reference ? ` [${(e as any).reference}]` : "";
          lines.push(`${i + 1}. ${formatDateShort(e.createdAt)} · ${e.description}${ref} — *${formatRupiah(Number((e as any).amount || 0))}*`);
        });
      }
      lines.push(`➤ *Total Keluar:* ${formatRupiah(totalOut)}`);
    }

    lines.push("");
    lines.push("━━━━━━━━━━━━━━━━━━━━━━");
    lines.push(`📈 Total Masuk: *${formatRupiah(totalIn)}*`);
    lines.push(`📉 Total Keluar: *${formatRupiah(totalOut)}*`);
    lines.push(`💰 *SALDO KAS:* *${formatRupiah(saldoKas)}*`);
    lines.push(`_Dicetak via ${appName} · ${nowText}_`);

    const text = lines.join("\n");

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      toast({
        title: "✅ Teks Laporan WA Disalin!",
        description: `${filtered.length} transaksi (${periodLabel}) siap di-paste ke Grup WhatsApp.`,
      });
    } catch {
      toast({ title: "Gagal menyalin ke clipboard", variant: "destructive" });
    }
  };

  // Helper tunggu render DOM export card selesai
  const waitForExportCard = () =>
    new Promise<HTMLDivElement | null>((resolve) => {
      requestAnimationFrame(() => {
        setTimeout(() => resolve(exportCardRef.current), 120);
      });
    });

  // 3B. Download Gambar PNG (siap kirim ke WA)
  const handleDownloadPNG = async () => {
    if (filtered.length === 0) {
      toast({ title: "Tidak ada data untuk di-export", variant: "destructive" });
      return;
    }
    setExportMode("png");
    try {
      const el = await waitForExportCard();
      if (!el) throw new Error("Elemen export tidak ditemukan");

      const dataUrl = await htmlToImage.toPng(el, {
        pixelRatio: 2,
        backgroundColor: "#ffffff",
        skipFonts: true,
        width: 820,
        height: Math.max(el.offsetHeight, el.scrollHeight),
        style: { transform: "none", margin: "0" },
      });

      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = `Laporan-Buku-Kas-${fileSlug}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      toast({
        title: "✅ Gambar PNG Berhasil Diunduh!",
        description: `Laporan-Buku-Kas-${fileSlug}.png siap dikirim ke Grup WhatsApp.`,
      });
    } catch (err: any) {
      console.error("Export PNG gagal:", err);
      toast({ title: "Gagal membuat gambar PNG", description: err?.message, variant: "destructive" });
    } finally {
      setExportMode("idle");
    }
  };

  // 3C. Download PDF (A4 rekap tabel sesuai periode filter & urutan tanggal)
  const handleDownloadPDF = async () => {
    if (filtered.length === 0) {
      toast({ title: "Tidak ada data untuk di-export", variant: "destructive" });
      return;
    }
    setExportMode("pdf");
    try {
      const el = await waitForExportCard();
      if (!el) throw new Error("Elemen export tidak ditemukan");

      await downloadElementAsPdf(el, `Laporan-Buku-Kas-${fileSlug}.pdf`, 820);

      toast({
        title: "✅ File PDF Berhasil Diunduh!",
        description: `Laporan-Buku-Kas-${fileSlug}.pdf (${filtered.length} transaksi).`,
      });
    } catch (err: any) {
      console.error("Export PDF gagal:", err);
      toast({ title: "Gagal membuat file PDF", description: err?.message, variant: "destructive" });
    } finally {
      setExportMode("idle");
    }
  };

  const printedAtLabel = new Date().toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).replace(/\./g, ":");

  return (
    <div className="w-full">
      {/* Top Strip */}
      <div className="pb-3 space-y-2.5">
        {/* Row 1: Title + Export WA Dropdown + Baru */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 leading-none">Buku Kas</h1>
            <p className="text-[11px] text-slate-400 mt-0.5">Catat pemasukan &amp; pengeluaran</p>
          </div>
          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={exportMode !== "idle"}
                  className="h-8 px-3 rounded-xl border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold gap-1.5 shadow-2xs"
                >
                  {exportMode !== "idle" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Share2 className="h-3.5 w-3.5" />
                  )}
                  <span>{exportMode === "png" ? "Membuat PNG..." : exportMode === "pdf" ? "Membuat PDF..." : "Export Laporan WA"}</span>
                  <ChevronDown className="h-3 w-3 opacity-70" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60 rounded-2xl p-1.5 shadow-lg border-slate-100">
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-slate-400 px-2.5 py-1.5">
                  Export ({filtered.length} transaksi · {periodLabel})
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleCopyWhatsApp}
                  className="rounded-xl px-2.5 py-2 cursor-pointer gap-2.5 focus:bg-emerald-50"
                >
                  <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <Copy className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800">Salin Teks WhatsApp</p>
                    <p className="text-[10px] text-slate-400">Format rapi siap paste ke grup WA</p>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={handleDownloadPNG}
                  className="rounded-xl px-2.5 py-2 cursor-pointer gap-2.5 focus:bg-violet-50"
                >
                  <div className="w-7 h-7 rounded-lg bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
                    <ImageIcon className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800">Download Gambar PNG</p>
                    <p className="text-[10px] text-slate-400">Kartu laporan tajam siap kirim WA</p>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={handleDownloadPDF}
                  className="rounded-xl px-2.5 py-2 cursor-pointer gap-2.5 focus:bg-rose-50"
                >
                  <div className="w-7 h-7 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                    <FileText className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800">Download PDF</p>
                    <p className="text-[10px] text-slate-400">Rekap tabel A4 sesuai filter &amp; sortir</p>
                  </div>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button onClick={() => setIsOpen(true)} size="sm" className="h-8 px-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-xs font-bold">
              <Plus className="h-3.5 w-3.5 mr-1" /> Baru
            </Button>
          </div>
        </div>

        {/* Row 2: Summary strip (100% Sinkron dengan Filter & Tab Aktif) */}
        <div className="grid grid-cols-3 gap-1.5">
          <div className="bg-violet-50 border border-violet-100 rounded-xl px-2.5 py-2">
            <div className="flex items-center justify-between gap-1">
              <p className="text-[8px] font-bold text-violet-600 uppercase tracking-wider">
                {hasAnyFilter ? "Saldo Kas (Filter)" : "Saldo Kas"}
              </p>
              <span className="hidden sm:inline text-[9px] text-violet-400 font-medium truncate">{periodLabel}</span>
            </div>
            <p className={`text-xs font-black leading-tight truncate mt-0.5 ${saldoKas < 0 ? "text-rose-700" : "text-violet-900"}`}>
              {formatRupiah(saldoKas)}
            </p>
          </div>
          <div className="bg-emerald-50 border border-emerald-100 rounded-xl px-2.5 py-2">
            <p className="text-[8px] font-bold text-emerald-700 uppercase tracking-wider">Total Masuk</p>
            <p className="text-xs font-black text-emerald-900 leading-tight truncate mt-0.5">{formatRupiah(totalIn)}</p>
          </div>
          <div className="bg-rose-50 border border-rose-100 rounded-xl px-2.5 py-2">
            <p className="text-[8px] font-bold text-rose-700 uppercase tracking-wider">Total Keluar</p>
            <p className="text-xs font-black text-rose-900 leading-tight truncate mt-0.5">{formatRupiah(totalOut)}</p>
          </div>
        </div>

        {/* Row 3: Tabs + Mobile Sort Button */}
        <div className="flex items-center justify-between border-b border-slate-200">
          <div className="flex gap-3">
            {(["semua", "income", "expense"] as const).map((tab) => {
              const label = tab === "income" ? "Pemasukan" : tab === "expense" ? "Pengeluaran" : "Semua";
              return (
                <button
                  key={tab}
                  onClick={() => {
                    setActiveTab(tab);
                    setCurrentPage(1);
                  }}
                  className={`pb-2.5 text-sm font-semibold whitespace-nowrap transition-colors relative ${
                    activeTab === tab ? "text-violet-700" : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {label}
                  {activeTab === tab && <div className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-full bg-violet-600" />}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={toggleDateSort}
            className="md:hidden pb-2 text-[11px] font-semibold text-violet-700 flex items-center gap-1"
            title="Ubah urutan tanggal"
          >
            <ArrowUpDown className="w-3 h-3" />
            <span>Tanggal {sortOrder === "asc" ? "▲" : "▼"}</span>
          </button>
        </div>

        {/* Row 4: Search + Date filter */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <Input
              placeholder="Cari keterangan atau referensi..."
              className="pl-8 h-10 rounded-xl bg-white border-slate-200 text-sm focus-visible:ring-violet-500"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
            />
          </div>
          <DateRangeFilter
            onFilter={(from, to) => {
              setDateFrom(from);
              setDateTo(to);
              setCurrentPage(1);
            }}
          />
        </div>
      </div>

      {/* List Area */}
      <div>
        {isLoading ? (
          <div className="bg-white rounded-2xl border border-slate-100">
            {Array(5).fill(0).map((_, i) => <Skeleton key={i} className="h-14 w-full border-b border-slate-50 last:border-0" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16">
            <BookOpen className="mx-auto mb-3 h-10 w-10 text-slate-200" strokeWidth={1.5} />
            <h3 className="text-sm font-bold text-slate-500">Belum ada transaksi kas</h3>
            {hasAnyFilter && (
              <p className="text-xs text-slate-400 mt-1">Coba ubah filter tanggal, tab, atau kata pencarian</p>
            )}
          </div>
        ) : (
          <>
            {/* Mobile: seamless list */}
            <div className="md:hidden bg-white rounded-2xl border border-slate-100">
              {filtered.slice((currentPage - 1) * 20, currentPage * 20).map((e, idx) => {
                const isIncome = isIncomeEntry(e.type);
                const isRetur = (e as any).reference?.startsWith("RET-");
                return (
                  <div
                    key={e.id}
                    className={`px-3.5 py-3 flex items-center gap-3 transition-colors ${idx > 0 ? "border-t border-slate-50" : ""} ${isRetur ? "active:bg-slate-50 cursor-pointer" : ""}`}
                    onClick={() => {
                      if (isRetur) {
                        const foundReturn = returns?.find((r) => r.returnNumber === (e as any).reference);
                        if (foundReturn) setPreviewReturnId(foundReturn.id);
                      }
                    }}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${isIncome ? "bg-emerald-50 border-emerald-100 text-emerald-600" : "bg-rose-50 border-rose-100 text-rose-600"}`}>
                      {isIncome ? <ArrowDownToLine className="w-5 h-5" strokeWidth={1.5} /> : <ArrowUpFromLine className="w-5 h-5" strokeWidth={1.5} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-slate-800 text-sm leading-tight truncate">{e.description}</div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="text-[10px] text-slate-400">{formatDate(e.createdAt)}</span>
                        {(e as any).reference && (
                          <>
                            <span className="text-[10px] text-slate-200">·</span>
                            <span className="text-[10px] text-slate-400 font-mono">{(e as any).reference}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <span className={`text-sm font-bold shrink-0 ${isIncome ? "text-emerald-600" : "text-rose-600"}`}>
                      {isIncome ? "+" : "-"}{formatRupiah((e as any).amount)}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Desktop: table */}
            <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead className="bg-slate-50 sticky top-0 z-10">
                    <tr>
                      <th className="h-9 px-4 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-100 w-10">#</th>
                      <th
                        onClick={toggleDateSort}
                        title={sortOrder === "desc" ? "Klik untuk urutkan Terlama → Terbaru (ASC)" : "Klik untuk urutkan Terbaru → Terlama (DESC)"}
                        className="h-9 px-4 text-left text-[11px] font-bold text-slate-600 hover:text-violet-700 hover:bg-violet-50/60 uppercase tracking-wider border-b border-slate-100 cursor-pointer select-none transition-colors whitespace-nowrap"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span>Tanggal</span>
                          <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-violet-100 text-violet-700 text-[9px] leading-none font-black">
                            {sortOrder === "asc" ? "▲" : "▼"}
                          </span>
                        </span>
                      </th>
                      <th className="h-9 px-4 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-100">Keterangan</th>
                      <th className="h-9 px-4 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-100">Referensi</th>
                      <th className="h-9 px-4 text-center text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-100">Tipe</th>
                      <th className="h-9 px-4 text-right text-[11px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-100">Jumlah</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {filtered.slice((currentPage - 1) * 20, currentPage * 20).map((e, idx) => {
                      const isIncome = isIncomeEntry(e.type);
                      const isRetur = (e as any).reference?.startsWith("RET-");
                      return (
                        <tr
                          key={e.id}
                          className={`hover:bg-slate-50/80 transition-colors ${isRetur ? "cursor-pointer" : ""}`}
                          onClick={() => {
                            if (isRetur) {
                              const foundReturn = returns?.find((r) => r.returnNumber === (e as any).reference);
                              if (foundReturn) setPreviewReturnId(foundReturn.id);
                            }
                          }}
                        >
                          <td className="py-2.5 px-4 text-[11px] text-slate-400">{(currentPage - 1) * 20 + idx + 1}</td>
                          <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">{formatDate(e.createdAt)}</td>
                          <td className="py-2.5 px-4 font-medium text-slate-800 whitespace-nowrap">{e.description}</td>
                          <td className="py-2.5 px-4 text-xs text-slate-400 font-mono whitespace-nowrap">{(e as any).reference || <span className="text-slate-200">—</span>}</td>
                          <td className="py-2.5 px-4 text-center whitespace-nowrap">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${isIncome ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>
                              {isIncome ? "Masuk" : "Keluar"}
                            </span>
                          </td>
                          <td className={`py-2.5 px-4 text-right font-bold text-sm ${isIncome ? "text-emerald-600" : "text-rose-600"}`}>
                            {isIncome ? "+" : "-"}{formatRupiah((e as any).amount)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Pagination */}
      {filtered.length > 20 && (
        <div className="flex items-center justify-center gap-2 pt-4 pb-2">
          <span className="text-[10px] text-slate-400">
            {(currentPage - 1) * 20 + 1}–{Math.min(currentPage * 20, filtered.length)}
            <span className="text-slate-300 mx-1">/</span>
            {filtered.length}
          </span>
          <PaginationControl currentPage={currentPage} totalPages={Math.ceil(filtered.length / 20)} onPageChange={setCurrentPage} />
        </div>
      )}

      {/* Offscreen Render Card untuk Export PNG & PDF (tajam, bersih, siap WA / A4) */}
      {exportMode !== "idle" && (
        <div style={{ position: "fixed", left: "-99999px", top: 0, pointerEvents: "none", zIndex: -1 }}>
          <div
            ref={exportCardRef}
            style={{
              width: "820px",
              fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif",
            }}
            className="bg-white p-6 text-slate-800"
          >
            {/* Header Laporan */}
            <div className="flex items-start justify-between pb-4 mb-4 border-b-2 border-slate-900">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-violet-600">{appName}</p>
                <h2 className="text-2xl font-black text-slate-900 tracking-tight leading-tight mt-0.5">
                  LAPORAN BUKU KAS
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Filter: <span className="font-semibold text-slate-700">{tabLabel}</span> • Urutan: <span className="font-semibold text-slate-700">{sortLabel}</span>
                  {search.trim() ? ` • Pencarian: "${search.trim()}"` : ""}
                </p>
              </div>
              <div className="text-right">
                <div className="inline-block bg-violet-50 border border-violet-200 text-violet-800 px-3 py-1 rounded-full text-xs font-bold">
                  Periode: {periodLabel}
                </div>
                <p className="text-[11px] text-slate-400 mt-1.5">Dicetak: {printedAtLabel}</p>
                <p className="text-[11px] text-slate-500 font-semibold">{filtered.length} Transaksi</p>
              </div>
            </div>

            {/* 3 Kartu Ringkasan */}
            <div className="grid grid-cols-3 gap-3 mb-5">
              <div className="bg-violet-50 border border-violet-200 rounded-2xl p-3.5">
                <p className="text-[10px] font-bold text-violet-600 uppercase tracking-wider">Saldo Kas</p>
                <p className={`text-lg font-black mt-1 ${saldoKas < 0 ? "text-rose-700" : "text-violet-950"}`}>
                  {formatRupiah(saldoKas)}
                </p>
              </div>
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5">
                <p className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Total Masuk</p>
                <p className="text-lg font-black text-emerald-900 mt-1">{formatRupiah(totalIn)}</p>
              </div>
              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5">
                <p className="text-[10px] font-bold text-rose-700 uppercase tracking-wider">Total Keluar</p>
                <p className="text-lg font-black text-rose-900 mt-1">{formatRupiah(totalOut)}</p>
              </div>
            </div>

            {/* Tabel Rekap Transaksi */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="py-2 px-3 text-left font-bold uppercase tracking-wider w-9">#</th>
                    <th className="py-2 px-3 text-left font-bold uppercase tracking-wider whitespace-nowrap">
                      Tanggal {sortOrder === "asc" ? "▲" : "▼"}
                    </th>
                    <th className="py-2 px-3 text-left font-bold uppercase tracking-wider">Keterangan</th>
                    <th className="py-2 px-3 text-left font-bold uppercase tracking-wider">Referensi</th>
                    <th className="py-2 px-3 text-center font-bold uppercase tracking-wider w-20">Tipe</th>
                    <th className="py-2 px-3 text-right font-bold uppercase tracking-wider w-32">Jumlah</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((e, idx) => {
                    const isIncome = isIncomeEntry(e.type);
                    return (
                      <tr key={e.id} className={idx % 2 === 0 ? "bg-white" : "bg-slate-50/70"}>
                        <td className="py-2 px-3 text-slate-400 border-t border-slate-100">{idx + 1}</td>
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap border-t border-slate-100">{formatDate(e.createdAt)}</td>
                        <td className="py-2 px-3 font-semibold text-slate-800 border-t border-slate-100 break-words">{e.description}</td>
                        <td className="py-2 px-3 text-slate-500 font-mono border-t border-slate-100 whitespace-nowrap">{(e as any).reference || "—"}</td>
                        <td className="py-2 px-3 text-center border-t border-slate-100 whitespace-nowrap">
                          <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${isIncome ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>
                            {isIncome ? "Masuk" : "Keluar"}
                          </span>
                        </td>
                        <td className={`py-2 px-3 text-right font-bold border-t border-slate-100 whitespace-nowrap ${isIncome ? "text-emerald-700" : "text-rose-700"}`}>
                          {isIncome ? "+" : "-"}{formatRupiah((e as any).amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Footer Ringkasan */}
            <div className="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
              <span>{appName} — Laporan Buku Kas Otomatis</span>
              <span className="font-bold text-slate-800">
                Saldo Akhir Periode: <span className={saldoKas < 0 ? "text-rose-700" : "text-violet-700"}>{formatRupiah(saldoKas)}</span>
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Drawer Tambah Transaksi Kas */}
      <Drawer open={isOpen} onOpenChange={(open) => { if (!open) setIsOpen(false); }}>
        <DrawerContent
          className="mx-auto w-full max-w-2xl px-4 sm:px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2"
          style={{ maxHeight: "calc(95dvh - env(safe-area-inset-top, 0px))" }}
        >
          <DrawerTitle className="sr-only">Catat Transaksi Kas</DrawerTitle>
          <DrawerDescription className="sr-only">Form pencatatan kas</DrawerDescription>
          <DrawerHeader className="pb-3 px-0">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-violet-100 flex items-center justify-center">
                <BookOpen className="w-5 h-5 text-violet-600" strokeWidth={1.5} />
              </div>
              <div>
                <h2 className="text-[15px] font-bold text-slate-800 leading-tight">Catat Transaksi Kas</h2>
                <p className="text-xs text-slate-400">Pemasukan atau pengeluaran kas</p>
              </div>
            </div>
          </DrawerHeader>
          <div className="overflow-y-auto flex-1">
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 pb-4">
                <FormField control={form.control} name="type" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tipe Transaksi</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="income">Pemasukan</SelectItem>
                        <SelectItem value="expense">Pengeluaran</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="amount" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Jumlah (Rp)</FormLabel>
                    <FormControl><Input type="number" min={0} {...field} onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="description" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Keterangan</FormLabel>
                    <FormControl><Input placeholder="Deskripsi transaksi" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="reference" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Referensi (Opsional)</FormLabel>
                    <FormControl><Input placeholder="Contoh: No. faktur, No. kwitansi" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <DrawerFooter className="px-0 pt-4 flex-row gap-2">
                  <Button type="button" variant="ghost" className="flex-1 bg-muted text-muted-foreground hover:bg-muted/80" onClick={() => setIsOpen(false)}>Batal</Button>
                  <Button type="submit" className="flex-1" disabled={createMutation.isPending}>Simpan</Button>
                </DrawerFooter>
              </form>
            </Form>
          </div>
        </DrawerContent>
      </Drawer>

      <ReturnInvoiceModal
        open={!!previewReturnId}
        onOpenChange={(open) => !open && setPreviewReturnId(null)}
        returnId={previewReturnId ?? undefined}
      />
    </div>
  );
}
