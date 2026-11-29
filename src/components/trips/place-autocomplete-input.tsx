"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MapPin, Search, CheckCircle2, AlertTriangle, Loader2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export interface PlaceSuggestion {
  placeId: string;
  primaryText: string;
  secondaryText: string;
  fullText: string;
}

interface PlaceAutocompleteInputProps {
  id: string;
  label: string;
  placeholder: string;
  valueName: string;
  valuePlaceId: string;
  onSelectPlace: (place: { name: string; placeId: string }) => void;
  onClearPlace: () => void;
  required?: boolean;
  helperText?: string;
}

export function PlaceAutocompleteInput({
  id,
  label,
  placeholder,
  valueName,
  valuePlaceId,
  onSelectPlace,
  onClearPlace,
  required = false,
  helperText,
}: PlaceAutocompleteInputProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [query, setQuery] = useState(valueName);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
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

  function scheduleAutocompleteSearch(nextValue: string) {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (abortRef.current) abortRef.current.abort();

    const trimmed = nextValue.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setLoading(false);
      setApiError(null);
      setIsOpen(false);
      return;
    }

    setLoading(true);
    timerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      abortRef.current = controller;
      setApiError(null);
      try {
        const res = await fetch("/api/places/autocomplete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input: trimmed }),
          signal: controller.signal,
        });
        const json = (await res.json()) as {
          suggestions?: PlaceSuggestion[];
          error?: string;
        };
        if (!res.ok) {
          setSuggestions([]);
          setApiError(json.error ?? "Unable to search locations right now.");
          setIsOpen(true);
          return;
        }
        setSuggestions(json.suggestions ?? []);
        setActiveIndex(-1);
        setIsOpen(true);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setApiError("Network error while searching destinations.");
          setIsOpen(true);
        }
      } finally {
        setLoading(false);
      }
    }, 300);
  }

  function handleInputChange(nextValue: string) {
    setQuery(nextValue);
    if (valuePlaceId && nextValue !== valueName) {
      onClearPlace();
    }
    scheduleAutocompleteSearch(nextValue);
  }

  function selectSuggestion(item: PlaceSuggestion) {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (abortRef.current) abortRef.current.abort();
    setQuery(item.fullText);
    setSuggestions([]);
    setLoading(false);
    setIsOpen(false);
    setApiError(null);
    onSelectPlace({ name: item.fullText, placeId: item.placeId });
  }

  function handleClear() {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (abortRef.current) abortRef.current.abort();
    setQuery("");
    setSuggestions([]);
    setLoading(false);
    setApiError(null);
    setIsOpen(false);
    onClearPlace();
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
      if (chosen) selectSuggestion(chosen);
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  }

  const displayedValue = valuePlaceId && valueName ? valueName : query;

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>
          {label}
          {required ? <span className="ml-1 text-destructive">*</span> : null}
        </Label>
        {valuePlaceId ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Verified selection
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
          value={displayedValue}
          onChange={(e) => handleInputChange(e.target.value)}
          onFocus={() => {
            if (suggestions.length > 0 || apiError) setIsOpen(true);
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
            aria-label="Searching destinations"
          />
        ) : displayedValue ? (
          <button
            type="button"
            onClick={handleClear}
            aria-label={`Clear ${label}`}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {helperText ? <p className="text-xs text-muted-foreground">{helperText}</p> : null}

      {isOpen && (suggestions.length > 0 || apiError) ? (
        <div
          id={listboxId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-popover p-1 shadow-lg"
        >
          {apiError ? (
            <div className="flex items-start gap-2 rounded-md bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>{apiError}</span>
            </div>
          ) : null}

          {suggestions.map((item, idx) => (
            <button
              key={item.placeId}
              type="button"
              role="option"
              aria-selected={idx === activeIndex}
              onClick={() => selectSuggestion(item)}
              className={cn(
                "flex w-full cursor-pointer items-start gap-2.5 rounded-md px-3 py-2 text-left text-sm transition-colors",
                idx === activeIndex ? "bg-secondary text-foreground" : "hover:bg-secondary/70"
              )}
            >
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span className="flex flex-col">
                <span className="font-medium text-foreground">{item.primaryText}</span>
                {item.secondaryText ? (
                  <span className="text-xs text-muted-foreground">{item.secondaryText}</span>
                ) : null}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
