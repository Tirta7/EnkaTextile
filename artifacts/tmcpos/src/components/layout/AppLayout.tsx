import { useState, useRef, useEffect } from "react";
import { useLocation, Link } from "wouter";
import { Menu, Home as HomeIcon } from "lucide-react";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { BottomNav } from "./BottomNav";
import { useTheme } from "@/hooks/useTheme";
import { useSettings } from "@/hooks/useSettings";
import { useWebSocket } from "@/hooks/useWebSocket";

const PAGE_TITLES: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/kategori": "Kategori",
  "/barang": "Master Barang",
  "/pelanggan": "Pelanggan",
  "/supplier": "Supplier",
  "/penjualan": "Penjualan",
  "/pembelian": "Pembelian",
  "/retur": "Retur Barang",
  "/mutasi": "Mutasi Stok",
  "/piutang": "Piutang",
  "/hutang": "Hutang",
  "/buku-kas": "Buku Kas",
  "/laporan": "Laporan",
  "/pengaturan": "Pengaturan",
  "/karyawan": "Karyawan",
};

export function AppLayout({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem("sidebar_collapsed") === "true"; } catch { return false; }
  });
  const [location] = useLocation();
  const { theme, toggle } = useTheme();
  const { data: settings } = useSettings();
  const { isConnected } = useWebSocket();
  const mainRef = useRef<HTMLElement>(null);

  const isHome = location === "/" || location === "";
  const appName = settings?.["app_name"] || "Enka Textile";
  const matchedPath = Object.keys(PAGE_TITLES).find((p) => location === p || location.startsWith(`${p}/`));
  const mobileTitle = matchedPath ? PAGE_TITLES[matchedPath] : appName;

  // Kunci rubber-band overscroll di iOS Safari / PWA agar layar tidak bisa ditarik paksa melewati batas atas/bawah
  useEffect(() => {
    const mainEl = mainRef.current;
    if (!mainEl) return;

    let startY = 0;

    const findScrollableParent = (target: EventTarget | null): HTMLElement | null => {
      let node = target as HTMLElement | null;
      while (node && node !== mainEl && node !== document.body) {
        const style = window.getComputedStyle(node);
        const overflowY = style.overflowY;
        if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight + 1) {
          return node;
        }
        node = node.parentElement;
      }
      return null;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        startY = e.touches[0].clientY;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const currentY = e.touches[0].clientY;
      const deltaY = currentY - startY; // > 0 = tarik ke bawah, < 0 = tarik ke atas
      const scroller = findScrollableParent(e.target) || mainEl;

      const atTop = scroller.scrollTop <= 0;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;

      if ((atTop && deltaY > 0) || (atBottom && deltaY < 0)) {
        if (e.cancelable) e.preventDefault();
      }
    };

    // Juga cegah body/document ikut tertarik di luar <main> (misal saat menarik area BottomNav)
    const onDocTouchMove = (e: TouchEvent) => {
      const target = e.target as Node | null;
      if (target && !mainEl.contains(target)) {
        // Biarkan interaksi di dalam Dialog/Drawer/Combobox/Picker portal tetap bisa scroll bebas
        const el = target as HTMLElement;
        if (
          el.closest?.(
            '[role="dialog"], [data-vaul-drawer], [vaul-drawer], [data-radix-popper-content-wrapper], [cmdk-root], [data-combobox-sheet]'
          )
        ) {
          return;
        }
        if (e.cancelable) e.preventDefault();
      }
    };

    mainEl.addEventListener("touchstart", onTouchStart, { passive: true });
    mainEl.addEventListener("touchmove", onTouchMove, { passive: false });
    document.addEventListener("touchmove", onDocTouchMove, { passive: false });

    return () => {
      mainEl.removeEventListener("touchstart", onTouchStart);
      mainEl.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("touchmove", onDocTouchMove);
    };
  }, []);

  const handleSetCollapsed = (c: boolean) => {
    setCollapsed(c);
    try { localStorage.setItem("sidebar_collapsed", String(c)); } catch {}
  };

  return (
    <div className="fixed inset-0 md:static md:h-full w-full bg-slate-50 md:bg-background flex overflow-hidden">
      <Sidebar
        isOpen={sidebarOpen}
        setOpen={setSidebarOpen}
        collapsed={collapsed}
        setCollapsed={handleSetCollapsed}
      />
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative">
        {/* Native iOS Mobile Top Header Bar untuk semua halaman selain Beranda */}
        {!isHome && (
          <header className="ios-mobile-topbar md:hidden flex-none w-full z-30 text-white select-none">
            <div className="flex items-center justify-between h-12 px-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  className="w-8 h-8 rounded-xl bg-white/15 active:scale-90 flex items-center justify-center transition-transform shrink-0"
                  aria-label="Buka Menu"
                >
                  <Menu className="w-4 h-4 text-white" />
                </button>
                <div className="min-w-0">
                  <div className="font-bold text-[15px] leading-tight tracking-tight truncate">
                    {mobileTitle}
                  </div>
                  <div className="text-[10px] text-white/75 leading-none mt-0.5 truncate">
                    {appName}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-white/15 text-[10px] font-semibold">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isConnected ? "bg-emerald-300 shadow-[0_0_6px_rgba(110,231,183,0.9)]" : "bg-rose-300"
                    }`}
                  />
                  <span>{isConnected ? "Live" : "Offline"}</span>
                </div>
                <Link href="/">
                  <div
                    className="w-8 h-8 rounded-xl bg-white/15 active:scale-90 flex items-center justify-center transition-transform cursor-pointer"
                    title="Beranda"
                  >
                    <HomeIcon className="w-4 h-4 text-white" />
                  </div>
                </Link>
              </div>
            </div>
          </header>
        )}

        <Header
          onMenuClick={() => setSidebarOpen(true)}
          theme={theme}
          onThemeToggle={toggle}
          sidebarCollapsed={collapsed}
          onSidebarToggle={() => handleSetCollapsed(!collapsed)}
        />
        <main
          ref={mainRef}
          className={`flex-1 overflow-y-auto overscroll-none ios-scrollable bg-slate-50 md:bg-transparent
          px-3 ${isHome ? "pt-0" : "pt-3"} pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))]
          md:px-4 md:pt-4 md:pb-4
          lg:px-5 lg:pt-5 lg:pb-5`}
        >
          {children}
        </main>
        <BottomNav />
      </div>
    </div>
  );
}
