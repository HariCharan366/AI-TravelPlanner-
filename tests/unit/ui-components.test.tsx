import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CreateTripForm } from "@/components/trips/create-trip-form";
import { BudgetManager } from "@/components/trips/budget-manager";
import { GoogleTripMap } from "@/components/trips/google-trip-map";
import { calculateBudgetSummary } from "@/lib/budget/calculator";

describe("UI Components — CreateTripForm, BudgetManager, GoogleTripMap", () => {
  it("shows validation error in CreateTripForm when destination is not selected", async () => {
    render(
      <CreateTripForm
        defaults={{
          currency: "INR",
          travelStyle: "MODERATE",
          interests: ["Culture"],
          additionalNotes: "",
          loginDateIso: "2026-11-29T09:00:00.000Z",
        }}
      />
    );

    expect(screen.getByLabelText(/Departure Date/i)).toHaveValue("2026-11-29");
    expect(screen.getByText(/₹50,000\.00/)).toBeInTheDocument();

    const submitBtn = screen.getByRole("button", { name: /Generate Trip Itinerary/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
  });

  it("live-recalculates BudgetManager overrun warnings when user edits amounts", () => {
    const summary = calculateBudgetSummary({
      totalBudget: 1000,
      travellersCount: 2,
      currency: "USD",
      expenses: [
        { category: "ACCOMMODATION", estimatedAmount: 400 },
        { category: "FOOD", estimatedAmount: 200 },
        { category: "LOCAL_TRANSPORT", estimatedAmount: 100 },
        { category: "ACTIVITIES", estimatedAmount: 100 },
        { category: "SHOPPING", estimatedAmount: 50 },
        { category: "MISCELLANEOUS", estimatedAmount: 50 },
      ],
    });

    render(
      <BudgetManager
        tripId="trip-1"
        travellersCount={2}
        budgetSummary={summary}
        onBudgetUpdated={vi.fn()}
        onJumpToItinerary={vi.fn()}
      />
    );

    expect(screen.getByText(/sit within your stated budget/i)).toBeInTheDocument();

    const accomInput = screen.getByLabelText(/Estimated Amount \(USD\)/i, {
      selector: "#exp-amount-ACCOMMODATION",
    });
    fireEvent.change(accomInput, { target: { value: "800" } });

    expect(screen.getByRole("alert")).toHaveTextContent(/exceed your target budget/i);
  });

  it("renders OpenStreetMap fallback when Google browser key is missing and list fallback when coordinates are missing", () => {
    const { rerender } = render(
      <GoogleTripMap
        stops={[
          {
            id: "s1",
            dayNumber: 1,
            title: "British Museum",
            category: "ATTRACTION",
            startTime: "10:00",
            endTime: "12:00",
            googlePlaceId: "place-bm",
            isVerifiedPlace: true,
            address: "Great Russell St, London",
            lat: 51.5194,
            lng: -0.127,
            rating: 4.7,
            googleMapsUri: "https://maps.google.com/?cid=99",
          },
        ]}
        selectedDayNumber="ALL"
        onSelectDayNumber={vi.fn()}
        selectedActivityId={null}
        onSelectActivity={vi.fn()}
        dayNumbers={[1]}
        browserApiKey={null}
        mapId={null}
      />
    );

    expect(screen.getByTitle(/OpenStreetMap trip location preview/i)).toBeInTheDocument();
    expect(screen.getByText("British Museum")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Directions/i })).toHaveAttribute(
      "href",
      expect.stringContaining("https://www.google.com/maps/dir/")
    );

    rerender(
      <GoogleTripMap
        stops={[
          {
            id: "s2",
            dayNumber: 1,
            title: "Custom Unmapped Stop",
            category: "OTHER",
            startTime: "14:00",
            endTime: "15:00",
            googlePlaceId: null,
            isVerifiedPlace: false,
            address: null,
            lat: null,
            lng: null,
            rating: null,
            googleMapsUri: null,
          },
        ]}
        selectedDayNumber="ALL"
        onSelectDayNumber={vi.fn()}
        selectedActivityId={null}
        onSelectActivity={vi.fn()}
        dayNumbers={[1]}
        browserApiKey={null}
        mapId={null}
      />
    );

    expect(
      screen.getByText(/Interactive map unavailable — showing list fallback/i)
    ).toBeInTheDocument();
  });
});
