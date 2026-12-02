"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CheckCircle2, Globe, Loader2, MapPin, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export interface DestinationSuggestion {
  destinationId: string;
  slug: string;
  name: string;
  country: string;
  region: string;
  fullName: string;
  bestSeason: string;
  source?: "CURATED_GUIDE" | "REGIONAL_HUB" | "GLOBAL_PLACE";
}

interface DestinationSelectorInputProps {
  id: string;
  label: string;
  placeholder: string;
  valueName: string;
  valuePlaceId: string;
  onChangeName: (name: string) => void;
  onSelectCurated: (dest: { name: string; placeId: string }) => void;
  onClear: () => void;
  required?: boolean;
  helperText?: string;
  icon?: "search" | "pin";
  badgeMode?: "destination" | "origin";
}

export function DestinationSelectorInput({
  id,
  label,
  placeholder,
  valueName,
  valuePlaceId,
  onChangeName,
  onSelectCurated,
  onClear,
  required = false,
  helperText,
  icon = "search",
  badgeMode = "destination",
}: DestinationSelectorInputProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [suggestions, setSuggestions] = useState<DestinationSuggestion[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasFetched, setHasFetched] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  async function fetchSuggestions(query: string) {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    try {
      const res = await fetch(`/api/destinations/search?q=${encodeURIComponent(query.trim())}`, {
        signal: controller.signal,
      });
      if (!res.ok) return;
      const json = (await res.json()) as { destinations?: DestinationSuggestion[] };
      setSuggestions(json.destinations ?? []);
      setHasFetched(true);
      setActiveIndex(-1);
    } catch {
      // Ignore abort errors or transient lookup failures; manual entry always works
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  }

  function handleInputChange(nextValue: string) {
    onChangeName(nextValue);
    if (timerRef.current) clearTimeout(timerRef.current);

    if (nextValue.trim().length === 0) {
      if (abortRef.current) abortRef.current.abort();
      setSuggestions([]);
      setHasFetched(false);
      setIsOpen(false);
      return;
    }

    setIsOpen(true);
    timerRef.current = setTimeout(() => {
      void fetchSuggestions(nextValue);
    }, 250);
  }

  function selectItem(item: DestinationSuggestion) {
    if (timerRef.current) clearTimeout(timerRef.current);
    setIsOpen(false);
    onSelectCurated({ name: item.fullName, placeId: item.destinationId });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen || suggestions.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === "Enter" && activeIndex >= 0) {
      e.preventDefault();
      const chosen = suggestions[activeIndex];
      if (chosen) selectItem(chosen);
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  }

  const isCuratedSelected = badgeMode === "destination" && valuePlaceId.startsWith("curated:");
  const isAnyLocationSelected = !isCuratedSelected && valuePlaceId.length > 0;
  const LeftIcon = icon === "pin" ? MapPin : Search;

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>
          {label}
          {required ? <span className="ml-1 text-destructive">*</span> : null}
        </Label>
        {isCuratedSelected ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Curated guide matched
          </span>
        ) : isAnyLocationSelected ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Location matched
          </span>
        ) : null}
      </div>

      <div className="relative">
        <LeftIcon
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          id={id}
          type="text"
          value={valueName}
          onChange={(e) => handleInputChange(e.target.value)}
          onFocus={() => {
            if (suggestions.length === 0) {
              void fetchSuggestions(valueName);
            }
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          className="pl-9 pr-9"
          autoComplete="off"
        />
        {loading ? (
          <Loader2
            className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-primary"
            aria-label={`Searching ${label}`}
          />
        ) : valueName ? (
          <button
            type="button"
            onClick={() => {
              onClear();
              setSuggestions([]);
              setHasFetched(false);
              setIsOpen(false);
            }}
            aria-label={`Clear ${label}`}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {helperText ? <p className="text-xs text-muted-foreground">{helperText}</p> : null}

      {isOpen && (suggestions.length > 0 || loading || (hasFetched && valueName.trim().length >= 2)) ? (
        <div
          id={listboxId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-popover p-1 shadow-lg"
        >
          {loading && suggestions.length === 0 ? (
            <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              Searching locations...
            </div>
          ) : suggestions.length > 0 ? (
            <>
              <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {badgeMode === "origin"
                  ? "Matching Locations (or keep typing any town)"
                  : "Curated Guides & Matching Global Places"}
              </p>
              {suggestions.map((item, idx) => {
                const isCurated =
                  item.source === "CURATED_GUIDE" || item.destinationId.startsWith("curated:");
                return (
                  <button
                    key={item.destinationId}
                    type="button"
                    role="option"
                    aria-selected={idx === activeIndex}
                    onClick={() => selectItem(item)}
                    className={cn(
                      "flex w-full cursor-pointer items-start gap-2.5 rounded-md px-3 py-2 text-left text-sm transition-colors",
                      idx === activeIndex ? "bg-secondary text-foreground" : "hover:bg-secondary/70"
                    )}
                  >
                    {isCurated ? (
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    ) : (
                      <Globe className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="flex flex-1 flex-col">
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-foreground">{item.fullName}</span>
                        {isCurated ? (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            Curated Guide
                          </span>
                        ) : null}
                      </span>
                      <span className="text-xs text-muted-foreground">{item.bestSeason}</span>
                    </span>
                  </button>
                );
              })}
            </>
          ) : (
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left text-xs text-muted-foreground hover:bg-secondary/60"
            >
              <Globe className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span>
                Use <strong className="text-foreground">&ldquo;{valueName.trim()}&rdquo;</strong>{" "}
                directly as your custom location
              </span>
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
