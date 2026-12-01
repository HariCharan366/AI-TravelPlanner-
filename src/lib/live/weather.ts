import {
  fetchJsonWithTimeoutAndRetry,
  getCachedExternalApi,
  setCachedExternalApi,
} from "@/lib/live/cache";
import { findTransitProfile } from "@/lib/planner/transit-and-costs";

export interface DailyWeatherForecast {
  date: string;
  weatherCode: number;
  conditionLabel: string;
  tempMaxC: number;
  tempMinC: number;
  precipitationMm: number;
  precipProbabilityPct: number | null;
  indoorSuggested: boolean;
  planningTip: string;
}

export interface TripWeatherSummary {
  destinationName: string;
  resolvedCoords: { lat: number; lng: number } | null;
  mode: "LIVE_FORECAST" | "SEASONAL_HISTORICAL" | "FALLBACK";
  source: "open-meteo" | "cache" | "fallback";
  attribution: string;
  days: DailyWeatherForecast[];
}

function decodeWmoCode(code: number): { label: string; isRainy: boolean } {
  if (code === 0) return { label: "Clear Sky", isRainy: false };
  if (code >= 1 && code <= 3) return { label: "Partly Cloudy", isRainy: false };
  if (code === 45 || code === 48) return { label: "Mist / Fog", isRainy: false };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { label: "Rain / Showers", isRainy: true };
  }
  if (code >= 71 && code <= 77) return { label: "Snow", isRainy: false };
  if (code >= 95) return { label: "Thunderstorms", isRainy: true };
  return { label: "Variable Conditions", isRainy: false };
}

function buildWeatherPlanningTip(params: {
  tempMaxC: number;
  tempMinC: number;
  precipitationMm: number;
  isRainy: boolean;
}): { indoorSuggested: boolean; planningTip: string } {
  if (params.isRainy || params.precipitationMm >= 4) {
    return {
      indoorSuggested: true,
      planningTip: `Rain expected (~${params.precipitationMm.toFixed(1)}mm) — carry an umbrella and prioritize covered halls, temples, or museums mid-day.`,
    };
  }
  if (params.tempMaxC >= 35) {
    return {
      indoorSuggested: false,
      planningTip: `Warm afternoon (${Math.round(params.tempMaxC)}°C) — cover outdoor forts/temples before 10:30 or after 16:30.`,
    };
  }
  if (params.tempMinC <= 10) {
    return {
      indoorSuggested: false,
      planningTip: `Cool morning/evening (${Math.round(params.tempMinC)}°C) — bring a light warm layer for dawn starts.`,
    };
  }
  return {
    indoorSuggested: false,
    planningTip: "Comfortable daytime conditions for walking circuits and open heritage sights.",
  };
}

async function resolveCoordsWithOpenMeteo(
  destinationName: string
): Promise<{ lat: number; lng: number } | null> {
  const staticHub = findTransitProfile(destinationName);
  if (staticHub.lat !== 0 && staticHub.lng !== 0) {
    return { lat: staticHub.lat, lng: staticHub.lng };
  }

  const cleanCity = destinationName.split(",")[0]?.trim() || destinationName.trim();
  if (!cleanCity) return null;

  const cacheKey = `geo:om:${cleanCity.toLowerCase()}`;
  const cached = await getCachedExternalApi<{ lat: number; lng: number }>(cacheKey);
  if (cached) return cached;

  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    cleanCity
  )}&count=1&format=json`;
  const data = await fetchJsonWithTimeoutAndRetry<{
    results?: Array<{ latitude?: number; longitude?: number }>;
  }>(url);

  const first = data?.results?.[0];
  if (
    typeof first?.latitude === "number" &&
    typeof first?.longitude === "number"
  ) {
    const coords = { lat: first.latitude, lng: first.longitude };
    await setCachedExternalApi({
      cacheKey,
      provider: "open-meteo-geocode",
      payload: coords,
      ttlSeconds: 30 * 24 * 3600,
    });
    return coords;
  }

  return null;
}

function shiftIsoDateYearsBack(isoDate: string, years: number): string {
  const parsed = new Date(`${isoDate}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  parsed.setUTCFullYear(parsed.getUTCFullYear() - years);
  return parsed.toISOString().slice(0, 10);
}

/**
 * Fetches cached or live per-day weather from Open-Meteo (zero API key, CC-BY 4.0).
 * Uses Forecast API for trips within 15 days, or Historical Archive (same calendar
 * dates from prior year) when dates exceed Open-Meteo's 16-day forecast horizon.
 */
export async function getWeatherForTrip(params: {
  destinationName: string;
  departureDate: string; // YYYY-MM-DD
  returnDate: string;    // YYYY-MM-DD
  explicitCoords?: { lat: number; lng: number } | null;
}): Promise<TripWeatherSummary> {
  const coords =
    params.explicitCoords ?? (await resolveCoordsWithOpenMeteo(params.destinationName));

  if (!coords) {
    return {
      destinationName: params.destinationName,
      resolvedCoords: null,
      mode: "FALLBACK",
      source: "fallback",
      attribution: "Weather data by Open-Meteo.com (CC-BY 4.0) · Offline fallback active",
      days: [],
    };
  }

  const now = new Date();
  const startMs = new Date(`${params.departureDate}T00:00:00.000Z`).getTime();
  const endMs = new Date(`${params.returnDate}T00:00:00.000Z`).getTime();
  const diffFromTodayDays = (startMs - now.getTime()) / (24 * 60 * 60 * 1000);
  const diffEndFromTodayDays = (endMs - now.getTime()) / (24 * 60 * 60 * 1000);

  const canUseForecast = diffFromTodayDays >= -1 && diffEndFromTodayDays <= 15;
  const mode: "LIVE_FORECAST" | "SEASONAL_HISTORICAL" = canUseForecast
    ? "LIVE_FORECAST"
    : "SEASONAL_HISTORICAL";

  const cacheKey = `weather:${mode}:${coords.lat.toFixed(2)},${coords.lng.toFixed(2)}:${
    params.departureDate
  }:${params.returnDate}`;

  const cached = await getCachedExternalApi<TripWeatherSummary>(cacheKey);
  if (cached) {
    return { ...cached, source: "cache" };
  }

  let queryStart = params.departureDate;
  let queryEnd = params.returnDate;
  let apiUrl = "";

  if (canUseForecast) {
    apiUrl = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&timezone=auto&start_date=${queryStart}&end_date=${queryEnd}`;
  } else {
    // Pick same calendar dates at least 1 year in the past so Archive API returns seasonal climate
    let yearsBack = 1;
    while (
      new Date(`${shiftIsoDateYearsBack(params.returnDate, yearsBack)}T00:00:00.000Z`).getTime() >
      now.getTime() - 7 * 24 * 3600 * 1000
    ) {
      yearsBack += 1;
      if (yearsBack > 5) break;
    }
    queryStart = shiftIsoDateYearsBack(params.departureDate, yearsBack);
    queryEnd = shiftIsoDateYearsBack(params.returnDate, yearsBack);
    apiUrl = `https://archive-api.open-meteo.com/v1/archive?latitude=${coords.lat}&longitude=${coords.lng}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto&start_date=${queryStart}&end_date=${queryEnd}`;
  }

  const raw = await fetchJsonWithTimeoutAndRetry<{
    daily?: {
      time?: string[];
      weather_code?: number[];
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      precipitation_sum?: number[];
      precipitation_probability_max?: Array<number | null>;
    };
  }>(apiUrl);

  if (!raw?.daily?.time || raw.daily.time.length === 0) {
    return {
      destinationName: params.destinationName,
      resolvedCoords: coords,
      mode: "FALLBACK",
      source: "fallback",
      attribution: "Weather data by Open-Meteo.com (CC-BY 4.0) · Offline fallback active",
      days: [],
    };
  }

  // Re-map returned daily indices onto requested trip dates when using seasonal archive
  const depDateObj = new Date(`${params.departureDate}T00:00:00.000Z`);
  const days: DailyWeatherForecast[] = raw.daily.time.map((_, idx) => {
    const targetDate = new Date(depDateObj.getTime() + idx * 24 * 3600 * 1000)
      .toISOString()
      .slice(0, 10);
    const wmo = raw.daily!.weather_code?.[idx] ?? 0;
    const maxC = raw.daily!.temperature_2m_max?.[idx] ?? 28;
    const minC = raw.daily!.temperature_2m_min?.[idx] ?? 20;
    const precipMm = raw.daily!.precipitation_sum?.[idx] ?? 0;
    const prob = raw.daily!.precipitation_probability_max?.[idx] ?? null;

    const { label, isRainy } = decodeWmoCode(wmo);
    const { indoorSuggested, planningTip } = buildWeatherPlanningTip({
      tempMaxC: maxC,
      tempMinC: minC,
      precipitationMm: precipMm,
      isRainy,
    });

    return {
      date: targetDate,
      weatherCode: wmo,
      conditionLabel: label,
      tempMaxC: Math.round(maxC * 10) / 10,
      tempMinC: Math.round(minC * 10) / 10,
      precipitationMm: Math.round(precipMm * 10) / 10,
      precipProbabilityPct: typeof prob === "number" ? prob : null,
      indoorSuggested,
      planningTip,
    };
  });

  const result: TripWeatherSummary = {
    destinationName: params.destinationName,
    resolvedCoords: coords,
    mode,
    source: "open-meteo",
    attribution:
      mode === "LIVE_FORECAST"
        ? "Live weather forecast by Open-Meteo.com (CC-BY 4.0)"
        : "Seasonal same-date reference via Open-Meteo.com Archive (CC-BY 4.0)",
    days,
  };

  await setCachedExternalApi({
    cacheKey,
    provider: "open-meteo",
    payload: result,
    ttlSeconds: mode === "LIVE_FORECAST" ? 6 * 3600 : 7 * 24 * 3600,
  });

  return result;
}
