import { useState } from "react";
import { CalendarDays, X, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface DateRangeFilterProps {
  onFilter: (from: string, to: string) => void;
  className?: string;
}

function toLocalYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseLocalDate(ymd: string, endOfDay = false): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return endOfDay
    ? new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999)
    : new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

function formatShortLocal(ymd: string): string {
  const dt = parseLocalDate(ymd, false);
  return dt.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

export function DateRangeFilter({ onFilter, className }: DateRangeFilterProps) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const hasFilter = Boolean(from || to);

  const now = new Date();
  const todayStr = toLocalYMD(now);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayStr = toLocalYMD(yesterday);
  const monthStartStr = toLocalYMD(new Date(now.getFullYear(), now.getMonth(), 1));

  const applyRange = (nextFrom: string, nextTo: string) => {
    setFrom(nextFrom);
    setTo(nextTo);
    onFilter(nextFrom, nextTo);
    setIsOpen(false);
  };

  const apply = () => {
    onFilter(from, to);
    setIsOpen(false);
  };

  const reset = () => {
    setFrom("");
    setTo("");
    onFilter("", "");
    setIsOpen(false);
  };

  const isTodayActive = from === todayStr && to === todayStr;
  const isYesterdayActive = from === yesterdayStr && to === yesterdayStr;
  const isThisMonthActive = from === monthStartStr && to === todayStr;

  const displayRange = hasFilter
    ? from && to && from === to
      ? formatShortLocal(from)
      : `${from ? formatShortLocal(from) : "Awal"} - ${to ? formatShortLocal(to) : "Akhir"}`
    : "Filter Tanggal";

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn(
            "h-11 sm:h-10 w-full sm:w-auto rounded-2xl sm:rounded-full bg-white border-slate-200 px-4 flex items-center justify-between shadow-sm text-slate-700 hover:bg-slate-50 transition-colors shrink-0",
            hasFilter && "border-violet-300 bg-violet-50/40 text-violet-900",
            className
          )}
        >
          <div className="flex items-center gap-2">
            <CalendarDays size={16} className="text-violet-500 shrink-0" />
            <span className="text-xs sm:text-sm font-medium whitespace-nowrap">{displayRange}</span>
          </div>
          {hasFilter ? (
            <div
              className="p-1 ml-1.5 rounded-full hover:bg-slate-200/60 transition-colors bg-slate-100/80"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                reset();
              }}
            >
              <X size={13} className="text-slate-500" />
            </div>
          ) : (
            <ChevronDown size={15} className="text-slate-400 ml-1" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[calc(100vw-32px)] sm:w-80 p-5 rounded-3xl shadow-[0_10px_40px_-10px_rgba(0,0,0,0.12)] border border-slate-100 z-300">
        <div className="space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <CalendarDays size={18} className="text-violet-500" />
            <h4 className="font-semibold text-slate-800 text-sm">Pilih Rentang Tanggal</h4>
          </div>

          {/* Shortcut Cepat */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Shortcut Cepat</label>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => applyRange(todayStr, todayStr)}
                className={cn(
                  "px-2.5 py-2 rounded-xl text-xs font-semibold border transition-all",
                  isTodayActive
                    ? "bg-violet-600 text-white border-violet-600 shadow-xs"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-violet-50 hover:border-violet-200 hover:text-violet-700"
                )}
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => applyRange(yesterdayStr, yesterdayStr)}
                className={cn(
                  "px-2.5 py-2 rounded-xl text-xs font-semibold border transition-all",
                  isYesterdayActive
                    ? "bg-violet-600 text-white border-violet-600 shadow-xs"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-violet-50 hover:border-violet-200 hover:text-violet-700"
                )}
              >
                Kemarin
              </button>
              <button
                type="button"
                onClick={() => applyRange(monthStartStr, todayStr)}
                className={cn(
                  "px-2.5 py-2 rounded-xl text-xs font-semibold border transition-all",
                  isThisMonthActive
                    ? "bg-violet-600 text-white border-violet-600 shadow-xs"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-violet-50 hover:border-violet-200 hover:text-violet-700"
                )}
              >
                Bulan Ini
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3 pt-1">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Dari Tanggal</label>
              <Input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="h-10 w-full text-sm bg-slate-50 border-slate-200 rounded-xl focus-visible:ring-violet-500 shadow-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Sampai Tanggal</label>
              <Input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="h-10 w-full text-sm bg-slate-50 border-slate-200 rounded-xl focus-visible:ring-violet-500 shadow-xs"
              />
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <Button
              variant="outline"
              className="flex-1 rounded-xl h-10 border-slate-200 text-slate-600 font-semibold"
              onClick={reset}
            >
              Reset
            </Button>
            <Button
              className="flex-1 rounded-xl h-10 bg-violet-600 hover:bg-violet-700 text-white shadow-md shadow-violet-200 font-semibold"
              onClick={apply}
            >
              Terapkan
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function filterByDateRange<T extends { createdAt: string }>(
  items: T[],
  from: string,
  to: string,
): T[] {
  if (!from && !to) return items;
  const fromStart = from ? parseLocalDate(from, false) : null;
  const toEnd = to ? parseLocalDate(to, true) : null;

  return items.filter((item) => {
    const date = new Date(item.createdAt);
    if (fromStart && date < fromStart) return false;
    if (toEnd && date > toEnd) return false;
    return true;
  });
}
