"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarDays,
  Check,
  Loader2,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { PlaceAutocompleteInput } from "@/components/trips/place-autocomplete-input";
import {
  calculateDurationDays,
  cn,
  formatCurrency,
  SUPPORTED_CURRENCIES,
} from "@/lib/utils";
import {
  createTripSchema,
  TRAVEL_INTERESTS,
  TRAVEL_STYLES,
  type TravelStyle,
} from "@/lib/validation/trip";

const QUICK_PREFERENCE_HINTS = [
  "Prefer less crowded places",
  "Prefer vegetarian restaurants",
  "Prefer family-friendly places",
  "Avoid expensive activities",
  "Prefer nature destinations",
  "Prefer relaxed schedules",
];

const STYLE_DETAILS: Record<TravelStyle, { label: string; description: string }> = {
  BUDGET: {
    label: "Budget",
    description: "Free/low-cost sights, casual dining, and public transit.",
  },
  MODERATE: {
    label: "Moderate",
    description: "Balanced mix of popular landmarks, mid-range dining, and comfort.",
  },
  LUXURY: {
    label: "Luxury",
    description: "Curated experiences, fine dining, and private or taxi transfers.",
  },
};

function formatDateOffset(baseIso: string | undefined, daysAhead: number): string {
  const d = baseIso ? new Date(baseIso) : new Date();
  d.setDate(d.getDate() + daysAhead);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function CreateTripForm({
  defaults,
  integrationNotice,
}: {
  defaults: {
    currency: string;
    travelStyle: TravelStyle;
    interests: string[];
    additionalNotes: string;
    loginDateIso?: string;
  };
  integrationNotice?: string | null;
}) {
  const router = useRouter();
  const [destinationName, setDestinationName] = useState("");
  const [destinationPlaceId, setDestinationPlaceId] = useState("");
  const [originName, setOriginName] = useState("");
  const [originPlaceId, setOriginPlaceId] = useState("");
  const [departureDate, setDepartureDate] = useState(() =>
    formatDateOffset(defaults.loginDateIso, 0)
  );
  const [returnDate, setReturnDate] = useState(() =>
    formatDateOffset(defaults.loginDateIso, 2)
  );
  const [travellersCount, setTravellersCount] = useState(2);
  const [totalBudget, setTotalBudget] = useState(() =>
    (defaults.currency || "INR") === "INR" ? "50000" : "1800"
  );
  const [currency, setCurrency] = useState(defaults.currency || "INR");
  const [travelStyle, setTravelStyle] = useState<TravelStyle>(defaults.travelStyle || "MODERATE");
  const [interests, setInterests] = useState<string[]>(
    defaults.interests.length > 0 ? defaults.interests : ["Culture", "Food", "History"]
  );
  const [additionalPreferences, setAdditionalPreferences] = useState(defaults.additionalNotes || "");

  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `trip-${Date.now()}`
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const durationResult = useMemo(() => {
    try {
      const days = calculateDurationDays(departureDate, returnDate);
      return { valid: true as const, days };
    } catch (err) {
      return {
        valid: false as const,
        error: err instanceof Error ? err.message : "Invalid travel dates.",
      };
    }
  }, [departureDate, returnDate]);

  function toggleInterest(interest: string) {
    setInterests((prev) =>
      prev.includes(interest) ? prev.filter((item) => item !== interest) : [...prev, interest]
    );
  }

  function appendPreferenceHint(hint: string) {
    setAdditionalPreferences((prev) => {
      if (prev.toLowerCase().includes(hint.toLowerCase())) return prev;
      return prev.trim() ? `${prev.trim()}. ${hint}` : hint;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const parsed = createTripSchema.safeParse({
      destinationName,
      destinationPlaceId,
      originName,
      originPlaceId,
      departureDate,
      returnDate,
      travellersCount,
      totalBudget: Number(totalBudget),
      currency,
      travelStyle,
      interests,
      additionalPreferences,
      idempotencyKey,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please complete all required trip details.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/trips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        tripId?: string;
        error?: string;
        warnings?: string[];
      };

      if (!res.ok || !json.tripId) {
        setError(
          json.error ?? "Unable to generate your itinerary right now. You can safely retry."
        );
        return;
      }

      if (json.warnings && json.warnings.length > 0) {
        toast.warning(json.warnings[0]);
      } else {
        toast.success("Your verified itinerary has been generated and saved.");
      }

      // Generate a fresh key for any subsequent new submission
      setIdempotencyKey(
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `trip-${Date.now()}`
      );
      router.push(`/trips/${json.tripId}`);
      router.refresh();
    } catch {
      setError("Network interruption while generating your trip. Press Generate Trip to retry.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      {integrationNotice ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div>
            <p className="font-semibold">External service configuration notice</p>
            <p className="mt-0.5 text-xs leading-relaxed text-amber-800">{integrationNotice}</p>
          </div>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Main Form Column */}
        <div className="space-y-6 lg:col-span-8">
          <Card>
            <CardHeader>
              <CardTitle>1. Destination &amp; Route Origin</CardTitle>
              <CardDescription>
                Select a verified city, region, or country from Google Places search results.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <PlaceAutocompleteInput
                id="trip-destination"
                label="Destination"
                placeholder="Search e.g. Lisbon, Kyoto, Banff..."
                valueName={destinationName}
                valuePlaceId={destinationPlaceId}
                required
                helperText="Choose a destination from the dropdown so real places and map coordinates match."
                onSelectPlace={(place) => {
                  setDestinationName(place.name);
                  setDestinationPlaceId(place.placeId);
                }}
                onClearPlace={() => {
                  setDestinationPlaceId("");
                }}
              />

              <PlaceAutocompleteInput
                id="trip-origin"
                label="Starting Location (Optional)"
                placeholder="Where are you travelling from?"
                valueName={originName}
                valuePlaceId={originPlaceId}
                helperText="Helps tailor arrival pacing and transportation guidance."
                onSelectPlace={(place) => {
                  setOriginName(place.name);
                  setOriginPlaceId(place.placeId);
                }}
                onClearPlace={() => {
                  setOriginName("");
                  setOriginPlaceId("");
                }}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>2. Dates, Travellers &amp; Budget</CardTitle>
              <CardDescription>
                Specify travel dates, group size, total budget, and currency.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="trip-departure">Departure Date</Label>
                  <Input
                    id="trip-departure"
                    type="date"
                    value={departureDate}
                    onChange={(e) => setDepartureDate(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="trip-return">Return Date</Label>
                  <Input
                    id="trip-return"
                    type="date"
                    value={returnDate}
                    min={departureDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    required
                  />
                </div>
                <div className="flex flex-col justify-end">
                  <div
                    className={cn(
                      "flex h-10 items-center justify-between rounded-lg border px-3 text-sm",
                      durationResult.valid
                        ? "border-border bg-secondary/50 text-foreground"
                        : "border-red-300 bg-red-50 text-red-800"
                    )}
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <CalendarDays className="h-3.5 w-3.5" />
                      Duration
                    </span>
                    <span className="font-semibold">
                      {durationResult.valid
                        ? `${durationResult.days} ${durationResult.days === 1 ? "day" : "days"}`
                        : "Invalid"}
                    </span>
                  </div>
                </div>
              </div>

              {!durationResult.valid ? (
                <p className="text-xs font-medium text-destructive">{durationResult.error}</p>
              ) : null}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="trip-travellers">Number of Travellers</Label>
                  <div className="relative">
                    <Users className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="trip-travellers"
                      type="number"
                      min={1}
                      max={20}
                      value={travellersCount}
                      onChange={(e) => setTravellersCount(Number(e.target.value))}
                      className="pl-9"
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="trip-budget">Total Trip Budget</Label>
                  <div className="relative">
                    <Wallet className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="trip-budget"
                      type="number"
                      min={1}
                      step="any"
                      value={totalBudget}
                      onChange={(e) => setTotalBudget(e.target.value)}
                      className="pl-9"
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="trip-currency">Currency</Label>
                  <Select value={currency} onValueChange={setCurrency}>
                    <SelectTrigger id="trip-currency">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SUPPORTED_CURRENCIES.map((item) => (
                        <SelectItem key={item.code} value={item.code}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>3. Travel Style, Interests &amp; Preferences</CardTitle>
              <CardDescription>
                Customize pacing, spending comfort, and activities for your itinerary.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-2">
                <Label>Travel Style</Label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {TRAVEL_STYLES.map((style) => {
                    const selected = travelStyle === style;
                    const info = STYLE_DETAILS[style];
                    return (
                      <button
                        key={style}
                        type="button"
                        onClick={() => setTravelStyle(style)}
                        className={cn(
                          "cursor-pointer rounded-xl border p-3.5 text-left transition-all",
                          selected
                            ? "border-primary bg-primary/5 ring-1 ring-primary"
                            : "border-border bg-card hover:bg-secondary/50"
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-foreground">
                            {info.label}
                          </span>
                          {selected ? <Check className="h-4 w-4 text-primary" /> : null}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                          {info.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Travel Interests (Select 1 or more)</Label>
                <div className="flex flex-wrap gap-2">
                  {TRAVEL_INTERESTS.map((interest) => {
                    const selected = interests.includes(interest);
                    return (
                      <button
                        key={interest}
                        type="button"
                        onClick={() => toggleInterest(interest)}
                        aria-pressed={selected}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-foreground hover:bg-secondary"
                        )}
                      >
                        {selected ? <Check className="h-3.5 w-3.5" /> : null}
                        {interest}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="trip-notes">Additional Preferences (Optional)</Label>
                <Textarea
                  id="trip-notes"
                  value={additionalPreferences}
                  onChange={(e) => setAdditionalPreferences(e.target.value)}
                  placeholder="Add dietary needs, accessibility considerations, pacing notes, or specific priorities..."
                  maxLength={1000}
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {QUICK_PREFERENCE_HINTS.map((hint) => (
                    <button
                      key={hint}
                      type="button"
                      onClick={() => appendPreferenceHint(hint)}
                      className="cursor-pointer rounded-md border border-border bg-secondary/60 px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    >
                      + {hint}
                    </button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Sticky Summary Column */}
        <div className="lg:col-span-4">
          <Card className="sticky top-24">
            <CardHeader>
              <Badge variant="outline" className="w-fit">
                Trip Summary
              </Badge>
              <CardTitle className="mt-2">
                {destinationName || "Select a destination"}
              </CardTitle>
              <CardDescription>
                {originName ? `Departing from ${originName}` : "Origin optional"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2.5 rounded-lg border border-border bg-secondary/40 p-4 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Dates</span>
                  <span className="font-medium">
                    {departureDate} → {returnDate}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Duration</span>
                  <span className="font-medium">
                    {durationResult.valid ? `${durationResult.days} days` : "Check dates"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Travellers</span>
                  <span className="font-medium">{travellersCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Budget</span>
                  <span className="font-semibold text-primary">
                    {formatCurrency(Number(totalBudget) || 0, currency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Style</span>
                  <span className="font-medium">{STYLE_DETAILS[travelStyle].label}</span>
                </div>
              </div>

              <div className="rounded-lg border border-border bg-background p-3 text-xs leading-relaxed text-muted-foreground">
                TravelMate AI searches Google Places for real attractions and restaurants, checks
                opening hours and route distances when available, and uses OpenAI structured outputs
                to build your schedule.
              </div>

              <Button type="submit" size="lg" className="w-full" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating Verified Trip...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Generate Trip Itinerary
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </form>
  );
}
