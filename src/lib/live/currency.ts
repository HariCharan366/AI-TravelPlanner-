import { convertToInrEstimate } from "@/lib/budget/calculator";
import {
  fetchJsonWithTimeoutAndRetry,
  getCachedExternalApi,
  setCachedExternalApi,
} from "@/lib/live/cache";
import { SUPPORTED_CURRENCIES } from "@/lib/utils";

export interface CurrencyRatesResponse {
  base: string;
  date: string;
  rates: Record<string, number>;
  source: "frankfurter" | "cache" | "fallback";
  fallbackUsed: boolean;
  attribution: string;
}

const SUPPORTED_CODE_SET = new Set<string>(SUPPORTED_CURRENCIES.map((c) => c.code));

function buildStaticFallbackRates(base: string): Record<string, number> {
  const cleanBase = base.toUpperCase();
  const baseInrValue = convertToInrEstimate(1, cleanBase);
  const rates: Record<string, number> = {};

  for (const curr of SUPPORTED_CURRENCIES) {
    if (curr.code === cleanBase) {
      rates[curr.code] = 1;
      continue;
    }
    const targetInrValue = convertToInrEstimate(1, curr.code);
    rates[curr.code] =
      targetInrValue > 0 ? Number((baseInrValue / targetInrValue).toFixed(6)) : 1;
  }

  return rates;
}

/**
 * Fetches live ECB FX rates from Frankfurter (free, keyless, MIT) and caches in Postgres
 * for 24 hours. Degrades cleanly to deterministic static rates when offline or unavailable.
 */
export async function getCurrencyRates(baseCurrency: string): Promise<CurrencyRatesResponse> {
  const base = SUPPORTED_CODE_SET.has(baseCurrency.toUpperCase())
    ? baseCurrency.toUpperCase()
    : "INR";

  const cacheKey = `fx:frankfurter:${base}`;
  const cached = await getCachedExternalApi<CurrencyRatesResponse>(cacheKey);
  if (cached) {
    return {
      ...cached,
      source: "cache",
    };
  }

  // Note: ECB via Frankfurter excludes AED; compute AED cleanly from USD peg if present
  const symbols = SUPPORTED_CURRENCIES.map((c) => c.code)
    .filter((code) => code !== base && code !== "AED")
    .join(",");

  const url = `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(
    base
  )}&symbols=${encodeURIComponent(symbols)}`;

  const raw = await fetchJsonWithTimeoutAndRetry<{
    base?: string;
    date?: string;
    rates?: Record<string, number>;
  }>(url);

  if (raw?.rates && typeof raw.rates === "object") {
    const mergedRates: Record<string, number> = {
      [base]: 1,
      ...raw.rates,
    };

    // Derive AED cleanly via USD peg (1 USD = 3.6725 AED) if USD rate is available
    if (base === "AED" && !mergedRates["USD"]) {
      // fallback for base AED
      const staticMap = buildStaticFallbackRates("AED");
      return {
        base,
        date: new Date().toISOString().slice(0, 10),
        rates: staticMap,
        source: "fallback",
        fallbackUsed: true,
        attribution: "Static reference rate (Frankfurter/ECB does not quote AED directly)",
      };
    }
    if (!mergedRates["AED"] && typeof mergedRates["USD"] === "number") {
      mergedRates["AED"] = Number((mergedRates["USD"] * 3.6725).toFixed(6));
    }

    const response: CurrencyRatesResponse = {
      base,
      date: raw.date ?? new Date().toISOString().slice(0, 10),
      rates: mergedRates,
      source: "frankfurter",
      fallbackUsed: false,
      attribution: `ECB daily reference rate via Frankfurter.dev (${raw.date ?? "latest"})`,
    };

    await setCachedExternalApi({
      cacheKey,
      provider: "frankfurter",
      payload: response,
      ttlSeconds: 24 * 3600,
    });

    return response;
  }

  return {
    base,
    date: new Date().toISOString().slice(0, 10),
    rates: buildStaticFallbackRates(base),
    source: "fallback",
    fallbackUsed: true,
    attribution: "Offline reference exchange rates (live FX temporarily unavailable)",
  };
}
