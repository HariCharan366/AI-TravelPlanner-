import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CreateTripForm } from "@/components/trips/create-trip-form";
import { StyleBudgetPanel } from "@/components/trips/style-budget-panel";
import { TransportModeSelector } from "@/components/trips/transport-mode-selector";
import { estimateBudgetByStyle, suggestBudgetFixes } from "@/lib/budget/style-estimates";
import { BudgetManager } from "@/components/trips/budget-manager";
import { TripNavigationPanel } from "@/components/trips/trip-navigation-panel";
import { StayAndFoodGuideCard } from "@/components/trips/stay-and-food-guide-card";
import { PlacesDirectory } from "@/components/trips/places-directory";
import { CURATED_VENUE_DISCLAIMER_TEXT } from "@/components/trips/venue-disclaimer";
import { DestinationSelectorInput } from "@/components/trips/destination-selector-input";
import { WeatherForecastStrip } from "@/components/trips/weather-forecast-strip";
import { BrandLogo } from "@/components/layout/brand-logo";
import { GenerationEngineBadge } from "@/components/trips/generation-engine-badge";
import { TravelAssistantPanel } from "@/components/trips/travel-assistant-panel";
import {
  formatGenerationEngineLabel,
  selectPrimaryGenerationMetadata,
} from "@/lib/ai/engine-label";
import { calculateBudgetSummary } from "@/lib/budget/calculator";
import { calculateExpectedTravelPlan } from "@/lib/planner/transit-and-costs";

describe("UI Components — CreateTripForm, BudgetManager, TripNavigationPanel", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("starts CreateTripForm without pre-selected defaults so users choose fields on their own, while keeping default currency", async () => {
    render(
      <CreateTripForm
        defaults={{
          currency: "INR",
          travelStyle: null,
          interests: [],
          additionalNotes: "",
        }}
      />
    );

    expect(screen.getByLabelText(/Departure Date/i)).toHaveValue("");
    expect(screen.getByLabelText(/Return Date/i)).toHaveValue("");
    expect(screen.getByLabelText(/Number of Travellers/i)).toHaveValue(null);
    expect(screen.getByLabelText(/Total Trip Budget/i)).toHaveValue(null);
    expect(screen.getByText(/Not selected/i)).toBeInTheDocument();

    const submitBtn = screen.getByRole("button", { name: /Generate Trip Itinerary/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/enter or select a valid destination/i);
    });
  });

  it("renders all 7 categories and live-recalculates BudgetManager overrun warnings", () => {
    const summary = calculateBudgetSummary({
      totalBudget: 1000,
      travellersCount: 2,
      currency: "USD",
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 350 },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 100 },
        { category: "FOOD", estimatedAmount: 200 },
        { category: "ATTRACTIONS", estimatedAmount: 100 },
        { category: "ACTIVITIES", estimatedAmount: 50 },
        { category: "SHOPPING", estimatedAmount: 50 },
        { category: "MISCELLANEOUS", estimatedAmount: 50 },
      ],
    });

    render(
      <BudgetManager
        tripId="trip-1"
        travellersCount={2}
        budgetSummary={summary}
        days={[
          {
            dayNumber: 1,
            id: "d1",
            date: "2026-12-01",
            title: "Heritage Day",
            summary: null,
            practicalTip: null,
            activities: [],
          },
        ]}
        onBudgetUpdated={vi.fn()}
        onJumpToItinerary={vi.fn()}
      />
    );

    expect(screen.getByText(/sit within your stated budget/i)).toBeInTheDocument();
    expect(screen.getByText("Attractions")).toBeInTheDocument();
    expect(screen.getByText("Activities")).toBeInTheDocument();
    expect(screen.getByText(/Estimated Daily Budget Breakdown/i)).toBeInTheDocument();

    const accomInput = screen.getByLabelText(/Estimated Amount \(USD\)/i, {
      selector: "#exp-amount-ACCOMMODATION",
    });
    fireEvent.change(accomInput, { target: { value: "800" } });

    expect(screen.getByRole("alert")).toHaveTextContent(/exceed your target budget/i);
  });

  it("renders free Google Maps search and directions links without API keys", () => {
    render(
      <TripNavigationPanel
        destinationName="Jaipur, Rajasthan, India"
        originName="Bengaluru, India"
        stops={[
          {
            id: "s1",
            dayNumber: 1,
            title: "Amber Fort",
            category: "ATTRACTION",
            startTime: "09:00",
            endTime: "11:30",
            sourceType: "CURATED_GUIDE",
            isVerifiedPlace: true,
          },
        ]}
        selectedDayNumber="ALL"
        onSelectDayNumber={vi.fn()}
        selectedActivityId={null}
        onSelectActivity={vi.fn()}
        dayNumbers={[1]}
      />
    );

    expect(screen.getByRole("link", { name: /Open Destination in Google Maps/i })).toHaveAttribute(
      "href",
      expect.stringContaining("https://www.google.com/maps/search/")
    );
    expect(screen.getByRole("link", { name: /Directions from Bengaluru, India/i })).toHaveAttribute(
      "href",
      expect.stringContaining("https://www.google.com/maps/dir/")
    );
    expect(screen.getByText("Amber Fort")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Search in Maps/i })).toHaveAttribute(
      "href",
      expect.stringContaining("https://www.google.com/maps/search/")
    );
  });

  it("renders low-cost clean lodge zones, famous dishes, and Google Maps heritage links in StayAndFoodGuideCard", () => {
    render(
      <StayAndFoodGuideCard
        destinationName="Guntur, Andhra Pradesh, India"
        destinationPlaceId="curated:guntur-india"
      />
    );

    expect(screen.getByText(/Low-Cost Lodges & Good-Living Areas/i)).toBeInTheDocument();
    expect(screen.getByText(/Arundelpet & Brodipet Central Zone/i)).toBeInTheDocument();
    expect(screen.getByText(/Guntur Mirchi Bajji/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Search Reasonable Food in Google Maps/i })).toHaveAttribute(
      "href",
      expect.stringContaining("https://www.google.com/maps/search/")
    );
    expect(screen.getByRole("link", { name: /Search Temples/i })).toHaveAttribute(
      "href",
      expect.stringContaining("https://www.google.com/maps/search/")
    );
    expect(screen.getByRole("link", { name: /Search Historical Sights/i })).toHaveAttribute(
      "href",
      expect.stringContaining("https://www.google.com/maps/search/")
    );
    const disclaimers = screen.getAllByTestId("venue-disclaimer");
    expect(disclaimers).toHaveLength(2);
    for (const d of disclaimers) {
      expect(d).toHaveTextContent(CURATED_VENUE_DISCLAIMER_TEXT);
    }
  });

  it("renders Google Maps verification disclaimers below both Attractions and Dining sections in PlacesDirectory", () => {
    render(
      <PlacesDirectory
        destinationName="Jaipur, Rajasthan, India"
        destinationPlaceId="curated:jaipur-india"
        currency="INR"
        days={[
          {
            id: "d1",
            dayNumber: 1,
            date: "2026-12-10",
            title: "Day 1",
            summary: null,
            practicalTip: null,
            activities: [
              {
                id: "a1",
                dayId: "d1",
                orderIndex: 0,
                period: "MORNING",
                category: "ATTRACTION",
                title: "Amber Fort",
                description: "Historic hilltop fort",
                startTime: "09:00",
                endTime: "11:00",
                durationMinutes: 120,
                estimatedCost: 500,
                costBasis: "Entry fee",
                travelMinutesFromPrev: null,
                travelDistanceMeters: null,
                googlePlaceId: "curated:jaipur-amber-fort",
                sourceType: "CURATED_GUIDE",
                isVerifiedPlace: true,
                cuisineType: null,
                userNotes: null,
              },
              {
                id: "a2",
                dayId: "d1",
                orderIndex: 1,
                period: "AFTERNOON",
                category: "RESTAURANT",
                title: "Lunch: Laxmi Misthan Bhandar (LMB), Johari Bazaar",
                description: "Heritage vegetarian dining",
                startTime: "12:30",
                endTime: "13:45",
                durationMinutes: 75,
                estimatedCost: 620,
                costBasis: "Mid-range dining",
                travelMinutesFromPrev: null,
                travelDistanceMeters: null,
                googlePlaceId: "curated-food:jaipur-food-lmb",
                sourceType: "CURATED_GUIDE",
                isVerifiedPlace: true,
                cuisineType: "Rajasthani Vegetarian",
                userNotes: null,
              },
            ],
          },
        ]}
      />
    );

    const disclaimers = screen.getAllByTestId("venue-disclaimer");
    expect(disclaimers).toHaveLength(4);
    expect(screen.getByRole("heading", { name: /Attractions & Planned Stops/i })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /Regional Food Categories & Dining Guides/i })
    ).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Search in Google Maps/i }).length).toBeGreaterThanOrEqual(2);
  });

  it("renders Expected Travel Options card in BudgetManager with Train, Bus, and real local modes", () => {
    const summary = calculateBudgetSummary({
      totalBudget: 5000,
      travellersCount: 2,
      currency: "INR",
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 1800 },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 1100 },
        { category: "FOOD", estimatedAmount: 1300 },
      ],
    });
    const travelPlan = calculateExpectedTravelPlan({
      originName: "Vijayawada",
      destinationId: "curated:guntur-india",
      destinationName: "Guntur, Andhra Pradesh, India",
      durationDays: 3,
      travellersCount: 2,
      currency: "INR",
      travelStyle: "BUDGET",
      budgetConstrained: true,
    });

    render(
      <BudgetManager
        tripId="trip-gnt"
        travellersCount={2}
        destinationName="Guntur, Andhra Pradesh, India"
        originName="Vijayawada"
        expectedTravelPlan={travelPlan}
        budgetSummary={summary}
        days={[]}
        onBudgetUpdated={vi.fn()}
        onJumpToItinerary={vi.fn()}
      />
    );

    expect(screen.getByText(/Expected Travel Options & Local Transit/i)).toBeInTheDocument();
    expect(screen.getByText(/Guntur Junction \(GNT\)/i)).toBeInTheDocument();
    expect(screen.getByText(/NTR Bus Station \(APSRTC\)/i)).toBeInTheDocument();
    expect(screen.getByText(/APSRTC City & Rural Buses/i)).toBeInTheDocument();
  });

  it("fetches matching locations for any searched town in DestinationSelectorInput and lets user select it", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        destinations: [
          {
            destinationId: "hub:sattenapalli",
            slug: "sattenapalli",
            name: "Sattenapalli",
            country: "India",
            region: "Andhra Pradesh",
            fullName: "Sattenapalli, Andhra Pradesh, India",
            bestSeason: "Rail: Sattenapalli Railway Station (SAP)",
            source: "REGIONAL_HUB",
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchSpy);

    const onSelect = vi.fn();
    try {
      render(
        <DestinationSelectorInput
          id="origin-test"
          label="Starting Location (Optional)"
          placeholder="Type any town..."
          valueName="Sattenapalli"
          valuePlaceId=""
          onChangeName={vi.fn()}
          onSelectCurated={onSelect}
          onClear={vi.fn()}
          icon="pin"
          badgeMode="origin"
        />
      );

      const input = screen.getByRole("combobox", { name: /Starting Location/i });
      fireEvent.focus(input);

      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledWith(
          "/api/destinations/search?q=Sattenapalli",
          expect.objectContaining({ signal: expect.any(AbortSignal) })
        );
        expect(screen.getByText(/Sattenapalli, Andhra Pradesh, India/i)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("option", { name: /Sattenapalli, Andhra Pradesh, India/i }));
      expect(onSelect).toHaveBeenCalledWith({
        name: "Sattenapalli, Andhra Pradesh, India",
        placeId: "hub:sattenapalli",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("renders WeatherForecastStrip and switches display currency cleanly in BudgetManager", async () => {
    render(
      <WeatherForecastStrip
        selectedDate="2026-12-01"
        weather={{
          destinationName: "Jaipur, India",
          resolvedCoords: { lat: 26.91, lng: 75.78 },
          mode: "LIVE_FORECAST",
          source: "open-meteo",
          attribution: "Live weather forecast by Open-Meteo.com (CC-BY 4.0)",
          days: [
            {
              date: "2026-12-01",
              weatherCode: 61,
              conditionLabel: "Rain / Showers",
              tempMaxC: 27,
              tempMinC: 19,
              precipitationMm: 6.4,
              precipProbabilityPct: 75,
              indoorSuggested: true,
              planningTip: "Carry an umbrella and prioritize covered temples.",
            },
          ],
        }}
      />
    );
    expect(screen.getByText(/Live weather forecast by Open-Meteo\.com/i)).toBeInTheDocument();
    expect(screen.getByText(/Rain \/ Showers/i)).toBeInTheDocument();

    const fxFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ok: true,
        fx: {
          base: "INR",
          date: "2026-12-01",
          rates: { INR: 1, USD: 0.012 },
          source: "frankfurter",
          fallbackUsed: false,
          attribution: "ECB daily reference rate via Frankfurter.dev (2026-12-01)",
        },
      }),
    });
    vi.stubGlobal("fetch", fxFetch);

    try {
      const summary = calculateBudgetSummary({
        totalBudget: 10000,
        travellersCount: 2,
        currency: "INR",
        expenses: [{ category: "ACCOMMODATION", estimatedAmount: 4000 }],
      });

      render(
        <BudgetManager
          tripId="trip-fx"
          travellersCount={2}
          budgetSummary={summary}
          days={[]}
          onBudgetUpdated={vi.fn()}
          onJumpToItinerary={vi.fn()}
        />
      );

      const select = screen.getByLabelText(/View budget in currency/i);
      fireEvent.change(select, { target: { value: "USD" } });

      await waitFor(() => {
        expect(fxFetch).toHaveBeenCalledWith("/api/live/currency?base=INR");
        expect(screen.getByTestId("live-currency-banner")).toHaveTextContent(/\$120\.00/);
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("locks CreateTripForm submission synchronously on double-click and stays disabled during redirect", async () => {
    let resolveFetch!: (value: Response) => void;
    let tripCreateCalls = 0;
    const fetchSpy = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/destinations/search")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ destinations: [] }),
        } as Response);
      }
      if (url === "/api/trips") {
        tripCreateCalls += 1;
        return new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) } as Response);
    });
    vi.stubGlobal("fetch", fetchSpy);

    try {
      render(
        <CreateTripForm
          defaults={{
            currency: "INR",
            travelStyle: "MODERATE",
            interests: ["History", "Culture"],
            additionalNotes: "",
          }}
        />
      );

      fireEvent.change(screen.getByLabelText(/^Destination/i), { target: { value: "Goa, India" } });
      fireEvent.change(screen.getByLabelText(/Departure Date/i), { target: { value: "2026-12-02" } });
      fireEvent.change(screen.getByLabelText(/Return Date/i), { target: { value: "2026-12-04" } });
      fireEvent.change(screen.getByLabelText(/Number of Travellers/i), { target: { value: "2" } });
      fireEvent.change(screen.getByLabelText(/Total Trip Budget/i), { target: { value: "50000" } });

      const form = screen.getByRole("button", { name: /Generate Trip Itinerary/i }).closest("form")!;
      // Simulate rapid double submission before React re-renders disabled state
      fireEvent.submit(form);
      fireEvent.submit(form);

      expect(tripCreateCalls).toBe(1);

      resolveFetch({
        ok: true,
        json: async () => ({ ok: true, tripId: "goa-single-id", warnings: [] }),
      } as Response);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /Building Free Trip Plan/i })).toBeDisabled();
      });
      // Button stays locked while router navigates so a late click cannot create a duplicate trip
      fireEvent.submit(form);
      expect(tripCreateCalls).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("preserves entered CreateTripForm details in sessionStorage across browser refresh/remount", () => {
    const emptyDefaults = {
      currency: "INR",
      travelStyle: null,
      interests: [],
      additionalNotes: "",
    };
    const { unmount } = render(<CreateTripForm defaults={emptyDefaults} />);

    fireEvent.change(screen.getByLabelText(/^Destination/i), { target: { value: "Goa, India" } });
    fireEvent.change(screen.getByLabelText(/Starting Location/i), { target: { value: "Sattenapalli" } });
    fireEvent.change(screen.getByLabelText(/Departure Date/i), { target: { value: "2026-12-02" } });
    fireEvent.change(screen.getByLabelText(/Return Date/i), { target: { value: "2026-12-04" } });
    fireEvent.change(screen.getByLabelText(/Number of Travellers/i), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(/Total Trip Budget/i), { target: { value: "50000" } });
    fireEvent.click(screen.getByRole("button", { name: /^Moderate/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Culture$/i }));

    unmount();

    // Fresh component mount simulating browser Refresh button
    render(<CreateTripForm defaults={emptyDefaults} />);

    expect(screen.getByLabelText(/^Destination/i)).toHaveValue("Goa, India");
    expect(screen.getByLabelText(/^Starting Location/i)).toHaveValue("Sattenapalli");
    expect(screen.getByLabelText(/Departure Date/i)).toHaveValue("2026-12-02");
    expect(screen.getByLabelText(/Return Date/i)).toHaveValue("2026-12-04");
    expect(screen.getByLabelText(/Number of Travellers/i)).toHaveValue(2);
    expect(screen.getByLabelText(/Total Trip Budget/i)).toHaveValue(50000);
    expect(screen.getAllByText(/3 days/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("button", { name: /^Moderate/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /^Culture$/i })).toHaveAttribute("aria-pressed", "true");
  });

  it("renders BrandLogo with the centered crisp logo-mark.png emblem", () => {
    render(<BrandLogo />);
    const img = screen.getByAltText("TravelMate AI Logo");
    expect(img).toBeInTheDocument();
    expect(decodeURIComponent(img.getAttribute("src") ?? "")).toContain("/images/logo-mark.png");
    expect(screen.getByText("Free AI Trip Planner")).toBeInTheDocument();
  });

  it("displays honest generation engine labels from TripGenerationMetadata without faking", () => {
    const picked = selectPrimaryGenerationMetadata([
      {
        generationType: "DAY_REGENERATION",
        providerUsed: "rule-based",
        model: "TravelMate-RuleEngine-v2",
        fallbackUsed: true,
        cacheHit: false,
        criticPassed: true,
        retriesCount: 0,
      },
      {
        generationType: "FULL_TRIP",
        providerUsed: "groq",
        model: "openai/gpt-oss-120b",
        fallbackUsed: false,
        cacheHit: false,
        criticPassed: true,
        retriesCount: 0,
      },
    ]);
    expect(picked?.providerUsed).toBe("groq");

    const { rerender } = render(<GenerationEngineBadge metadata={picked} />);
    expect(screen.getByTestId("generation-engine-badge")).toHaveTextContent(
      "Generated by Groq / openai/gpt-oss-120b"
    );

    rerender(
      <GenerationEngineBadge
        metadata={{
          generationType: "FULL_TRIP",
          providerUsed: "gemini",
          model: "gemini-3.5-flash-lite",
          fallbackUsed: false,
          cacheHit: true,
          criticPassed: true,
          retriesCount: 1,
        }}
      />
    );
    expect(screen.getByTestId("generation-engine-badge")).toHaveTextContent(
      "Generated by Gemini / gemini-3.5-flash-lite"
    );
    expect(screen.getByTestId("generation-engine-badge")).toHaveAttribute(
      "title",
      expect.stringContaining("Cached response")
    );

    rerender(
      <GenerationEngineBadge
        showFallbackDetails
        metadata={{
          generationType: "FULL_TRIP",
          providerUsed: "rule-based",
          model: "TravelMate-RuleEngine-v2",
          fallbackUsed: true,
          cacheHit: false,
          criticPassed: true,
          retriesCount: 0,
          errorCode: "http_429",
          criticIssues: ["gemini:http_429"],
        }}
      />
    );
    expect(screen.getByTestId("generation-engine-badge")).toHaveTextContent(
      "Generated by built-in planner"
    );
    expect(screen.getByTestId("generation-fallback-diagnostics")).toHaveTextContent(
      /rate limit/i
    );

    rerender(<GenerationEngineBadge metadata={null} />);
    expect(screen.getByTestId("generation-engine-badge")).toHaveTextContent(
      "Engine telemetry unavailable"
    );
    expect(formatGenerationEngineLabel(null)).toBeNull();
  });

  it("updates TravelAssistantPanel engine badge and shows fallback diagnostics when fallback occurs", async () => {
    const encoder = new TextEncoder();
    const makeStream = (payload: Record<string, unknown>, omitTrailingBoundary = false) =>
      new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `event: delta\ndata: ${JSON.stringify({ type: "delta", text: "Visit Amber Fort early." })}\n\n`
            )
          );
          const suffix = omitTrailingBoundary ? "" : "\n\n";
          controller.enqueue(
            encoder.encode(`event: done\ndata: ${JSON.stringify(payload)}${suffix}`)
          );
          controller.close();
        },
      });

    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ "content-type": "text/event-stream" }),
        body: makeStream({
          type: "done",
          userMessage: { id: "u1", role: "USER", content: "Which first?", createdAt: new Date().toISOString() },
          assistantMessage: { id: "a1", role: "ASSISTANT", content: "Visit Amber Fort early.", createdAt: new Date().toISOString() },
          proposal: null,
          providerUsed: "rule-based",
          modelUsed: "TravelMate-RuleEngine-v2",
          fallbackUsed: true,
          reasonCode: "http_429",
          fallbackReason: "Free-tier AI rate limit was reached temporarily (HTTP 429). [gemini:gemini-3.5-flash-lite:http_429]",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ "content-type": "text/event-stream" }),
        body: makeStream({
          type: "done",
          userMessage: { id: "u2", role: "USER", content: "Pacing check?", createdAt: new Date().toISOString() },
          assistantMessage: { id: "a2", role: "ASSISTANT", content: "Day 1 pacing is light.", createdAt: new Date().toISOString() },
          proposal: null,
          providerUsed: "gemini",
          modelUsed: "gemini-3.5-flash-lite",
          fallbackUsed: false,
          reasonCode: null,
          fallbackReason: null,
        }, true),
      });
    vi.stubGlobal("fetch", fetchSpy);

    render(
      <TravelAssistantPanel tripId="trip-ui-1" destinationName="Jaipur, India" initialMessages={[]} />
    );

    const textarea = screen.getByPlaceholderText(/Ask about your itinerary/i);
    fireEvent.change(textarea, { target: { value: "Which places should I visit first?" } });
    fireEvent.click(screen.getByRole("button", { name: /Ask Trip Advisor/i }));

    await waitFor(() => {
      expect(screen.getByTestId("advisor-engine-badge")).toHaveTextContent(
        "Generated by built-in planner"
      );
    });
    expect(screen.getByTestId("advisor-fallback-diagnostics")).toHaveTextContent(
      /rate limit was reached temporarily/i
    );

    fireEvent.change(textarea, { target: { value: "Is pacing light?" } });
    fireEvent.click(screen.getByRole("button", { name: /Ask Trip Advisor/i }));
    await waitFor(() => {
      expect(screen.getByTestId("advisor-engine-badge")).toHaveTextContent(
        "Generated by Gemini / gemini-3.5-flash-lite"
      );
    });
    expect(screen.queryByTestId("advisor-fallback-diagnostics")).not.toBeInTheDocument();

    vi.unstubAllGlobals();
  });

  it("shows 'How will you travel?' radio cards only when Origin is filled in CreateTripForm, and renders flight hints + Google Flights links in selector & BudgetManager", () => {
    render(
      <CreateTripForm
        defaults={{
          currency: "INR",
          travelStyle: null,
          interests: [],
          additionalNotes: "",
        }}
      />
    );

    // Hidden while Starting Location is empty
    expect(
      screen.queryByRole("radiogroup", { name: /How will you travel to the destination/i })
    ).not.toBeInTheDocument();

    // Entering an origin reveals the 4 accessible radio options
    fireEvent.change(screen.getByLabelText(/Starting Location/i), {
      target: { value: "Hyderabad, India" },
    });
    const group = screen.getByRole("radiogroup", {
      name: /How will you travel to the destination/i,
    });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Auto \(best fit\)/i })).toBeChecked();
    expect(screen.getByRole("radio", { name: /^Train/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^Bus/i })).toBeInTheDocument();
    const flightRadio = screen.getByRole("radio", { name: /^Flight/i });
    fireEvent.click(flightRadio);
    expect(flightRadio).toBeChecked();

    // Clearing origin hides the selector again
    fireEvent.click(screen.getByRole("button", { name: /Clear Starting Location/i }));
    expect(
      screen.queryByRole("radiogroup", { name: /How will you travel to the destination/i })
    ).not.toBeInTheDocument();

    // Standalone TransportModeSelector + BudgetManager checks for Hyderabad -> Goa (Flight) & Delhi -> Kochi (Long Transit)
    const flightEstimate = calculateExpectedTravelPlan({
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

    render(
      <TransportModeSelector
        value="FLIGHT"
        onChange={vi.fn()}
        estimate={flightEstimate}
        currency="INR"
      />
    );
    expect(screen.getByRole("link", { name: /Search live fares on Google Flights/i })).toHaveAttribute(
      "href",
      expect.stringContaining("https://www.google.com/travel/flights?q=")
    );
    expect(screen.getAllByText(/not live|not a live price/i).length).toBeGreaterThan(0);

    const longOverlandEstimate = calculateExpectedTravelPlan({
      originName: "Delhi",
      destinationId: "kochi-india",
      destinationName: "Kochi, Kerala, India",
      durationDays: 2,
      travellersCount: 2,
      currency: "INR",
      travelStyle: "MODERATE",
      intercityTransportMode: "TRAIN",
    });

    const summary = calculateBudgetSummary({
      totalBudget: 45000,
      travellersCount: 2,
      currency: "INR",
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 10000 },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 8000 },
        { category: "FOOD", estimatedAmount: 6000 },
        { category: "ATTRACTIONS", estimatedAmount: 2000 },
        { category: "ACTIVITIES", estimatedAmount: 2000 },
        { category: "SHOPPING", estimatedAmount: 1500 },
        { category: "MISCELLANEOUS", estimatedAmount: 1500 },
      ],
    });

    render(
      <BudgetManager
        tripId="trip-flight-ui"
        travellersCount={2}
        destinationName="Kochi, Kerala, India"
        originName="Delhi"
        expectedTravelPlan={longOverlandEstimate}
        budgetSummary={summary}
        days={[]}
        onBudgetUpdated={vi.fn()}
        onJumpToItinerary={vi.fn()}
        onOpenEditDetails={vi.fn()}
      />
    );

    expect(screen.getByText(/Long Transit Notice/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Edit Trip Details/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("button", { name: /Open Edit Trip Details/i })).toBeInTheDocument();
  });

  it("renders StyleBudgetPanel skeletons while loading without requiring budget, shows General estimate badge, and triggers BudgetManager adapted-budget note", async () => {
    const sampleEstimate = estimateBudgetByStyle({
      destinationName: "Custom Coastal Town",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
    });

    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/budget/estimate")) {
        return new Response(
          JSON.stringify({
            ok: true,
            ...sampleEstimate,
            selectedStyle: null,
            enteredBudget: null,
            status: null,
            suggestions: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <CreateTripForm
        defaults={{
          currency: "INR",
          travelStyle: null,
          interests: [],
          additionalNotes: "",
        }}
      />
    );

    // Fill destination, dates, and travellers — leave budget intentionally empty!
    fireEvent.change(screen.getByLabelText(/^Destination/i), {
      target: { value: "Custom Coastal Town" },
    });
    fireEvent.change(screen.getByLabelText(/Departure Date/i), {
      target: { value: "2026-12-20" },
    });
    fireEvent.change(screen.getByLabelText(/Return Date/i), {
      target: { value: "2026-12-23" },
    });
    fireEvent.change(screen.getByLabelText(/Number of Travellers/i), {
      target: { value: "2" },
    });

    // Immediate loading skeletons appear with ZERO "Enter a positive budget first" red block
    expect(screen.getByTestId("style-budget-skeletons")).toBeInTheDocument();
    expect(screen.queryByText(/Enter a positive budget first/i)).not.toBeInTheDocument();

    // After 500ms debounce, fetched estimates render with General estimate badge
    await waitFor(
      () => {
        expect(screen.getByText(/General estimate/i)).toBeInTheDocument();
        expect(screen.getByTestId("style-estimate-card-budget")).toBeInTheDocument();
        expect(screen.getByTestId("style-estimate-card-moderate")).toBeInTheDocument();
        expect(screen.getByTestId("style-estimate-card-luxury")).toBeInTheDocument();
      },
      { timeout: 2500 }
    );
    expect(
      screen.getByText(
        /Estimates are based on built-in destination cost data for your group size and trip length\. They are not live prices\. You choose your final budget\./i
      )
    ).toBeInTheDocument();

    vi.unstubAllGlobals();

    // Standalone StyleBudgetPanel low-budget suggestions + dismiss + apply callback check
    const goaEst = estimateBudgetByStyle({
      destinationId: "curated:goa-india",
      destinationName: "Goa, India",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
    });
    const lowBudget = 20000;
    const fixes = suggestBudgetFixes({
      selectedStyle: "LUXURY",
      enteredBudget: lowBudget,
      estimates: goaEst.estimates,
      durationDays: 4,
      travellersCount: 2,
      destinationId: "curated:goa-india",
      destinationName: "Goa, India",
      currency: "INR",
    });
    const applySpy = vi.fn();
    render(
      <StyleBudgetPanel
        data={{
          ...goaEst,
          selectedStyle: "LUXURY",
          enteredBudget: lowBudget,
          status: "BELOW_ESTIMATE",
          suggestions: fixes,
        }}
        isLoading={false}
        selectedStyle="LUXURY"
        enteredBudget={lowBudget}
        onApplySuggestion={applySpy}
      />
    );
    expect(screen.getByTestId("budget-suggestions-card")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Switch to Budget/i }));
    expect(applySpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: "SET_STYLE", value: "BUDGET" })
    );
    fireEvent.click(screen.getByRole("button", { name: /Dismiss budget suggestions/i }));
    expect(screen.queryByTestId("budget-suggestions-card")).not.toBeInTheDocument();

    // BudgetManager shows low-budget adaptation note cleanly
    const lowSummary = calculateBudgetSummary({
      totalBudget: 15000,
      travellersCount: 2,
      currency: "INR",
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 5000 },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 3000 },
        { category: "FOOD", estimatedAmount: 4000 },
      ],
    });
    render(
      <BudgetManager
        tripId="trip-low-note"
        travellersCount={2}
        budgetSummary={lowSummary}
        travelStyle="MODERATE"
        budgetBelowStyleLow
        days={[]}
        onBudgetUpdated={vi.fn()}
        onJumpToItinerary={vi.fn()}
      />
    );
    expect(screen.getByTestId("budget-adapted-note")).toHaveTextContent(
      /Your budget was below the typical Moderate estimate, so the plan was adapted to fit\./i
    );
  });
});
