"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarDays,
  Check,
  Compass,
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
import { DestinationSelectorInput } from "@/components/trips/destination-selector-input";
import { TransportModeSelector } from "@/components/trips/transport-mode-selector";
import {
  StyleBudgetPanel,
  type StyleBudgetEstimateResponse,
} from "@/components/trips/style-budget-panel";
import type { BudgetFixApplyAction } from "@/lib/budget/style-estimates";
import type { DestinationRecommendation } from "@/lib/planner/recommendations";
import type { ExpectedTravelCalculation } from "@/lib/planner/transit-and-costs";
import {
  calculateDurationDays,
  cn,
  formatCurrency,
  parseIsoDateOnly,
  SUPPORTED_CURRENCIES,
} from "@/lib/utils";
import { useSessionDraft } from "@/lib/draft-storage";
import {
  createTripSchema,
  TRAVEL_INTERESTS,
  TRAVEL_STYLES,
  type IntercityTransportMode,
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

function subscribeDesktopViewport(callback: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia("(min-width: 1024px)");
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getDesktopViewportSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia("(min-width: 1024px)").matches;
}

function getServerDesktopViewportSnapshot(): boolean {
  return true;
}

function addDaysToIsoDate(baseIso: string, deltaDays: number): string {
  const dt = parseIsoDateOnly(baseIso);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

const CREATE_TRIP_DRAFT_KEY = "create-trip:v1";

interface CreateTripDraft {
  destinationName: string;
  destinationPlaceId: string;
  originName: string;
  originPlaceId: string;
  departureDate: string;
  returnDate: string;
  travellersCount: string;
  totalBudget: string;
  currency: string;
  travelStyle: TravelStyle | null;
  intercityTransportMode: IntercityTransportMode;
  interests: string[];
  additionalPreferences: string;
  recommendations: DestinationRecommendation[];
  idempotencyKey?: string;
}

const STYLE_DETAILS: Record<TravelStyle, { label: string; description: string }> = {
  BUDGET: {
    label: "Budget",
    description: "Public/low-cost sights, casual local food categories, and value stays.",
  },
  MODERATE: {
    label: "Moderate",
    description: "Balanced mix of iconic landmarks, mid-range dining, and comfort.",
  },
  LUXURY: {
    label: "Luxury",
    description: "Upscale stays, private local transport allowances, and curated leisure.",
  },
};

export function CreateTripForm({
  defaults,
}: {
  defaults: {
    currency: string;
    travelStyle: TravelStyle | null;
    interests: string[];
    additionalNotes: string;
    loginDateIso?: string;
  };
}) {
  const router = useRouter();
  const initialFormDefaults = useMemo<CreateTripDraft>(
    () => ({
      destinationName: "",
      destinationPlaceId: "",
      originName: "",
      originPlaceId: "",
      departureDate: "",
      returnDate: "",
      travellersCount: "",
      totalBudget: "",
      currency: defaults.currency || "INR",
      travelStyle: defaults.travelStyle ?? null,
      intercityTransportMode: "AUTO",
      interests: defaults.interests,
      additionalPreferences: defaults.additionalNotes || "",
      recommendations: [],
    }),
    [defaults.currency, defaults.travelStyle, defaults.interests, defaults.additionalNotes]
  );

  const {
    value: formDraft,
    updateDraft,
    clearDraft: clearFormDraft,
  } = useSessionDraft<CreateTripDraft>(CREATE_TRIP_DRAFT_KEY, initialFormDefaults);

  const {
    destinationName,
    destinationPlaceId,
    originName,
    originPlaceId,
    departureDate,
    returnDate,
    travellersCount,
    totalBudget,
    currency,
    travelStyle,
    intercityTransportMode = "AUTO",
    interests,
    additionalPreferences,
    recommendations,
  } = formDraft;

  const setDestinationName = (v: string) => updateDraft({ destinationName: v });
  const setDestinationPlaceId = (v: string) => updateDraft({ destinationPlaceId: v });
  const setOriginName = (v: string) => updateDraft({ originName: v });
  const setOriginPlaceId = (v: string) => updateDraft({ originPlaceId: v });
  const setDepartureDate = (v: string) => updateDraft({ departureDate: v });
  const setReturnDate = (v: string) => updateDraft({ returnDate: v });
  const setTravellersCount = (v: string) => updateDraft({ travellersCount: v });
  const setTotalBudget = (v: string) => updateDraft({ totalBudget: v });
  const setCurrency = (v: string) => updateDraft({ currency: v });
  const setTravelStyle = (v: TravelStyle | null) => updateDraft({ travelStyle: v });
  const setIntercityTransportMode = (v: IntercityTransportMode) =>
    updateDraft({ intercityTransportMode: v });
  const setInterests = (updater: string[] | ((prev: string[]) => string[])) =>
    updateDraft((curr) => ({
      interests: typeof updater === "function" ? updater(curr.interests) : updater,
    }));
  const setAdditionalPreferences = (updater: string | ((prev: string) => string)) =>
    updateDraft((curr) => ({
      additionalPreferences:
        typeof updater === "function" ? updater(curr.additionalPreferences) : updater,
    }));
  const setRecommendations = (v: DestinationRecommendation[]) =>
    updateDraft({ recommendations: v });

  const [loadingRecs, setLoadingRecs] = useState(false);
  const [recsNotice, setRecsNotice] = useState<string | null>(null);
  const [routeEstimateState, setRouteEstimateState] = useState<{
    key: string;
    data: ExpectedTravelCalculation;
  } | null>(null);
  const [estimatingRoute, setEstimatingRoute] = useState(false);
  const [styleBudgetState, setStyleBudgetState] = useState<{
    key: string;
    data: StyleBudgetEstimateResponse | null;
    error: string | null;
  } | null>(null);
  const isDesktopViewport = useSyncExternalStore(
    subscribeDesktopViewport,
    getDesktopViewportSnapshot,
    getServerDesktopViewportSnapshot
  );

  const trimmedOrigin = originName.trim();
  const trimmedDest = destinationName.trim();
  const hasOriginInput = trimmedOrigin.length > 0;
  const canEstimateRoute = trimmedOrigin.length >= 2 && trimmedDest.length >= 2;
  const currentEstimateKey = `${trimmedOrigin}|${trimmedDest}|${departureDate}|${returnDate}|${travellersCount}|${totalBudget}|${currency}|${travelStyle ?? "MODERATE"}|${intercityTransportMode}`;
  const routeEstimate =
    canEstimateRoute && routeEstimateState?.key === currentEstimateKey
      ? routeEstimateState.data
      : null;

  useEffect(() => {
    if (!canEstimateRoute) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setEstimatingRoute(true);
      try {
        const parsedPax = Number.parseInt(travellersCount, 10);
        const parsedBudget = Number.parseFloat(totalBudget);
        const res = await fetch("/api/transit/estimate", {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            originName: trimmedOrigin,
            originPlaceId,
            destinationName: trimmedDest,
            destinationPlaceId,
            departureDate: departureDate || undefined,
            returnDate: returnDate || undefined,
            travellersCount: Number.isFinite(parsedPax) && parsedPax >= 1 && parsedPax <= 20 ? parsedPax : 2,
            totalBudget: Number.isFinite(parsedBudget) && parsedBudget >= 100 ? parsedBudget : undefined,
            currency,
            travelStyle: travelStyle ?? "MODERATE",
            intercityTransportMode,
          }),
        });
        if (!res.ok) {
          return;
        }
        const json = (await res.json()) as { estimate?: ExpectedTravelCalculation };
        if (json.estimate) {
          setRouteEstimateState({ key: currentEstimateKey, data: json.estimate });
        }
      } catch {
        // Ignore aborted or transient lookup errors; final submission computes full plan cleanly
      } finally {
        if (!controller.signal.aborted) {
          setEstimatingRoute(false);
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    canEstimateRoute,
    currentEstimateKey,
    trimmedOrigin,
    originPlaceId,
    trimmedDest,
    destinationPlaceId,
    departureDate,
    returnDate,
    travellersCount,
    totalBudget,
    currency,
    travelStyle,
    intercityTransportMode,
  ]);

  const [fallbackKey] = useState(() =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `trip-${Date.now()}`
  );
  const idempotencyKey = formDraft.idempotencyKey || fallbackKey;
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const durationResult = useMemo(() => {
    if (!departureDate || !returnDate) {
      return {
        valid: false as const,
        empty: true as const,
        error: "",
      };
    }
    try {
      const days = calculateDurationDays(departureDate, returnDate);
      return { valid: true as const, empty: false as const, days };
    } catch (err) {
      return {
        valid: false as const,
        empty: false as const,
        error: err instanceof Error ? err.message : "Invalid travel dates.",
      };
    }
  }, [departureDate, returnDate]);

  const parsedBudgetPax = Number.parseInt(travellersCount, 10);
  const hasValidPax =
    Number.isInteger(parsedBudgetPax) && parsedBudgetPax >= 1 && parsedBudgetPax <= 20;
  const parsedEnteredBudget = Number.parseFloat(totalBudget);
  const hasValidEnteredBudget = Number.isFinite(parsedEnteredBudget) && parsedEnteredBudget > 0;
  const canEstimateBudget =
    trimmedDest.length >= 2 && durationResult.valid && hasValidPax;
  const currentStyleBudgetKey = canEstimateBudget
    ? [
        destinationPlaceId,
        trimmedDest,
        durationResult.days,
        departureDate,
        returnDate,
        parsedBudgetPax,
        currency,
        trimmedOrigin,
        hasOriginInput ? intercityTransportMode : "AUTO",
        hasValidEnteredBudget ? parsedEnteredBudget : 0,
        travelStyle ?? "",
        interests.join(","),
      ].join("|")
    : null;

  const budgetDays = durationResult.valid ? durationResult.days : null;

  useEffect(() => {
    if (!canEstimateBudget || !currentStyleBudgetKey || !budgetDays) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/budget/estimate", {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            destinationId: destinationPlaceId,
            destinationPlaceId,
            destinationName: trimmedDest,
            durationDays: budgetDays,
            departureDate,
            returnDate,
            travellersCount: parsedBudgetPax,
            currency,
            originName: trimmedOrigin.length >= 2 ? trimmedOrigin : "",
            intercityTransportMode: hasOriginInput ? intercityTransportMode : "AUTO",
            enteredBudget: hasValidEnteredBudget ? parsedEnteredBudget : null,
            selectedStyle: travelStyle,
            interests,
          }),
        });
        if (!res.ok) {
          setStyleBudgetState((prev) => ({
            key: currentStyleBudgetKey,
            data: prev?.data ?? null,
            error: "Unable to calculate style estimates right now.",
          }));
          return;
        }
        const json = (await res.json()) as StyleBudgetEstimateResponse;
        setStyleBudgetState({
          key: currentStyleBudgetKey,
          data: json,
          error: null,
        });
      } catch {
        // Ignore aborted requests; next input cycle recomputes cleanly
      }
    }, 500);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    canEstimateBudget,
    currentStyleBudgetKey,
    destinationPlaceId,
    trimmedDest,
    budgetDays,
    departureDate,
    returnDate,
    parsedBudgetPax,
    currency,
    trimmedOrigin,
    hasOriginInput,
    intercityTransportMode,
    hasValidEnteredBudget,
    parsedEnteredBudget,
    travelStyle,
    interests,
  ]);

  const activeStyleBudgetData = canEstimateBudget ? styleBudgetState?.data ?? null : null;
  const isStyleBudgetLoading =
    canEstimateBudget && styleBudgetState?.key !== currentStyleBudgetKey;
  const activeStyleBudgetError =
    canEstimateBudget && styleBudgetState?.key === currentStyleBudgetKey
      ? styleBudgetState.error
      : null;

  function handleApplyBudgetSuggestion(action: BudgetFixApplyAction) {
    if (action.type === "SET_STYLE") {
      setTravelStyle(action.value as TravelStyle);
      toast.success(`Updated style to ${String(action.value).toLowerCase()}.`);
    } else if (action.type === "SET_BUDGET") {
      setTotalBudget(String(action.value));
      toast.success(`Updated budget target to ${formatCurrency(Number(action.value), currency)}.`);
    } else if (action.type === "SET_TRANSPORT") {
      setIntercityTransportMode(action.value as IntercityTransportMode);
      toast.success(`Switched intercity mode to ${String(action.value).toLowerCase()}.`);
    } else if (action.type === "SET_DAYS") {
      const targetDays = Math.max(1, Number(action.value));
      if (departureDate) {
        setReturnDate(addDaysToIsoDate(departureDate, targetDays - 1));
        toast.success(`Adjusted return date for ${targetDays} ${targetDays === 1 ? "day" : "days"}.`);
      }
    }
  }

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

  async function handleSuggestDestinations() {
    setError(null);
    setRecsNotice(null);
    const budgetNum = Number(totalBudget);
    if (!Number.isFinite(budgetNum) || budgetNum <= 0) {
      setRecsNotice("Add a target budget in Section 2 first to rank destinations by budget fit.");
      return;
    }
    if (!durationResult.valid && !durationResult.empty) {
      setError(durationResult.error);
      return;
    }

    const parsedTravellers = Number(travellersCount);
    const suggestTravellers =
      Number.isInteger(parsedTravellers) && parsedTravellers >= 1 ? parsedTravellers : 2;

    setLoadingRecs(true);
    try {
      const res = await fetch("/api/destinations/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          totalBudget: budgetNum,
          currency,
          durationDays: durationResult.valid ? durationResult.days : 3,
          travellersCount: suggestTravellers,
          travelStyle: travelStyle ?? "MODERATE",
          interests: interests.length > 0 ? interests : ["Culture"],
          additionalPreferences,
        }),
      });
      const json = (await res.json()) as {
        recommendations?: DestinationRecommendation[];
        error?: string;
      };
      if (!res.ok || !json.recommendations) {
        toast.error(json.error ?? "Unable to compute recommendations right now.");
        return;
      }
      setRecommendations(json.recommendations);
      toast.success("Loaded destination recommendations tailored to your budget & interests.");
    } catch {
      toast.error("Network error while loading recommendations.");
    } finally {
      setLoadingRecs(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitLockRef.current || submitting) return;
    setError(null);

    if (!destinationName.trim() || destinationName.trim().length < 2) {
      setError("Please enter or select a valid destination (at least 2 characters).");
      return;
    }
    if (!departureDate || !returnDate) {
      setError("Please select your departure and return dates.");
      return;
    }
    const travellersNum = Number(travellersCount);
    if (!Number.isInteger(travellersNum) || travellersNum < 1) {
      setError("Please enter the number of travellers (at least 1).");
      return;
    }
    const budgetNum = Number(totalBudget);
    if (!Number.isFinite(budgetNum) || budgetNum <= 0) {
      setError("Please enter a valid positive trip budget.");
      return;
    }
    if (!travelStyle) {
      setError("Please select a Travel Style (Budget, Moderate, or Luxury).");
      return;
    }
    if (interests.length === 0) {
      setError("Select at least one travel interest.");
      return;
    }

    const parsed = createTripSchema.safeParse({
      destinationName,
      destinationPlaceId,
      originName,
      originPlaceId,
      departureDate,
      returnDate,
      travellersCount: travellersNum,
      totalBudget: budgetNum,
      currency,
      travelStyle,
      intercityTransportMode: hasOriginInput ? intercityTransportMode : "AUTO",
      interests,
      additionalPreferences,
      idempotencyKey,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please complete all required trip details.");
      return;
    }

    // Persist idempotencyKey alongside form draft so mid-submit reloads resend the same key
    if (!formDraft.idempotencyKey) {
      updateDraft({ idempotencyKey });
    }

    submitLockRef.current = true;
    setSubmitting(true);
    let navigated = false;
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
        providerUsed?: string;
        modelUsed?: string;
        fallbackUsed?: boolean;
        fallbackReason?: string | null;
      };

      if (!res.ok || !json.tripId) {
        setError(
          json.error ?? "Unable to generate your itinerary right now. You can safely retry."
        );
        return;
      }

      if (json.warnings && json.warnings.length > 0) {
        toast.warning(json.warnings[0]);
      }
      if (json.fallbackUsed && json.fallbackReason) {
        toast.info(`Saved with built-in planner fallback: ${json.fallbackReason}`);
      } else if (json.providerUsed && json.modelUsed) {
        toast.success(`Itinerary saved (${json.providerUsed} / ${json.modelUsed}).`);
      } else if (!json.warnings || json.warnings.length === 0) {
        toast.success("Your itinerary and 7-category budget plan have been saved.");
      }

      navigated = true;
      clearFormDraft();
      router.push(`/trips/${json.tripId}`);
      router.refresh();
    } catch {
      setError("Network interruption while generating your trip. Press Generate Trip to retry.");
    } finally {
      if (!navigated) {
        submitLockRef.current = false;
        setSubmitting(false);
      }
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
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
              <CardTitle>1. Destination &amp; Starting Location</CardTitle>
              <CardDescription>
                Choose a curated destination guide below, type any city worldwide, or request free
                budget-matched destination recommendations further down.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <DestinationSelectorInput
                id="trip-destination"
                label="Destination"
                placeholder="Type e.g. Jaipur, Goa, Kyoto, Lisbon, or any city..."
                valueName={destinationName}
                valuePlaceId={destinationPlaceId}
                required
                helperText="Select a curated guide or enter any custom destination name freely."
                onChangeName={(val) => {
                  setDestinationName(val);
                  if (destinationPlaceId) setDestinationPlaceId("");
                }}
                onSelectCurated={(dest) => {
                  setDestinationName(dest.name);
                  setDestinationPlaceId(dest.placeId);
                }}
                onClear={() => {
                  setDestinationName("");
                  setDestinationPlaceId("");
                }}
              />

              <DestinationSelectorInput
                id="trip-origin"
                label="Starting Location (Optional)"
                placeholder="Type any town or city, e.g. Sattenapalli, Hyderabad..."
                valueName={originName}
                valuePlaceId={originPlaceId}
                icon="pin"
                badgeMode="origin"
                helperText="Used for expected Flight/Train/Bus route estimates & Google Maps directions."
                onChangeName={(val) => {
                  setOriginName(val);
                  if (originPlaceId) setOriginPlaceId("");
                }}
                onSelectCurated={(loc) => {
                  setOriginName(loc.name);
                  setOriginPlaceId(loc.placeId);
                }}
                onClear={() => {
                  setOriginName("");
                  setOriginPlaceId("");
                  setIntercityTransportMode("AUTO");
                  setRouteEstimateState(null);
                }}
              />

              {hasOriginInput ? (
                <TransportModeSelector
                  value={intercityTransportMode}
                  onChange={setIntercityTransportMode}
                  estimate={routeEstimate}
                  currency={currency}
                  isLoading={canEstimateRoute && estimatingRoute}
                />
              ) : null}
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
                      durationResult.valid || durationResult.empty
                        ? "border-border bg-secondary/50 text-foreground"
                        : "border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
                    )}
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <CalendarDays className="h-3.5 w-3.5" />
                      Duration
                    </span>
                    <span className="font-semibold">
                      {durationResult.valid
                        ? `${durationResult.days} ${durationResult.days === 1 ? "day" : "days"}`
                        : durationResult.empty
                          ? "—"
                          : "Invalid"}
                    </span>
                  </div>
                </div>
              </div>

              {!durationResult.valid && !durationResult.empty ? (
                <p className="text-xs font-medium text-destructive">{durationResult.error}</p>
              ) : null}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="trip-travellers">Number of Travellers *</Label>
                  <div className="relative">
                    <Users className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="trip-travellers"
                      type="number"
                      min={1}
                      max={20}
                      placeholder="e.g. 2"
                      value={travellersCount}
                      onChange={(e) => setTravellersCount(e.target.value)}
                      className="pl-9"
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="trip-budget">Total Trip Budget *</Label>
                  <div className="relative">
                    <Wallet className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="trip-budget"
                      type="number"
                      min={1}
                      step="any"
                      placeholder="e.g. 15000"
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

          {!isDesktopViewport && canEstimateBudget ? (
            <div className="lg:hidden">
              <StyleBudgetPanel
                data={activeStyleBudgetData}
                isLoading={isStyleBudgetLoading}
                error={activeStyleBudgetError}
                selectedStyle={travelStyle}
                enteredBudget={hasValidEnteredBudget ? parsedEnteredBudget : null}
                onSelectStyle={setTravelStyle}
                onApplySuggestion={handleApplyBudgetSuggestion}
                collapsible
              />
            </div>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>3. Travel Style, Interests &amp; Preferences</CardTitle>
              <CardDescription>
                Personalize daily pacing, activity recommendations, and estimated budget allocation.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-2">
                <Label>Travel Style *</Label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {TRAVEL_STYLES.map((style) => {
                    const selected = travelStyle === style;
                    const info = STYLE_DETAILS[style];
                    return (
                      <button
                        key={style}
                        type="button"
                        onClick={() => setTravelStyle(style)}
                        aria-pressed={selected}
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
                  placeholder="Add dietary needs, accessibility considerations, pacing notes, or priorities..."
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

          {/* 4. Free Destination Recommendation Panel */}
          <Card>
            <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Compass className="h-5 w-5 text-primary" />
                  Need Destination Ideas? Get Free Recommendations
                </CardTitle>
                <CardDescription>
                  Ranks curated destinations by your budget, days, style, and interests using transparent
                  internal scoring.
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleSuggestDestinations()}
                disabled={loadingRecs}
              >
                {loadingRecs ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Scoring...
                  </>
                ) : (
                  <>
                    <Compass className="h-4 w-4" />
                    Suggest Destinations
                  </>
                )}
              </Button>
            </CardHeader>
            {recsNotice ? (
              <CardContent className="pt-0 pb-3">
                <p className="text-xs text-muted-foreground">{recsNotice}</p>
              </CardContent>
            ) : null}
            {recommendations.length > 0 ? (
              <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {recommendations.map((rec) => (
                  <div
                    key={rec.destinationId}
                    className={cn(
                      "flex flex-col justify-between rounded-xl border p-4 transition-colors",
                      destinationPlaceId === `curated:${rec.destinationId}`
                        ? "border-primary bg-primary/5"
                        : "border-border bg-background/60"
                    )}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-base font-bold text-foreground">{rec.fullName}</p>
                          <p className="text-xs text-muted-foreground">{rec.bestSeason}</p>
                        </div>
                        <Badge
                          variant={rec.budgetFit === "OVER_BUDGET" ? "unverified" : "verified"}
                        >
                          {rec.matchScore}% Match
                        </Badge>
                      </div>

                      <div className="rounded-lg border border-border bg-card p-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">Est. local cost:</span>
                          <span className="font-semibold text-foreground">
                            {formatCurrency(rec.estimatedTotalCost, rec.currency)} (
                            {rec.budgetFitLabel})
                          </span>
                        </div>
                        <p className="mt-1 text-muted-foreground">
                          ~{formatCurrency(rec.estimatedPerPersonCost, rec.currency)} per person (excl.
                          long-haul travel)
                        </p>
                      </div>

                      <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                        {rec.reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                      {rec.budgetTip ? (
                        <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300">{rec.budgetTip}</p>
                      ) : null}
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant={
                        destinationPlaceId === `curated:${rec.destinationId}`
                          ? "default"
                          : "outline"
                      }
                      className="mt-3 w-full"
                      onClick={() => {
                        setDestinationName(rec.fullName);
                        setDestinationPlaceId(`curated:${rec.destinationId}`);
                        toast.success(`Selected ${rec.fullName}.`);
                      }}
                    >
                      {destinationPlaceId === `curated:${rec.destinationId}`
                        ? "Selected Destination"
                        : `Choose ${rec.name}`}
                    </Button>
                  </div>
                ))}
              </CardContent>
            ) : null}
          </Card>
        </div>

        {/* Right Sticky Summary Column */}
        <div className="space-y-6 lg:col-span-4">
          {isDesktopViewport && canEstimateBudget ? (
            <StyleBudgetPanel
              data={activeStyleBudgetData}
              isLoading={isStyleBudgetLoading}
              error={activeStyleBudgetError}
              selectedStyle={travelStyle}
              enteredBudget={hasValidEnteredBudget ? parsedEnteredBudget : null}
              onSelectStyle={setTravelStyle}
              onApplySuggestion={handleApplyBudgetSuggestion}
            />
          ) : null}

          <Card className="sticky top-24">
            <CardHeader>
              <Badge variant="outline" className="w-fit">
                100% Free Trip Planner
              </Badge>
              <CardTitle className="mt-2">
                {destinationName || "Select or enter a destination"}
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
                    {departureDate && returnDate
                      ? `${departureDate} → ${returnDate}`
                      : "Select dates"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Duration</span>
                  <span className="font-medium">
                    {durationResult.valid ? `${durationResult.days} days` : "—"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Travellers</span>
                  <span className="font-medium">
                    {Number(travellersCount) > 0 ? travellersCount : "—"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Budget</span>
                  <span className="font-semibold text-primary">
                    {Number(totalBudget) > 0
                      ? formatCurrency(Number(totalBudget), currency)
                      : "—"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Style</span>
                  <span className="font-medium">
                    {travelStyle ? STYLE_DETAILS[travelStyle].label : "Not selected"}
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-border bg-background p-3 text-xs leading-relaxed text-muted-foreground">
                Generates a budget-validated day-wise itinerary using our multi-provider free AI
                pipeline (Gemini, Groq, OpenRouter, or Cloudflare) with live weather, currency
                rates, interactive route maps, and 7 budget categories—automatically falling back to
                our built-in planner if AI is unavailable.
              </div>

              <Button type="submit" size="lg" className="w-full" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Building Free Trip Plan...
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
