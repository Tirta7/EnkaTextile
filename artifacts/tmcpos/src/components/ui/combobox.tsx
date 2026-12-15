"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Check, ChevronsUpDown, Search, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"

export type ComboboxItem = {
  value: string;
  label: string;
}

interface ComboboxProps {
  items: ComboboxItem[];
  value?: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
  disabled?: boolean;
}

export function Combobox({
  items,
  value,
  onValueChange,
  placeholder = "Pilih...",
  searchPlaceholder = "Cari...",
  emptyText = "Tidak ditemukan.",
  className,
  disabled = false,
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false)
  const [mobileQuery, setMobileQuery] = React.useState("")
  const [isMobile, setIsMobile] = React.useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : false
  )

  React.useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)")
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches)
    setIsMobile(mq.matches)
    mq.addEventListener("change", onChange)
    return () => mq.removeEventListener("change", onChange)
  }, [])

  React.useEffect(() => {
    if (!open) setMobileQuery("")
  }, [open])

  const selectedLabel = value
    ? items.find((item) => item.value === value)?.label || placeholder
    : placeholder

  const filteredMobileItems = React.useMemo(() => {
    const q = mobileQuery.trim().toLowerCase()
    if (!q) return items
    return items.filter((item) => item.label.toLowerCase().includes(q))
  }, [items, mobileQuery])

  // ── Mobile: Native iOS-style Bottom Picker Sheet (nested Radix Dialog agar menumpuk aman di atas Drawer tanpa click-through) ──
  if (isMobile) {
    return (
      <>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation()
            if (!disabled) setOpen(true)
          }}
          className={cn(
            "w-full justify-between font-normal bg-white border-slate-200 rounded-xl text-left text-sm",
            !value && "text-slate-500",
            className
          )}
          disabled={disabled}
        >
          <span className="truncate">{selectedLabel}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>

        <DialogPrimitive.Root open={open} onOpenChange={setOpen} modal={true}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay
              data-combobox-sheet="true"
              data-vaul-no-drag=""
              style={{ pointerEvents: "auto" }}
              className="fixed inset-0 z-[350] pointer-events-auto bg-black/50 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 duration-150"
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                setOpen(false)
              }}
            />
            <DialogPrimitive.Content
              data-combobox-sheet="true"
              data-vaul-no-drag=""
              aria-describedby={undefined}
              onOpenAutoFocus={(e) => e.preventDefault()}
              onCloseAutoFocus={(e) => e.preventDefault()}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              style={{ maxHeight: "75dvh", pointerEvents: "auto" }}
              className="fixed inset-x-0 bottom-0 z-[351] pointer-events-auto w-full bg-white rounded-t-[24px] shadow-2xl flex flex-col overflow-hidden outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom duration-200"
            >
              {/* Drag visual bar */}
              <div className="mx-auto mt-2.5 h-1.5 w-11 rounded-full bg-slate-200 shrink-0" />

              {/* Header */}
              <div className="flex items-center justify-between px-4 pt-3 pb-2.5 border-b border-slate-100 shrink-0">
                <DialogPrimitive.Title className="font-bold text-sm text-slate-800 truncate pr-2">
                  {placeholder}
                </DialogPrimitive.Title>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    setOpen(false)
                  }}
                  className="w-8 h-8 rounded-full bg-slate-100 active:scale-90 flex items-center justify-center text-slate-500 shrink-0"
                  aria-label="Tutup"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Search bar (tidak autoFocus agar keyboard iOS tidak langsung menutup daftar) */}
              {items.length > 5 && (
                <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/70 shrink-0">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={mobileQuery}
                      onChange={(e) => setMobileQuery(e.target.value)}
                      placeholder={searchPlaceholder}
                      className="w-full h-10 pl-9 pr-8 rounded-xl bg-white border border-slate-200 text-base text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500"
                    />
                    {mobileQuery && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          setMobileQuery("")
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 p-1"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Scrollable Options List */}
              <div
                data-vaul-no-drag=""
                className="flex-1 overflow-y-auto overscroll-contain touch-pan-y p-2 space-y-1"
                style={{
                  WebkitOverflowScrolling: "touch",
                  paddingBottom: "max(1.25rem, env(safe-area-inset-bottom, 0px))",
                }}
                onTouchMove={(e) => e.stopPropagation()}
              >
                {filteredMobileItems.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-400">
                    {emptyText}
                  </div>
                ) : (
                  filteredMobileItems.map((item) => {
                    const isSelected = value === item.value
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          onValueChange(item.value)
                          setOpen(false)
                        }}
                        className={cn(
                          "w-full min-h-[46px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-2 text-left text-sm transition-colors active:scale-[0.99]",
                          isSelected
                            ? "bg-violet-50 text-violet-700 font-bold border border-violet-200/80"
                            : "text-slate-700 font-medium hover:bg-slate-50 active:bg-slate-100"
                        )}
                      >
                        <span className="leading-snug break-words">{item.label}</span>
                        {isSelected && (
                          <Check className="w-4 h-4 text-violet-600 shrink-0" />
                        )}
                      </button>
                    )
                  })
                )}
              </div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      </>
    )
  }

  // ── Desktop: Popover Combobox (tetap cepat & bisa di-scroll di dalam Drawer) ──
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn("w-full justify-between font-normal bg-white", className)}
          disabled={disabled}
        >
          <span className="truncate">{selectedLabel}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        data-vaul-no-drag=""
        className="w-[var(--radix-popover-trigger-width)] p-0 z-[300]"
        align="start"
        sideOffset={4}
        collisionPadding={16}
        onWheel={(e) => e.stopPropagation()}
      >
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList
            data-vaul-no-drag=""
            className="max-h-[260px] overflow-y-auto overflow-x-hidden overscroll-contain"
            onWheel={(e) => e.stopPropagation()}
          >
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {items.map((item) => (
                <CommandItem
                  key={item.value}
                  value={item.label}
                  onSelect={() => {
                    onValueChange(item.value)
                    setOpen(false)
                  }}
                >
                  <Check
                    className={cn(
                      "mr-2 h-4 w-4 shrink-0",
                      value === item.value ? "opacity-100" : "opacity-0"
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
