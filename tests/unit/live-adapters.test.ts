import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrencyRates } from "@/lib/live/currency";
import { getPlacePhotosForTrip } from "@/lib/live/place-photos";
import { getWeatherForTrip } from "@/lib/live/weather";
import { lookupCityCoordinates } from "@/lib/planner/public-places";

const cacheStore = new Map<string, unknown>();

vi.mock("@/lib/live/cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live/cache")>();
  return {
    ...actual,
    getCachedExternalApi: vi.fn(async (key: string) => cacheStore.get(key) ?? null),
    setCachedExternalApi: vi.fn(async ({ cacheKey, payload }: { cacheKey: string; payload: unknown }) => {
      cacheStore.set(cacheKey, payload);
    }),
  };
});

describe("Milestone 2 — Free Live Adapters (Open-Meteo, Frankfurter, Nominatim Cache)", () => {
  beforeEach(() => {
    cacheStore.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("fetches near-term Open-Meteo forecast with CC-BY 4.0 attribution and rain-aware indoor suggestions", async () => {
    const today = new Date();
    const dep = new Date(today.getTime() + 2 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const ret = new Date(today.getTime() + 3 * 24 * 3600 * 1000).toISOString().slice(0, 10);

    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        daily: {
          time: [dep, ret],
          weather_code: [63, 0],
          temperature_2m_max: [29.4, 36.2],
          temperature_2m_min: [22.1, 25.0],
          precipitation_sum: [12.5, 0],
          precipitation_probability_max: [85, 10],
        },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await getWeatherForTrip({
      destinationName: "Jaipur, India",
      departureDate: dep,
      returnDate: ret,
      explicitCoords: { lat: 26.9124, lng: 75.7873 },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("api.open-meteo.com/v1/forecast");
    expect(res.mode).toBe("LIVE_FORECAST");
    expect(res.source).toBe("open-meteo");
    expect(res.attribution).toContain("Open-Meteo.com (CC-BY 4.0)");
    expect(res.days).toHaveLength(2);
    expect(res.days[0]?.indoorSuggested).toBe(true);
    expect(res.days[0]?.planningTip).toMatch(/umbrella|indoor/i);
    expect(res.days[1]?.planningTip).toMatch(/10:30|16:30|Warm afternoon/i);

    // Second lookup serves straight from cache with 0 additional HTTP requests
    const cachedRes = await getWeatherForTrip({
      destinationName: "Jaipur, India",
      departureDate: dep,
      returnDate: ret,
      explicitCoords: { lat: 26.9124, lng: 75.7873 },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cachedRes.source).toBe("cache");
  });

  it("uses historical archive reference for dates beyond 16-day horizon and degrades gracefully on 5xx", async () => {
    const farFutureStart = "2028-02-10";
    const farFutureEnd = "2028-02-11";

    const archiveFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        daily: {
          time: ["2026-02-10", "2026-02-11"],
          weather_code: [1, 2],
          temperature_2m_max: [27.0, 28.0],
          temperature_2m_min: [15.0, 16.0],
          precipitation_sum: [0, 0],
        },
      }),
    });
    vi.stubGlobal("fetch", archiveFetch);

    const hist = await getWeatherForTrip({
      destinationName: "Goa, India",
      departureDate: farFutureStart,
      returnDate: farFutureEnd,
      explicitCoords: { lat: 15.2993, lng: 74.124 },
    });

    expect(String(archiveFetch.mock.calls[0]?.[0])).toContain("archive-api.open-meteo.com/v1/archive");
    expect(hist.mode).toBe("SEASONAL_HISTORICAL");
    expect(hist.days[0]?.date).toBe(farFutureStart);

    // Upstream failure fallback (different coords so cache misses)
    const failingFetch = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    vi.stubGlobal("fetch", failingFetch);

    const fallback = await getWeatherForTrip({
      destinationName: "Shimla, India",
      departureDate: farFutureStart,
      returnDate: farFutureEnd,
      explicitCoords: { lat: 31.1048, lng: 77.1734 },
    });
    expect(fallback.mode).toBe("FALLBACK");
    expect(fallback.source).toBe("fallback");
    expect(fallback.days).toEqual([]);
  });

  it("fetches Frankfurter FX rates cleanly, derives AED, caches 24h, and falls back on error", async () => {
    const fxFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        base: "INR",
        date: "2026-12-01",
        rates: { USD: 0.0119, EUR: 0.011, GBP: 0.0094 },
      }),
    });
    vi.stubGlobal("fetch", fxFetch);

    const live = await getCurrencyRates("INR");
    expect(live.source).toBe("frankfurter");
    expect(live.fallbackUsed).toBe(false);
    expect(live.rates["USD"]).toBe(0.0119);
    expect(live.rates["AED"]).toBeGreaterThan(0.04);

    // Cache hit avoids second HTTP request
    const cached = await getCurrencyRates("INR");
    expect(fxFetch).toHaveBeenCalledTimes(1);
    expect(cached.source).toBe("cache");

    // Fallback when uncached base hits upstream 503
    const failFetch = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    vi.stubGlobal("fetch", failFetch);

    const offline = await getCurrencyRates("EUR");
    expect(offline.source).toBe("fallback");
    expect(offline.fallbackUsed).toBe(true);
    expect(offline.rates["INR"]).toBeGreaterThan(50);
  });

  it("caches Nominatim geocoding results to minimize repeat calls", async () => {
    const geoFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => [
        {
          display_name: "Sattenapalli, Palnadu, Andhra Pradesh, India",
          name: "Sattenapalli",
          lat: "16.3958",
          lon: "80.1502",
        },
      ],
    });
    vi.stubGlobal("fetch", geoFetch);

    const first = await lookupCityCoordinates("Sattenapalli");
    expect(first?.lat).toBeCloseTo(16.3958, 3);
    expect(geoFetch).toHaveBeenCalledTimes(1);

    const second = await lookupCityCoordinates("Sattenapalli");
    expect(second?.resolvedName).toContain("Sattenapalli");
    expect(geoFetch).toHaveBeenCalledTimes(1);
  });

  it("fetches and caches free Wikipedia thumbnails (normalizing APP2 JPEGs) as base64 data URLs", async () => {
    const fakeJpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const app2IccJpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe2, 0x00, 0x10]);
    const tag = Date.now();
    const aguadaTitle = `Aguada Lighthouse Mock ${tag}`;
    const chaporaTitle = `Chapora Cliff Mock ${tag}`;

    const wikiFetch = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = decodeURIComponent(String(input)).replace(/\+/g, " ");
      if (url.includes("en.wikipedia.org") && url.includes("Aguada Lighthouse")) {
        return {
          ok: true,
          json: async () => ({
            query: {
              pages: {
                "123": {
                  title: "Fort Aguada",
                  thumbnail: {
                    source: "https://upload.wikimedia.org/wikipedia/commons/thumb/fort.jpg",
                  },
                },
              },
            },
          }),
        };
      }
      if (url.includes("en.wikipedia.org") && url.includes("Chapora Cliff")) {
        return {
          ok: true,
          json: async () => ({
            query: {
              pages: {
                "456": {
                  title: "Chapora Fort",
                  thumbnail: {
                    source: "https://upload.wikimedia.org/wikipedia/commons/thumb/chapora.jpg",
                  },
                },
              },
            },
          }),
        };
      }
      if (url.includes("chapora.jpg")) {
        return {
          ok: true,
          headers: new Headers({ "content-type": "image/jpeg" }),
          arrayBuffer: async () => app2IccJpegBytes.buffer,
        };
      }
      if (url.includes("fort.jpg")) {
        return {
          ok: true,
          headers: new Headers({ "content-type": "image/jpeg" }),
          arrayBuffer: async () => fakeJpegBytes.buffer,
        };
      }
      return { ok: false, status: 404 };
    });
    vi.stubGlobal("fetch", wikiFetch);

    const photos = await getPlacePhotosForTrip({
      destinationName: "Goa, India",
      placeTitles: [aguadaTitle, chaporaTitle],
      maxPhotos: 2,
    });

    expect(photos.length).toBe(2);
    expect(photos[0]?.title).toBe(aguadaTitle);
    expect(photos[0]?.imageFormat).toBe("JPEG");
    expect(photos[0]?.dataUrl.startsWith("data:image/jpeg;base64,")).toBe(true);

    // APP2 (0xFF 0xE2) gets a JFIF APP0 header prepended right after SOI (FF D8 -> /9j/4AAQSkZJRg...)
    expect(photos[1]?.title).toBe(chaporaTitle);
    expect(photos[1]?.dataUrl.startsWith("data:image/jpeg;base64,/9j/4AAQSkZJRg")).toBe(true);
  });
});
