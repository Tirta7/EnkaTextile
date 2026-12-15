import { Home, Receipt, BarChart3, Settings, RefreshCcw } from "lucide-react";
import { Link, useLocation } from "wouter";
import { cn } from "@/lib/utils";

export function BottomNav() {
  const [location] = useLocation();

  const navItems = [
    { name: "Beranda",    href: "/",           icon: Home },
    { name: "Retur",      href: "/retur",      icon: RefreshCcw },
    { name: "Penjualan",  href: "/penjualan",  icon: Receipt,   isPrimary: true },
    { name: "Laporan",    href: "/laporan",    icon: BarChart3 },
    { name: "Pengaturan", href: "/pengaturan", icon: Settings },
  ];

  return (
    <nav
      aria-label="Navigasi Utama"
      className={cn(
        "ios-bottom-nav md:hidden fixed bottom-0 left-0 right-0 w-full z-40",
        "bg-white/92",
        "border-t border-slate-200/80",
        "shadow-[0_-4px_24px_rgba(15,23,42,0.06)]",
        "select-none touch-manipulation"
      )}
    >
      <div className="grid grid-cols-5 items-center h-[54px] max-w-lg mx-auto px-1.5 pt-0.5">
        {navItems.map((item) => {
          const isActive =
            location === item.href ||
            (item.href !== "/" && location.startsWith(item.href));

          return (
            <Link key={item.name} href={item.href} className="block w-full h-full">
              <div
                className={cn(
                  "relative flex flex-col items-center justify-center gap-0.5",
                  "w-full h-full cursor-pointer",
                  "transition-transform duration-150 active:scale-90"
                )}
              >
                {/* Subtle iOS active top pill */}
                {!item.isPrimary && (
                  <span
                    className={cn(
                      "absolute top-0 left-1/2 -translate-x-1/2 h-[2.5px] rounded-b-full transition-all duration-300",
                      isActive ? "w-7 bg-violet-600" : "w-0 bg-transparent"
                    )}
                  />
                )}

                {/* Icon container */}
                <div
                  className={cn(
                    "flex items-center justify-center transition-all duration-200",
                    item.isPrimary
                      ? cn(
                          "w-11 h-8 rounded-2xl",
                          isActive
                            ? "bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-md shadow-violet-500/30"
                            : "bg-violet-50 text-violet-600 border border-violet-100/90"
                        )
                      : cn(
                          "w-8 h-7 rounded-xl",
                          isActive
                            ? "text-violet-600"
                            : "text-slate-400"
                        )
                  )}
                >
                  <item.icon
                    className="h-[20px] w-[20px] transition-all duration-200"
                    strokeWidth={isActive ? 2.35 : 1.75}
                  />
                </div>

                {/* Label */}
                <span
                  className={cn(
                    "text-[10px] tracking-[-0.01em] leading-none transition-colors duration-200",
                    isActive
                      ? "font-bold text-violet-600"
                      : "font-medium text-slate-500"
                  )}
                >
                  {item.name}
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
