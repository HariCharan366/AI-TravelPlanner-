import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  autocompleteDestinations,
  clearPlaceCacheForTests,
  getPlaceDetails,
  GoogleIntegrationError,
  hydratePlacesByIds,
  searchPlacesByText,
} from "@/lib/google/places";
import { computeRouteBetweenCoords } from "@/lib/google/routes";

describe("Google Places & Routes server integrations (mocked fetch)", () => {
  const originalKey = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  const originalLocationProvider = process.env.LOCATION_PROVIDER;

  beforeEach(() => {
    clearPlaceCacheForTests();
    process.env.GOOGLE_MAPS_SERVER_API_KEY = "test-google-server-key";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalKey === undefined) {
      delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
    } else {
      process.env.GOOGLE_MAPS_SERVER_API_KEY = originalKey;
    }
    if (originalLocationProvider === undefined) {
      delete process.env.LOCATION_PROVIDER;
    } else {
      process.env.LOCATION_PROVIDER = originalLocationProvider;
    }
  });

  it("throws MISSING_CONFIG cleanly when GOOGLE_MAPS_SERVER_API_KEY is unset in google mode", async () => {
    delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
    process.env.LOCATION_PROVIDER = "google";
    await expect(autocompleteDestinations("Kyoto")).rejects.toMatchObject({
      code: "MISSING_CONFIG",
      statusCode: 503,
    });
  });

  it("maps Places Autocomplete (New) predictions accurately", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          suggestions: [
            {
              placePrediction: {
                placeId: "ChIJA01I-8YIAWARkB3N8H9W_SA",
                text: { text: "Kyoto, Japan" },
                structuredFormat: {
                  mainText: { text: "Kyoto" },
                  secondaryText: { text: "Japan" },
                },
              },
            },
          ],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const results = await autocompleteDestinations("Kyoto");
    expect(results).toEqual([
      {
        placeId: "ChIJA01I-8YIAWARkB3N8H9W_SA",
        primaryText: "Kyoto",
        secondaryText: "Japan",
        fullText: "Kyoto, Japan",
      },
    ]);
  });

  it("hydrates Place Details with ephemeral cache and handles partial API failures gracefully", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("valid-place-1")) {
        return new Response(
          JSON.stringify({
            id: "valid-place-1",
            displayName: { text: "Fushimi Inari Taisha" },
            formattedAddress: "68 Fukakusa Yabunouchicho, Kyoto",
            location: { latitude: 34.9671, longitude: 135.7727 },
            rating: 4.7,
            userRatingCount: 42000,
            regularOpeningHours: { weekdayDescriptions: ["Monday: Open 24 hours"] },
            primaryType: "tourist_attraction",
            primaryTypeDisplayName: { text: "Shinto Shrine" },
          }),
          { status: 200 }
        );
      }
      return new Response("Not Found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const hydrated = await hydratePlacesByIds(["valid-place-1", "missing-place-2"]);
    expect(hydrated.status).toBe("partial_error");
    expect(hydrated.placesById["valid-place-1"]?.name).toBe("Fushimi Inari Taisha");
    expect(hydrated.placesById["valid-place-1"]?.lat).toBeCloseTo(34.9671);

    // Second call uses ephemeral cache for valid-place-1
    const cached = await getPlaceDetails("valid-place-1");
    expect(cached.name).toBe("Fushimi Inari Taisha");
  });

  it("handles quota exhaustion errors cleanly without inventing data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("Quota exceeded", { status: 429 }))
    );

    await expect(
      searchPlacesByText({ textQuery: "Museums in Lisbon" })
    ).rejects.toBeInstanceOf(GoogleIntegrationError);
  });

  it("parses Google Routes API v2 duration and distanceMeters", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            routes: [{ duration: "840s", distanceMeters: 3420 }],
          }),
          { status: 200 }
        )
      )
    );

    const route = await computeRouteBetweenCoords({
      origin: { lat: 35.0, lng: 135.7 },
      destination: { lat: 35.02, lng: 135.75 },
      travelMode: "TRANSIT",
    });

    expect(route).toEqual({
      durationMinutes: 14,
      distanceMeters: 3420,
      travelMode: "TRANSIT",
    });
  });
});
