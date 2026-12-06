import { describe, expect, it } from "vitest";
import {
  findNearestAirports,
  getAirportsCatalogCount,
  MAX_AIRPORT_CATCHMENT_KM,
  resolveFlightRoute,
} from "@/lib/planner/airports";
import {
  calculateExpectedTravelPlan,
  computeJourneyWindowForTrip,
  estimateAirportTransferCostInr,
  estimateFlightFarePerPersonOneWayInr,
  FLIGHT_STYLE_MULTIPLIERS,
  LONG_DISTANCE_FLIGHT_THRESHOLD_KM,
  resolveIntercityMode,
} from "@/lib/planner/transit-and-costs";
import { buildGoogleFlightsSearchUrl } from "@/lib/maps/links";
import {
  createTripSchema,
  transitEstimateRequestSchema,
  updateTripMetadataSchema,
} from "@/lib/validation/trip";

describe("Offline Airports Lookup & Flight Route Resolution (OurAirports Public Domain)", () => {
  it("loads a trimmed commercial OurAirports catalog under 500 KB", () => {
    const count = getAirportsCatalogCount();
    expect(count).toBeGreaterThan(2500);
    expect(count).toBeLessThan(6000);
  });

  it("finds closest scheduled commercial airports for Hyderabad, Goa, Delhi, and Kochi", () => {
    const hyd = findNearestAirports(17.385, 78.4867, 2);
    expect(hyd[0]?.airport.iata).toBe("HYD");
    expect(hyd[0]?.straightKm).toBeLessThan(40);
    expect(hyd[0]?.roadKm).toBeGreaterThanOrEqual(hyd[0]?.straightKm ?? 0);

    const goa = findNearestAirports(15.2993, 74.124, 2);
    expect(["GOI", "GOX"]).toContain(goa[0]?.airport.iata);

    const del = findNearestAirports(28.6139, 77.209, 2);
    expect(del[0]?.airport.iata).toBe("DEL");

    const cok = findNearestAirports(9.9312, 76.2673, 2);
    expect(cok[0]?.airport.iata).toBe("COK");
  });

  it("resolves valid flight pairs and rejects >150km catchments or same-airport hubs", () => {
    const hydToGoa = resolveFlightRoute(
      { lat: 17.385, lng: 78.4867 },
      { lat: 15.2993, lng: 74.124 }
    );
    expect(hydToGoa.available).toBe(true);
    if (hydToGoa.available) {
      expect(hydToGoa.originAirport.iata).toBe("HYD");
      expect(["GOI", "GOX"]).toContain(hydToGoa.destinationAirport.iata);
      expect(hydToGoa.greatCircleKm).toBeGreaterThan(400);
    }

    // Remote mid-ocean / Antarctic coordinate far outside 150 km airport catchment
    const remoteRoute = resolveFlightRoute(
      { lat: 17.385, lng: 78.4867 },
      { lat: -48.5, lng: -123.4 }
    );
    expect(remoteRoute.available).toBe(false);
    if (!remoteRoute.available) {
      expect(remoteRoute.reason).toMatch(new RegExp(String(MAX_AIRPORT_CATCHMENT_KM)));
    }

    // Nearby cities sharing the same airport catchment (e.g., Guntur & Vijayawada both -> VGA)
    const sameCatchment = resolveFlightRoute(
      { lat: 16.3067, lng: 80.4365 },
      { lat: 16.5062, lng: 80.648 }
    );
    expect(sameCatchment.available).toBe(false);
    if (!sameCatchment.available) {
      expect(sameCatchment.reason).toMatch(/same airport catchment/i);
    }
  });
});

describe("Flight Fare & Door-to-Door Duration Estimates + Mode Resolver", () => {
  it("estimates distance-band INR fares scaled by style and cab airport transfers", () => {
    const budgetFare = estimateFlightFarePerPersonOneWayInr(530, "BUDGET");
    const moderateFare = estimateFlightFarePerPersonOneWayInr(530, "MODERATE");
    const luxuryFare = estimateFlightFarePerPersonOneWayInr(530, "LUXURY");

    expect(moderateFare).toBeGreaterThan(budgetFare);
    expect(luxuryFare).toBeGreaterThan(moderateFare);
    expect(luxuryFare).toBe(Math.round(moderateFare * FLIGHT_STYLE_MULTIPLIERS.LUXURY));

    // > 4 passengers needs 2 cabs for airport transfers
    const oneCab = estimateAirportTransferCostInr(25, 2);
    const twoCabs = estimateAirportTransferCostInr(25, 5);
    expect(twoCabs).toBe(oneCab * 2);
  });

  it("formats Google Flights search links properly without API keys", () => {
    const url = buildGoogleFlightsSearchUrl({
      originIata: "hyd",
      destinationIata: "goi",
      departureDate: "2026-12-10",
      returnDate: "2026-12-14",
    });
    expect(url).toContain("https://www.google.com/travel/flights?q=");
    expect(new URL(url).searchParams.get("q")).toBe(
      "Flights from HYD to GOI on 2026-12-10 through 2026-12-14"
    );
  });

  it("preserves exact legacy AUTO journey windows while FLIGHT yields earlier Day-1 start & later Day-N cutoff", () => {
    const autoHydGoa = calculateExpectedTravelPlan({
      originName: "Hyderabad",
      destinationId: "goa-india",
      destinationName: "Goa, India",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
      travelStyle: "MODERATE",
      intercityTransportMode: "AUTO",
      departureDate: "2026-12-10",
      returnDate: "2026-12-13",
    });

    const trainHydGoa = calculateExpectedTravelPlan({
      originName: "Hyderabad",
      destinationId: "goa-india",
      destinationName: "Goa, India",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
      travelStyle: "MODERATE",
      intercityTransportMode: "TRAIN",
      departureDate: "2026-12-10",
      returnDate: "2026-12-13",
    });

    const flightHydGoa = calculateExpectedTravelPlan({
      originName: "Hyderabad",
      destinationId: "goa-india",
      destinationName: "Goa, India",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
      travelStyle: "MODERATE",
      intercityTransportMode: "FLIGHT",
      departureDate: "2026-12-10",
      returnDate: "2026-12-13",
    });

    // AUTO must preserve exact computeJourneyWindowForTrip default behavior
    const directLegacyWindow = computeJourneyWindowForTrip({
      approxRoadKmOneWay: autoHydGoa.approxRoadKmOneWay,
      durationDays: 4,
      travelStyle: "MODERATE",
      hasOrigin: true,
    });
    expect(autoHydGoa.journeyWindow).toEqual(directLegacyWindow);

    // FLIGHT is dramatically faster door-to-door than TRAIN on Hyderabad -> Goa (~650+ km)
    expect(flightHydGoa.resolvedIntercityMode).toBe("FLIGHT");
    expect(flightHydGoa.flightEstimate.available).toBe(true);
    expect(flightHydGoa.flightEstimate.note).toMatch(/Estimated fare range, not a live price/i);
    expect(flightHydGoa.flightEstimate.googleFlightsUrl).toContain("google.com/travel/flights");
    expect(flightHydGoa.journeyWindow.oneWayTravelMinutes).toBeLessThan(
      trainHydGoa.journeyWindow.oneWayTravelMinutes
    );
    expect(flightHydGoa.journeyWindow.day1ArrivalStartTime <= trainHydGoa.journeyWindow.day1ArrivalStartTime).toBe(true);
    expect(flightHydGoa.journeyWindow.lastDayReturnCutoffTime >= trainHydGoa.journeyWindow.lastDayReturnCutoffTime).toBe(true);
    expect(flightHydGoa.intercityAllocatedCost).toBeGreaterThan(0);

    // Long route Delhi -> Kochi (~2500+ km): AUTO recommends FLIGHT without forcing it
    const autoDelhiKochi = calculateExpectedTravelPlan({
      originName: "Delhi",
      destinationId: "kochi-india",
      destinationName: "Kochi, Kerala, India",
      durationDays: 5,
      travellersCount: 2,
      currency: "USD",
      travelStyle: "MODERATE",
      intercityTransportMode: "AUTO",
    });
    expect((autoDelhiKochi.approxRoadKmOneWay ?? 0) >= LONG_DISTANCE_FLIGHT_THRESHOLD_KM).toBe(true);
    expect(autoDelhiKochi.flightAdvisoryNote).toBeTruthy();
    expect(autoDelhiKochi.estimatedFlightSavingsMinutes).toBeGreaterThan(60);

    // USD conversion sanity on Flight estimate
    const flightDelhiKochiUsd = calculateExpectedTravelPlan({
      originName: "Delhi",
      destinationId: "kochi-india",
      destinationName: "Kochi, Kerala, India",
      durationDays: 5,
      travellersCount: 2,
      currency: "USD",
      travelStyle: "MODERATE",
      intercityTransportMode: "FLIGHT",
    });
    expect(flightDelhiKochiUsd.resolvedIntercityMode).toBe("FLIGHT");
    expect(flightDelhiKochiUsd.flightEstimate.rangeLabel).toContain("USD");
    expect(flightDelhiKochiUsd.journeyWindow.oneWayTravelMinutes).toBeLessThan(600);
  });

  it("falls back to AUTO with clear warning when requested mode is unavailable", () => {
    const res = resolveIntercityMode(
      "FLIGHT",
      {
        train: { available: true, estimatedDoorToDoorMinutes: 150, estimatedRoundTripCost: 800 },
        bus: { available: true, estimatedDoorToDoorMinutes: 170, estimatedRoundTripCost: 700 },
        flight: {
          available: false,
          doorToDoorMinutes: null,
          estimatedRoundTripCost: null,
          unavailableReason: "Origin and destination share the same airport catchment (VGA).",
        },
      },
      { hasOrigin: true, approxRoadKmOneWay: 42 }
    );

    expect(res.usedRequestedFallback).toBe(true);
    expect(res.effectiveMode).toBe("TRAIN");
    expect(res.fallbackWarning).toMatch(/switched to auto/i);
  });
});

describe("IntercityTransportMode Validation Schemas", () => {
  it("accepts AUTO, TRAIN, BUS, FLIGHT and rejects invalid intercity modes", () => {
    const baseTrip = {
      destinationName: "Goa",
      destinationPlaceId: "curated:goa-india",
      originName: "Hyderabad",
      originPlaceId: "",
      departureDate: "2026-12-10",
      returnDate: "2026-12-13",
      travellersCount: 2,
      totalBudget: 35000,
      currency: "INR",
      travelStyle: "MODERATE",
      interests: ["Beaches", "Food"],
      additionalPreferences: "",
    };

    for (const mode of ["AUTO", "TRAIN", "BUS", "FLIGHT"] as const) {
      const ok = createTripSchema.safeParse({ ...baseTrip, intercityTransportMode: mode });
      expect(ok.success).toBe(true);
      const patchOk = updateTripMetadataSchema.safeParse({ intercityTransportMode: mode });
      expect(patchOk.success).toBe(true);
      const estOk = transitEstimateRequestSchema.safeParse({
        originName: "Hyderabad",
        destinationName: "Goa",
        intercityTransportMode: mode,
      });
      expect(estOk.success).toBe(true);
    }

    const defaulted = createTripSchema.safeParse(baseTrip);
    expect(defaulted.success).toBe(true);
    if (defaulted.success) {
      expect(defaulted.data.intercityTransportMode).toBe("AUTO");
    }

    const bad = createTripSchema.safeParse({ ...baseTrip, intercityTransportMode: "HELICOPTER" });
    expect(bad.success).toBe(false);
    const patchBad = updateTripMetadataSchema.safeParse({ intercityTransportMode: "CRUISE" });
    expect(patchBad.success).toBe(false);
  });
});
