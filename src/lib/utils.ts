import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const SUPPORTED_CURRENCIES = [
  { code: "INR", label: "INR (₹) — Indian Rupee", symbol: "₹" },
  { code: "USD", label: "USD ($) — US Dollar", symbol: "$" },
  { code: "EUR", label: "EUR (€) — Euro", symbol: "€" },
  { code: "GBP", label: "GBP (£) — British Pound", symbol: "£" },
  { code: "JPY", label: "JPY (¥) — Japanese Yen", symbol: "¥" },
  { code: "CAD", label: "CAD (C$) — Canadian Dollar", symbol: "C$" },
  { code: "AUD", label: "AUD (A$) — Australian Dollar", symbol: "A$" },
  { code: "SGD", label: "SGD (S$) — Singapore Dollar", symbol: "S$" },
  { code: "CHF", label: "CHF — Swiss Franc", symbol: "CHF " },
  { code: "AED", label: "AED — UAE Dirham", symbol: "AED " },
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number]["code"];

export function formatCurrency(amount: number, currency: string = "INR"): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const upper = currency.toUpperCase();
  const locale = upper === "INR" ? "en-IN" : "en-US";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: upper,
      maximumFractionDigits: upper === "JPY" ? 0 : 2,
    }).format(safeAmount);
  } catch {
    return `${upper} ${safeAmount.toFixed(2)}`;
  }
}

/**
 * Parses a YYYY-MM-DD date string into a UTC midnight Date instance.
 */
export function parseIsoDateOnly(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) {
    throw new Error(`Invalid date format "${value}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date "${value}".`);
  }
  return date;
}

export function formatDateOnly(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toISOString().slice(0, 10);
}

/**
 * Calculates inclusive calendar trip duration in days.
 * E.g. departure 2026-06-10 and return 2026-06-12 => 3 days.
 */
export function calculateDurationDays(departure: Date | string, returnDate: Date | string): number {
  const start = typeof departure === "string" ? parseIsoDateOnly(departure) : departure;
  const end = typeof returnDate === "string" ? parseIsoDateOnly(returnDate) : returnDate;
  const startMs = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  const endMs = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  if (endMs < startMs) {
    throw new Error("Return date must not be earlier than departure date.");
  }
  const diffDays = Math.round((endMs - startMs) / (1000 * 60 * 60 * 24));
  return diffDays + 1;
}

export function buildTripDateList(departure: Date | string, durationDays: number): Date[] {
  const start = typeof departure === "string" ? parseIsoDateOnly(departure) : departure;
  const result: Date[] = [];
  for (let i = 0; i < durationDays; i++) {
    result.push(
      new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + i))
    );
  }
  return result;
}

export function formatReadableDate(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

export function formatDateRange(departure: Date | string, returnDate: Date | string): string {
  const start = typeof departure === "string" ? new Date(departure) : departure;
  const end = typeof returnDate === "string" ? new Date(returnDate) : returnDate;
  const fmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  return `${fmt.format(start)} – ${fmt.format(end)}`;
}

export function formatDurationMinutes(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return "Flexible";
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}
