"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MapPin, Search, CheckCircle2, Loader2, X } from "lucide-react";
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
}: DestinationSelectorInputProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [suggestions, setSuggestions] = useState<DestinationSuggestion[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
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
    };
  }, []);

  async function fetchSuggestions(query: string) {
    setLoading(true);
    try {
      const res = await fetch(`/api/destinations/search?q=${encodeURIComponent(query.trim())}`);
      if (!res.ok) return;
      const json = (await res.json()) as { destinations?: DestinationSuggestion[] };
      setSuggestions(json.destinations ?? []);
      setActiveIndex(-1);
    } catch {
      // Keep custom input functional even if suggestion lookup fails transiently
    } finally {
      setLoading(false);
    }
  }

  function handleInputChange(nextValue: string) {
    onChangeName(nextValue);
    if (timerRef.current) clearTimeout(timerRef.current);

    if (nextValue.trim().length === 0) {
      setSuggestions([]);
      setIsOpen(false);
      return;
    }

    timerRef.current = setTimeout(() => {
      void fetchSuggestions(nextValue);
      setIsOpen(true);
    }, 150);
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

  const isCuratedSelected = valuePlaceId.startsWith("curated:");

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>
          {label}
          {required ? <span className="ml-1 text-destructive">*</span> : null}
        </Label>
        {isCuratedSelected ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Curated guide matched
          </span>
        ) : null}
      </div>

      <div className="relative">
        <Search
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
            aria-label="Searching destination guides"
          />
        ) : valueName ? (
          <button
            type="button"
            onClick={() => {
              onClear();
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

      {isOpen && suggestions.length > 0 ? (
        <div
          id={listboxId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-popover p-1 shadow-lg"
        >
          <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Curated Destination Guides (or keep typing any city)
          </p>
          {suggestions.map((item, idx) => (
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
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span className="flex flex-col">
                <span className="font-medium text-foreground">{item.fullName}</span>
                <span className="text-xs text-muted-foreground">
                  Best: {item.bestSeason}
                </span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
