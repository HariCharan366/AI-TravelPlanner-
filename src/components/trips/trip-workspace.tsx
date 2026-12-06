"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarDays,
  CalendarPlus,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Link2,
  Loader2,
  MapPin,
  MessageSquareText,
  NotebookPen,
  Plane,
  Plus,
  RefreshCw,
  Route,
  Save,
  Share2,
  ShieldOff,
  Trash2,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  TripNavigationPanel,
  type NavigationStopItem,
} from "@/components/trips/trip-navigation-panel";
import { BudgetManager } from "@/components/trips/budget-manager";
import { TransportModeSelector, formatIntercityModeLabel } from "@/components/trips/transport-mode-selector";
import { ActivityEditorDialog, RegenerateDayDialog } from "@/components/trips/activity-modals";
import { PlacesDirectory } from "@/components/trips/places-directory";
import { GenerationEngineBadge } from "@/components/trips/generation-engine-badge";
import { StayAndFoodGuideCard } from "@/components/trips/stay-and-food-guide-card";
import { VenueDisclaimer } from "@/components/trips/venue-disclaimer";
import { WeatherForecastStrip } from "@/components/trips/weather-forecast-strip";
import { stripMealTitlePrefix } from "@/lib/planner/dining-archetypes";
import type {
  TripActivityItem,
  TripDayItem,
  TripWorkspaceInitialProps,
} from "@/components/trips/types";
import { calculateDailyBudgetBreakdown } from "@/lib/budget/calculator";
import { removeDraftPrefix, useSessionDraft } from "@/lib/draft-storage";
import { downloadTripIcs } from "@/lib/export/ics";
import type { PlacePhotoItem } from "@/lib/live/place-photos";
import { buildTripShareText, exportTripItineraryPdf } from "@/lib/export/pdf";
import {
  buildGoogleFlightsSearchUrl,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
} from "@/lib/maps/links";
import {
  formatApproxDistanceLabel,
  getActivityProperties,
} from "@/lib/planner/guide-enrichment";
import {
  estimateStopToStopTransfer,
  type ExpectedTravelCalculation,
} from "@/lib/planner/transit-and-costs";
import type { IntercityTransportMode } from "@/lib/validation/trip";
import { cn, formatCurrency, formatDateRange, formatDurationMinutes } from "@/lib/utils";

export function TripWorkspace({
  initialTrip,
  initialBudget,
  assistantPanelSlot,
}: TripWorkspaceInitialProps & {
  assistantPanelSlot?: React.ReactNode;
}) {
  const router = useRouter();
  const [trip, setTrip] = useState(initialTrip);
  const [budgetSummary, setBudgetSummary] = useState(initialBudget);
  const [syncedProps, setSyncedProps] = useState({ initialTrip, initialBudget });

  // Edit trip metadata modal
  const [editMetaOpen, setEditMetaOpen] = useState(false);
  const [metaTitle, setMetaTitle] = useState(initialTrip.title);
  const [metaBudget, setMetaBudget] = useState(String(initialTrip.totalBudget));
  const [metaTravellers, setMetaTravellers] = useState(String(initialTrip.travellersCount));
  const [metaIntercityMode, setMetaIntercityMode] = useState<IntercityTransportMode>(
    initialTrip.intercityTransportMode ?? "AUTO"
  );
  const [metaEstimate, setMetaEstimate] = useState<ExpectedTravelCalculation | null>(
    initialTrip.expectedTravelPlan ?? null
  );

  if (
    syncedProps.initialTrip !== initialTrip ||
    syncedProps.initialBudget !== initialBudget
  ) {
    setSyncedProps({ initialTrip, initialBudget });
    setTrip(initialTrip);
    setBudgetSummary(initialBudget);
    setMetaTitle(initialTrip.title);
    setMetaBudget(String(initialTrip.totalBudget));
    setMetaTravellers(String(initialTrip.travellersCount));
    setMetaIntercityMode(initialTrip.intercityTransportMode ?? "AUTO");
    setMetaEstimate(initialTrip.expectedTravelPlan ?? null);
  }

  const defaultDayNum = initialTrip.days[0]?.dayNumber ?? 1;
  const workspaceUiDefaults = useMemo(
    () => ({
      activeTab: "itinerary",
      selectedDayNum: defaultDayNum,
      mapDayFilter: defaultDayNum as number | "ALL",
      noteTitle: "",
      noteContent: "",
    }),
    [defaultDayNum]
  );

  const { value: uiDraft, updateDraft: updateUiDraft } = useSessionDraft(
    `trip:${trip.id}:workspace:v1`,
    workspaceUiDefaults
  );

  const activeTab = ["itinerary", "budget", "places", "notes", "assistant"].includes(
    uiDraft.activeTab
  )
    ? uiDraft.activeTab
    : "itinerary";
  const selectedDayNum = trip.days.some((d) => d.dayNumber === uiDraft.selectedDayNum)
    ? uiDraft.selectedDayNum
    : defaultDayNum;
  const mapDayFilter: number | "ALL" =
    uiDraft.mapDayFilter === "ALL" || trip.days.some((d) => d.dayNumber === uiDraft.mapDayFilter)
      ? uiDraft.mapDayFilter
      : defaultDayNum;
  const noteTitle = uiDraft.noteTitle;
  const noteContent = uiDraft.noteContent;

  const setActiveTab = (next: string) => updateUiDraft({ activeTab: next });
  const setSelectedDayNum = (next: number) => updateUiDraft({ selectedDayNum: next });
  const setMapDayFilter = (next: number | "ALL") => updateUiDraft({ mapDayFilter: next });
  const setNoteTitle = (next: string) => updateUiDraft({ noteTitle: next });
  const setNoteContent = (next: string) => updateUiDraft({ noteContent: next });

  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);

  // Dialog & operation busy flags
  const [estimatingMeta, setEstimatingMeta] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  const [deletingTrip, setDeletingTrip] = useState(false);

  useEffect(() => {
    if (!editMetaOpen || !trip.originName?.trim()) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setEstimatingMeta(true);
      try {
        const pax = Number.parseInt(metaTravellers, 10);
        const bud = Number.parseFloat(metaBudget);
        const res = await fetch("/api/transit/estimate", {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            originName: trip.originName,
            destinationName: trip.destinationName,
            destinationPlaceId: trip.destinationPlaceId,
            departureDate: trip.departureDate,
            returnDate: trip.returnDate,
            travellersCount: Number.isFinite(pax) && pax >= 1 && pax <= 20 ? pax : trip.travellersCount,
            totalBudget: Number.isFinite(bud) && bud >= 100 ? bud : trip.totalBudget,
            currency: trip.currency,
            travelStyle: trip.travelStyle,
            intercityTransportMode: metaIntercityMode,
          }),
        });
        if (!res.ok) return;
        const json = (await res.json()) as { estimate?: ExpectedTravelCalculation };
        if (json.estimate) {
          setMetaEstimate(json.estimate);
        }
      } catch {
        // Non-fatal preview error; PATCH still validates & recomputes server-side
      } finally {
        if (!controller.signal.aborted) {
          setEstimatingMeta(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    editMetaOpen,
    trip.originName,
    trip.destinationName,
    trip.destinationPlaceId,
    trip.departureDate,
    trip.returnDate,
    trip.travellersCount,
    trip.totalBudget,
    trip.currency,
    trip.travelStyle,
    metaTravellers,
    metaBudget,
    metaIntercityMode,
  ]);

  // Export & Share modals/states
  const [exportingPdf, setExportingPdf] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(initialTrip.shareToken ?? null);
  const [shareEnabled, setShareEnabled] = useState<boolean>(Boolean(initialTrip.shareEnabled));
  const [updatingShareLink, setUpdatingShareLink] = useState(false);

  // Activity modal state
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<TripActivityItem | null>(null);
  const [regenDayOpen, setRegenDayOpen] = useState(false);

  // Notes state
  const [savingNote, setSavingNote] = useState(false);

  const selectedDay =
    trip.days.find((d) => d.dayNumber === selectedDayNum) ?? trip.days[0] ?? null;

  const dailyBreakdown = useMemo(
    () =>
      calculateDailyBudgetBreakdown({
        budgetSummary,
        days: trip.days,
      }),
    [budgetSummary, trip.days]
  );

  const selectedDayBudget = selectedDay
    ? dailyBreakdown.find((d) => d.dayNumber === selectedDay.dayNumber) ?? null
    : null;

  const navigationStops = useMemo<NavigationStopItem[]>(() => {
    return trip.days.flatMap((d) =>
      d.activities.map((a) => ({
        id: a.id,
        dayNumber: d.dayNumber,
        title: a.title,
        category: a.category,
        startTime: a.startTime,
        endTime: a.endTime,
        sourceType: a.sourceType,
        isVerifiedPlace: a.isVerifiedPlace,
        lat: a.lat ?? null,
        lng: a.lng ?? null,
      }))
    );
  }, [trip.days]);

  const shareText = useMemo(
    () => buildTripShareText({ trip, budgetSummary }),
    [trip, budgetSummary]
  );

  async function handleExportPdf() {
    setExportingPdf(true);
    try {
      const placeTitles = Array.from(
        new Set(
          trip.days
            .flatMap((d) => d.activities)
            .filter((a) => a.category !== "RESTAURANT" && a.category !== "TRANSPORT")
            .map((a) => a.title)
        )
      ).slice(0, 6);

      let placePhotos: PlacePhotoItem[] = [];
      try {
        const res = await fetch("/api/live/place-photos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tripId: trip.id,
            destinationName: trip.destinationName,
            placeTitles,
          }),
          signal: AbortSignal.timeout(4500),
        });
        if (res.ok) {
          const json = (await res.json()) as { ok?: boolean; photos?: PlacePhotoItem[] };
          if (json.ok && Array.isArray(json.photos)) {
            placePhotos = json.photos;
          }
        }
      } catch {
        // Offline or timeout: proceed smoothly exporting PDF without external photos
      }

      const { filename } = exportTripItineraryPdf({ trip, budgetSummary, placePhotos });
      toast.success(
        placePhotos.length > 0
          ? `Downloaded PDF itinerary with ${placePhotos.length} place photos: ${filename}`
          : `Downloaded PDF itinerary: ${filename}`
      );
    } catch {
      toast.error("Unable to generate PDF in this browser. Try using the Print dialog.");
    } finally {
      setExportingPdf(false);
    }
  }

  function handleExportIcs() {
    try {
      const { filename } = downloadTripIcs(trip);
      toast.success(`Downloaded calendar schedule: ${filename}`);
    } catch {
      toast.error("Unable to export .ics calendar file.");
    }
  }

  async function handleEnablePublicShareLink() {
    setUpdatingShareLink(true);
    try {
      const res = await fetch(`/api/trips/${trip.id}/share`, { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        shareToken?: string;
        shareEnabled?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.shareToken) {
        toast.error(json.error ?? "Unable to generate share link.");
        return;
      }
      setShareToken(json.shareToken);
      setShareEnabled(Boolean(json.shareEnabled));
      toast.success("Public read-only share link enabled.");
    } catch {
      toast.error("Network error while updating share link.");
    } finally {
      setUpdatingShareLink(false);
    }
  }

  async function handleRevokePublicShareLink() {
    setUpdatingShareLink(true);
    try {
      const res = await fetch(`/api/trips/${trip.id}/share`, { method: "DELETE" });
      if (!res.ok) {
        toast.error("Unable to revoke public share link.");
        return;
      }
      setShareToken(null);
      setShareEnabled(false);
      toast.success("Public share link revoked immediately.");
    } catch {
      toast.error("Network error while revoking share link.");
    } finally {
      setUpdatingShareLink(false);
    }
  }

  async function handleShareTrip() {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `${trip.title} — TravelMate AI`,
          text: shareText,
          url: window.location.href,
        });
        toast.success("Trip shared successfully.");
        return;
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          return;
        }
        // Fall through to clean share fallback dialog on unsupported browsers/contexts
      }
    }
    setShareModalOpen(true);
  }

  async function handleCopyShareText() {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
        toast.success("Full itinerary summary copied to clipboard.");
        return;
      }
    } catch {
      // Fallback prompt inside modal handles manual selection
    }
    toast.info("Select the summary text above and press Ctrl+C / Cmd+C to copy.");
  }

  async function handleSaveTripMetadata(e: React.FormEvent) {
    e.preventDefault();
    setSavingMeta(true);
    const modeChanged =
      Boolean(trip.originName?.trim()) && metaIntercityMode !== trip.intercityTransportMode;
    try {
      const res = await fetch(`/api/trips/${trip.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: metaTitle,
          totalBudget: Number(metaBudget),
          travellersCount: Number(metaTravellers),
          ...(trip.originName?.trim() ? { intercityTransportMode: metaIntercityMode } : {}),
        }),
      });
      const json = (await res.json()) as {
        trip?: {
          title: string;
          totalBudget: number;
          travellersCount: number;
          intercityTransportMode?: IntercityTransportMode;
        };
        budgetSummary?: typeof budgetSummary;
        expectedTravelPlan?: ExpectedTravelCalculation;
        budgetBelowStyleLow?: boolean;
        error?: string;
      };
      if (!res.ok || !json.trip) {
        toast.error(json.error ?? "Unable to update trip details.");
        return;
      }
      setTrip((prev) => ({
        ...prev,
        title: json.trip!.title,
        totalBudget: json.trip!.totalBudget,
        travellersCount: json.trip!.travellersCount,
        intercityTransportMode: json.trip!.intercityTransportMode ?? prev.intercityTransportMode,
        ...(json.expectedTravelPlan ? { expectedTravelPlan: json.expectedTravelPlan } : {}),
        ...(typeof json.budgetBelowStyleLow === "boolean"
          ? { budgetBelowStyleLow: json.budgetBelowStyleLow }
          : {}),
      }));
      if (json.budgetSummary) {
        setBudgetSummary(json.budgetSummary);
      }
      setEditMetaOpen(false);
      toast.success(
        modeChanged
          ? "Trip transport mode and estimates saved. Use Regenerate Day if you want day timings reshaped."
          : "Trip details saved."
      );
      router.refresh();
    } catch {
      toast.error("Network error while updating trip details.");
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleDeleteTrip() {
    setDeletingTrip(true);
    try {
      const res = await fetch(`/api/trips/${trip.id}`, { method: "DELETE" });
      if (!res.ok) {
        toast.error("Could not delete trip.");
        return;
      }
      removeDraftPrefix(`trip:${trip.id}:`);
      toast.success("Trip deleted permanently.");
      router.push("/trips");
      router.refresh();
    } catch {
      toast.error("Network error while deleting trip.");
    } finally {
      setDeletingTrip(false);
    }
  }

  function handleActivitySaved(saved: TripActivityItem) {
    setTrip((prev) => ({
      ...prev,
      days: prev.days.map((d) => {
        if (d.id !== saved.dayId) return d;
        const exists = d.activities.some((a) => a.id === saved.id);
        const nextActivities = exists
          ? d.activities.map((a) => (a.id === saved.id ? saved : a))
          : [...d.activities, saved];
        return { ...d, activities: nextActivities };
      }),
    }));
  }

  async function handleDeleteActivity(dayId: string, activityId: string) {
    try {
      const res = await fetch(`/api/trips/${trip.id}/activities/${activityId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        toast.error("Failed to remove activity.");
        return;
      }
      setTrip((prev) => ({
        ...prev,
        days: prev.days.map((d) =>
          d.id === dayId
            ? {
              ...d,
              activities: d.activities
                .filter((a) => a.id !== activityId)
                .map((a, idx) => ({ ...a, orderIndex: idx })),
            }
            : d
        ),
      }));
      toast.success("Activity removed.");
    } catch {
      toast.error("Network error while removing activity.");
    }
  }

  async function handleMoveActivity(day: TripDayItem, index: number, direction: -1 | 1) {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= day.activities.length) return;

    const reordered = [...day.activities];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(targetIdx, 0, moved);

    const updatedList = reordered.map((a, idx) => ({ ...a, orderIndex: idx }));
    setTrip((prev) => ({
      ...prev,
      days: prev.days.map((d) => (d.id === day.id ? { ...d, activities: updatedList } : d)),
    }));

    try {
      const res = await fetch(`/api/trips/${trip.id}/activities/reorder`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dayId: day.id,
          orderedActivityIds: updatedList.map((a) => a.id),
        }),
      });
      if (!res.ok) {
        toast.error("Failed to save activity order.");
      }
    } catch {
      toast.error("Network error while reordering activities.");
    }
  }

  function handleDayApplied(updatedDay: TripDayItem) {
    setTrip((prev) => ({
      ...prev,
      days: prev.days.map((d) => (d.id === updatedDay.id ? updatedDay : d)),
    }));
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    setSavingNote(true);
    try {
      const res = await fetch(`/api/trips/${trip.id}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: noteTitle, content: noteContent }),
      });
      const json = (await res.json()) as {
        note?: { id: string; title: string; content: string; createdAt: string };
        error?: string;
      };
      if (!res.ok || !json.note) {
        toast.error(json.error ?? "Unable to save note.");
        return;
      }
      setTrip((prev) => ({ ...prev, notes: [json.note!, ...prev.notes] }));
      setNoteTitle("");
      setNoteContent("");
      toast.success("Note saved to trip.");
    } catch {
      toast.error("Network error while saving note.");
    } finally {
      setSavingNote(false);
    }
  }

  async function handleDeleteNote(noteId: string) {
    try {
      const res = await fetch(`/api/trips/${trip.id}/notes/${noteId}`, { method: "DELETE" });
      if (!res.ok) {
        toast.error("Unable to delete note.");
        return;
      }
      setTrip((prev) => ({ ...prev, notes: prev.notes.filter((n) => n.id !== noteId) }));
      toast.success("Note deleted.");
    } catch {
      toast.error("Network error while deleting note.");
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/trips">
            <ArrowLeft className="h-4 w-4" />
            Back to My Trips
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleExportPdf()}
            disabled={exportingPdf}
          >
            {exportingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Export PDF
          </Button>

          <Button variant="outline" size="sm" onClick={handleExportIcs}>
            <CalendarPlus className="h-3.5 w-3.5" />
            Export .ics
          </Button>

          <Button variant="outline" size="sm" onClick={() => void handleShareTrip()}>
            <Share2 className="h-3.5 w-3.5" />
            Share
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setMetaTitle(trip.title);
              setMetaBudget(String(trip.totalBudget));
              setMetaTravellers(String(trip.travellersCount));
              setMetaIntercityMode(trip.intercityTransportMode ?? "AUTO");
              setMetaEstimate(trip.expectedTravelPlan ?? null);
              setEditMetaOpen(true);
            }}
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit Trip Details
          </Button>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="sm" className="text-destructive" disabled={deletingTrip}>
                <Trash2 className="h-3.5 w-3.5" />
                Delete Trip
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this saved trip?</AlertDialogTitle>
                <AlertDialogDescription>
                  Deleting <strong>{trip.title}</strong> removes the entire itinerary, expenses, and
                  notes permanently from PostgreSQL.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handleDeleteTrip}>Delete Permanently</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      {/* Trip Overview Card */}
      <Card>
        <CardHeader className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <MapPin className="h-4 w-4 text-primary" />
              <span className="font-medium text-foreground">{trip.destinationName}</span>
              {trip.originName ? <span>· Origin: {trip.originName}</span> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <GenerationEngineBadge metadata={trip.generationMetadata} showFallbackDetails />
              <Badge variant="outline">{trip.travelStyle}</Badge>
              <Badge variant={budgetSummary.isOverBudget ? "unverified" : "verified"}>
                {budgetSummary.budgetStatusLabel}
              </Badge>
            </div>
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight sm:text-3xl">
            {trip.title}
          </CardTitle>
          {trip.overviewDescription ? (
            <CardDescription className="text-sm leading-relaxed">
              {trip.overviewDescription}
            </CardDescription>
          ) : null}
        </CardHeader>

        <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-lg border border-border bg-secondary/40 p-3">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" />
              Dates ({trip.durationDays}d)
            </p>
            <p className="mt-1 text-sm font-semibold">
              {formatDateRange(trip.departureDate, trip.returnDate)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-secondary/40 p-3">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Users className="h-3.5 w-3.5" />
              Travellers
            </p>
            <p className="mt-1 text-sm font-semibold">{trip.travellersCount}</p>
          </div>
          <div className="rounded-lg border border-border bg-secondary/40 p-3">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Wallet className="h-3.5 w-3.5" />
              Your Budget
            </p>
            <p className="mt-1 text-sm font-semibold">
              {formatCurrency(budgetSummary.totalBudget, budgetSummary.currency)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-secondary/40 p-3">
            <p className="text-xs text-muted-foreground">Estimated Total</p>
            <p className="mt-1 text-sm font-semibold text-primary">
              {formatCurrency(budgetSummary.estimatedTotalCost, budgetSummary.currency)}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Main Responsive Tabbed Workspace */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="itinerary">Itinerary &amp; Maps</TabsTrigger>
          <TabsTrigger value="budget">Budget &amp; Expenses (7 Categories)</TabsTrigger>
          <TabsTrigger value="places">Sights &amp; Dining Guides</TabsTrigger>
          <TabsTrigger value="notes">Tips &amp; Notes ({trip.notes.length})</TabsTrigger>
          <TabsTrigger value="assistant">
            <MessageSquareText className="h-3.5 w-3.5" />
            Trip Advisor Q&amp;A
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: Split-View Desktop Itinerary + Free Google Maps Navigation */}
        <TabsContent value="itinerary" className="space-y-4">
          <WeatherForecastStrip
            weather={trip.initialWeather}
            selectedDate={selectedDay?.date}
            onSelectDate={(iso) => {
              const matched = trip.days.find((d) => d.date === iso);
              if (matched) {
                setSelectedDayNum(matched.dayNumber);
                setMapDayFilter(matched.dayNumber);
              }
            }}
          />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left: Day Selector & Timeline */}
            <div className="space-y-4 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {trip.days.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setSelectedDayNum(d.dayNumber);
                        setMapDayFilter(d.dayNumber);
                      }}
                      className={cn(
                        "cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                        selectedDay?.id === d.id
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground hover:bg-secondary"
                      )}
                    >
                      Day {d.dayNumber}
                    </button>
                  ))}
                </div>

                {selectedDay ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingActivity(null);
                        setActivityModalOpen(true);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Activity
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setRegenDayOpen(true)}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      Regenerate Day
                    </Button>
                  </div>
                ) : null}
              </div>

              {selectedDay ? (
                <Card>
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                          Day {selectedDay.dayNumber} · {selectedDay.date}
                        </p>
                        <CardTitle className="mt-1 text-xl">{selectedDay.title}</CardTitle>
                      </div>
                      {selectedDayBudget ? (
                        <Badge variant="outline">
                          Est. Day Total:{" "}
                          {formatCurrency(selectedDayBudget.estimatedDayTotal, budgetSummary.currency)}
                        </Badge>
                      ) : null}
                    </div>
                    {selectedDay.summary ? (
                      <CardDescription>{selectedDay.summary}</CardDescription>
                    ) : null}
                    {selectedDay.practicalTip ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        <strong>Tip:</strong> {selectedDay.practicalTip}
                      </p>
                    ) : null}
                  </CardHeader>

                  <CardContent className="space-y-2.5">
                    {selectedDay.dayNumber === 1 &&
                      trip.originName &&
                      trip.expectedTravelPlan?.journeyWindow.hasIntercityTravel ? (
                      <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="flex items-center gap-1.5 font-semibold text-foreground">
                              {trip.expectedTravelPlan.resolvedIntercityMode === "FLIGHT" ? (
                                <Plane className="h-3.5 w-3.5 text-primary" />
                              ) : (
                                <Route className="h-3.5 w-3.5 text-primary" />
                              )}
                              Onward Journey: {trip.originName} → {trip.destinationName}
                            </p>
                            <Badge variant="outline" className="text-[10px]">
                              {formatIntercityModeLabel(
                                trip.expectedTravelPlan.resolvedIntercityMode
                              )}
                            </Badge>
                          </div>
                          <span className="font-medium text-primary">
                            ~
                            {(trip.expectedTravelPlan.journeyWindow.oneWayTravelMinutes / 60)
                              .toFixed(1)
                              .replace(/\.0$/, "")}
                            h door-to-door · Start sights ~
                            {trip.expectedTravelPlan.journeyWindow.day1ArrivalStartTime} (est., not
                            live)
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span>
                            {trip.expectedTravelPlan.resolvedIntercityMode === "FLIGHT" &&
                              trip.expectedTravelPlan.flightEstimate.available ? (
                              <>
                                {trip.expectedTravelPlan.flightEstimate.label}:{" "}
                                {trip.expectedTravelPlan.flightEstimate.rangeLabel} · Estimated
                                duration &amp; fare only, not a live price
                              </>
                            ) : (
                              <>
                                {trip.expectedTravelPlan.trainEstimate.available
                                  ? `Train: ${trip.expectedTravelPlan.trainEstimate.rangeLabel}`
                                  : null}
                                {trip.expectedTravelPlan.trainEstimate.available &&
                                  trip.expectedTravelPlan.busEstimate.available
                                  ? " · "
                                  : null}
                                {trip.expectedTravelPlan.busEstimate.available
                                  ? `Bus: ${trip.expectedTravelPlan.busEstimate.rangeLabel}`
                                  : null}
                                {!trip.expectedTravelPlan.trainEstimate.available &&
                                  !trip.expectedTravelPlan.busEstimate.available
                                  ? trip.expectedTravelPlan.distanceBasisLabel
                                  : null}
                              </>
                            )}
                          </span>
                          <div className="flex flex-wrap items-center gap-3">
                            {trip.expectedTravelPlan.flightEstimate.available &&
                              trip.expectedTravelPlan.flightEstimate.googleFlightsUrl &&
                              (trip.expectedTravelPlan.resolvedIntercityMode === "FLIGHT" ||
                                trip.expectedTravelPlan.flightAdvisoryNote) ? (
                              <a
                                href={
                                  buildGoogleFlightsSearchUrl({
                                    originIata:
                                      trip.expectedTravelPlan.flightEstimate.originAirport
                                        ?.iata ?? "",
                                    destinationIata:
                                      trip.expectedTravelPlan.flightEstimate.destinationAirport
                                        ?.iata ?? "",
                                    departureDate: trip.departureDate,
                                    returnDate: trip.returnDate,
                                  }) ?? trip.expectedTravelPlan.flightEstimate.googleFlightsUrl
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                              >
                                Search live fares on Google Flights
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : null}
                            <a
                              href={buildGoogleMapsDirectionsUrl({
                                origin: trip.originName,
                                destination: trip.destinationName,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                              Route &amp; Transit Options
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </div>
                        {trip.expectedTravelPlan.modeFallbackWarning ? (
                          <p className="mt-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                            {trip.expectedTravelPlan.modeFallbackWarning}
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {selectedDay.activities.length === 0 ? (
                      <p className="py-6 text-center text-sm text-muted-foreground">
                        No activities scheduled for Day {selectedDay.dayNumber}. Click &ldquo;Add
                        Activity&rdquo; above to build this day.
                      </p>
                    ) : (
                      selectedDay.activities.map((act, idx) => {
                        const prevAct = idx > 0 ? selectedDay.activities[idx - 1] : null;
                        const cleanActTitle = stripMealTitlePrefix(act.title);
                        const searchUrl = buildGoogleMapsSearchUrl(
                          `${cleanActTitle} ${trip.destinationName}`
                        );
                        const prevDirectionsUrl = prevAct
                          ? buildGoogleMapsDirectionsUrl({
                            origin: `${stripMealTitlePrefix(prevAct.title)} ${trip.destinationName}`,
                            destination: `${cleanActTitle} ${trip.destinationName}`,
                          })
                          : null;
                        const distLabel = formatApproxDistanceLabel(act.travelDistanceMeters);
                        const prevTransfer =
                          prevAct && act.travelDistanceMeters && act.travelDistanceMeters > 0
                            ? estimateStopToStopTransfer({
                              dayNumber: selectedDay.dayNumber,
                              fromTitle: prevAct.title,
                              toTitle: act.title,
                              distanceMeters: act.travelDistanceMeters,
                              destinationId: trip.destinationPlaceId,
                              destinationName: trip.destinationName,
                              travellersCount: trip.travellersCount,
                              travelStyle: trip.travelStyle,
                              currency: budgetSummary.currency,
                              budgetConstrained:
                                budgetSummary.totalBudget > 0 &&
                                budgetSummary.estimatedTotalCost <= budgetSummary.totalBudget &&
                                trip.title.includes("Budget"),
                            })
                            : null;
                        const stopProps = getActivityProperties({
                          googlePlaceId: act.googlePlaceId,
                          category: act.category,
                          title: act.title,
                        });
                        return (
                          <div key={act.id} className="space-y-1.5">
                            {idx > 0 && distLabel ? (
                              <div className="flex flex-wrap items-center gap-2 px-2 text-[11px] text-muted-foreground">
                                <Route className="h-3 w-3 text-primary" />
                                {prevTransfer ? (
                                  <span>
                                    ~{prevTransfer.roadKm} km (~{prevTransfer.travelMinutes} min) via{" "}
                                    <strong className="text-foreground">
                                      {prevTransfer.recommendedMode}
                                    </strong>{" "}
                                    {prevTransfer.estimatedFareInCurrency > 0
                                      ? `(~${formatCurrency(prevTransfer.estimatedFareInCurrency, budgetSummary.currency)})`
                                      : "(Walk)"}
                                  </span>
                                ) : (
                                  <span>
                                    {distLabel.replace(" straight-line", "")} from previous stop
                                  </span>
                                )}
                                {prevDirectionsUrl ? (
                                  <a
                                    href={prevDirectionsUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
                                  >
                                    Route
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                ) : null}
                              </div>
                            ) : null}

                            <div
                              className={cn(
                                "rounded-xl border p-3.5 transition-colors",
                                selectedActivityId === act.id
                                  ? "border-primary bg-accent/35"
                                  : "border-border bg-card hover:bg-secondary/25"
                              )}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <span className="inline-flex items-center gap-1 font-medium text-primary">
                                    <Clock className="h-3.5 w-3.5" />
                                    {act.startTime}–{act.endTime} (
                                    {formatDurationMinutes(act.durationMinutes)})
                                  </span>
                                  <Badge variant="secondary" className="font-normal">
                                    {stopProps.subCategory}
                                  </Badge>
                                  <span className="font-medium text-muted-foreground">
                                    Est. {formatCurrency(act.estimatedCost, budgetSummary.currency)}
                                  </span>
                                </div>

                                <div className="flex shrink-0 items-center gap-0.5">
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7"
                                    aria-label={`Move ${act.title} up`}
                                    disabled={idx === 0}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleMoveActivity(selectedDay, idx, -1);
                                    }}
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7"
                                    aria-label={`Move ${act.title} down`}
                                    disabled={idx === selectedDay.activities.length - 1}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleMoveActivity(selectedDay, idx, 1);
                                    }}
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7"
                                    aria-label={`Edit ${act.title}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setEditingActivity(act);
                                      setActivityModalOpen(true);
                                    }}
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                    aria-label={`Remove ${act.title}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleDeleteActivity(selectedDay.id, act.id);
                                    }}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </div>

                              <h4 className="mt-1 text-base font-semibold text-foreground">
                                <button
                                  type="button"
                                  onClick={() => setSelectedActivityId(act.id)}
                                  className="cursor-pointer rounded text-left hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {idx + 1}. {act.title}
                                </button>
                              </h4>

                              {act.description ? (
                                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                  {act.description}
                                </p>
                              ) : null}

                              {act.userNotes ? (
                                <p className="mt-1 text-xs italic text-primary">
                                  Note: {act.userNotes}
                                </p>
                              ) : null}

                              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                <span>
                                  Best: {stopProps.bestTime} · {stopProps.walkingLevel}
                                </span>
                                <a
                                  href={searchUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                                >
                                  Open in Google Maps
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                    {selectedDay.dayNumber === trip.durationDays &&
                      trip.originName &&
                      trip.expectedTravelPlan?.journeyWindow.hasIntercityTravel ? (
                      <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="flex items-center gap-1.5 font-semibold text-foreground">
                              {trip.expectedTravelPlan.resolvedIntercityMode === "FLIGHT" ? (
                                <Plane className="h-3.5 w-3.5 text-primary" />
                              ) : (
                                <Route className="h-3.5 w-3.5 text-primary" />
                              )}
                              Return Journey: {trip.destinationName} → {trip.originName}
                            </p>
                            <Badge variant="outline" className="text-[10px]">
                              {formatIntercityModeLabel(
                                trip.expectedTravelPlan.resolvedIntercityMode
                              )}
                            </Badge>
                          </div>
                          <span className="font-medium text-primary">
                            Depart ~{trip.expectedTravelPlan.journeyWindow.lastDayReturnCutoffTime}{" "}
                            · ~
                            {(trip.expectedTravelPlan.journeyWindow.oneWayTravelMinutes / 60)
                              .toFixed(1)
                              .replace(/\.0$/, "")}
                            h door-to-door back (est., not live)
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span>
                            {trip.expectedTravelPlan.resolvedIntercityMode === "FLIGHT" &&
                              trip.expectedTravelPlan.flightEstimate.available ? (
                              <>
                                {trip.expectedTravelPlan.flightEstimate.label} · Estimated duration
                                &amp; fare only, not a live price
                              </>
                            ) : (
                              <>
                                {trip.expectedTravelPlan.trainEstimate.available
                                  ? trip.expectedTravelPlan.trainEstimate.label
                                  : ""}
                                {trip.expectedTravelPlan.trainEstimate.available &&
                                  trip.expectedTravelPlan.busEstimate.available
                                  ? " or "
                                  : ""}
                                {trip.expectedTravelPlan.busEstimate.available
                                  ? trip.expectedTravelPlan.busEstimate.label
                                  : ""}
                              </>
                            )}
                          </span>
                          <div className="flex flex-wrap items-center gap-3">
                            {trip.expectedTravelPlan.flightEstimate.available &&
                              trip.expectedTravelPlan.flightEstimate.googleFlightsUrl &&
                              (trip.expectedTravelPlan.resolvedIntercityMode === "FLIGHT" ||
                                trip.expectedTravelPlan.flightAdvisoryNote) ? (
                              <a
                                href={
                                  buildGoogleFlightsSearchUrl({
                                    originIata:
                                      trip.expectedTravelPlan.flightEstimate.destinationAirport
                                        ?.iata ?? "",
                                    destinationIata:
                                      trip.expectedTravelPlan.flightEstimate.originAirport
                                        ?.iata ?? "",
                                    departureDate: trip.returnDate,
                                  }) ?? trip.expectedTravelPlan.flightEstimate.googleFlightsUrl
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                              >
                                Search live fares on Google Flights
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : null}
                            <a
                              href={buildGoogleMapsDirectionsUrl({
                                origin: trip.destinationName,
                                destination: trip.originName,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                              Return Directions
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </div>
                      </div>
                    ) : null}
                    <VenueDisclaimer compact className="mt-1" />
                  </CardContent>
                </Card>
              ) : null}
            </div>

            {/* Right: Free Google Maps Navigation & Directions Panel */}
            <div className="lg:col-span-5">
              <Card className="sticky top-24">
                <CardHeader className="pb-3">
                  <CardTitle className="text-lg">Google Maps Navigation</CardTitle>
                  <CardDescription>
                    Open destinations, attractions, and turn-by-turn directions in Google Maps
                    without any API key.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <TripNavigationPanel
                    destinationName={trip.destinationName}
                    originName={trip.originName}
                    destinationCoords={trip.destinationCoords}
                    stops={navigationStops}
                    selectedDayNumber={mapDayFilter}
                    onSelectDayNumber={setMapDayFilter}
                    selectedActivityId={selectedActivityId}
                    onSelectActivity={setSelectedActivityId}
                    dayNumbers={trip.days.map((d) => d.dayNumber)}
                  />
                </CardContent>
              </Card>
            </div>
          </div>

          <StayAndFoodGuideCard
            destinationName={trip.destinationName}
            destinationPlaceId={trip.destinationPlaceId}
            lifestyleGuide={trip.lifestyleGuide}
          />
        </TabsContent>

        {/* TAB 2: Budget & Expense Management */}
        <TabsContent value="budget">
          <BudgetManager
            tripId={trip.id}
            travellersCount={trip.travellersCount}
            destinationName={trip.destinationName}
            originName={trip.originName}
            expectedTravelPlan={trip.expectedTravelPlan}
            budgetSummary={budgetSummary}
            travelStyle={trip.travelStyle}
            budgetBelowStyleLow={trip.budgetBelowStyleLow}
            days={trip.days}
            onBudgetUpdated={setBudgetSummary}
            onJumpToItinerary={() => setActiveTab("itinerary")}
            onOpenEditDetails={() => {
              setMetaTitle(trip.title);
              setMetaBudget(String(trip.totalBudget));
              setMetaTravellers(String(trip.travellersCount));
              setMetaIntercityMode(trip.intercityTransportMode ?? "AUTO");
              setMetaEstimate(trip.expectedTravelPlan ?? null);
              setEditMetaOpen(true);
            }}
          />
        </TabsContent>

        {/* TAB 3: Sights & Dining Guides */}
        <TabsContent value="places">
          <PlacesDirectory
            destinationName={trip.destinationName}
            destinationPlaceId={trip.destinationPlaceId}
            lifestyleGuide={trip.lifestyleGuide}
            days={trip.days}
            currency={trip.currency}
          />
        </TabsContent>

        {/* TAB 4: Practical Tips & User Notes */}
        <TabsContent value="notes" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <NotebookPen className="h-5 w-5 text-primary" />
                Add Trip Note
              </CardTitle>
              <CardDescription>
                Save packing reminders, reservation details, or personal notes to your account.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddNote} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="note-title">Note Title</Label>
                  <Input
                    id="note-title"
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="e.g. Hotel check-in confirmation"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="note-content">Details</Label>
                  <Textarea
                    id="note-content"
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="Write details..."
                    rows={4}
                    required
                  />
                </div>
                <Button type="submit" disabled={savingNote}>
                  {savingNote ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4" />
                      Save Note
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-6 lg:col-span-7">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Practical Destination Tips</CardTitle>
              </CardHeader>
              <CardContent>
                {trip.practicalTips.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No general tips recorded.</p>
                ) : (
                  <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
                    {trip.practicalTips.map((tip) => (
                      <li key={tip}>{tip}</li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Saved Personal Notes</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {trip.notes.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No personal notes added yet.</p>
                ) : (
                  trip.notes.map((note) => (
                    <div
                      key={note.id}
                      className="flex items-start justify-between gap-3 rounded-lg border border-border p-3.5"
                    >
                      <div>
                        <p className="text-sm font-semibold text-foreground">{note.title}</p>
                        <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">
                          {note.content}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Delete note ${note.title}`}
                        onClick={() => void handleDeleteNote(note.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* TAB 5: Grounded AI & Built-In Fallback Trip Advisor */}
        <TabsContent value="assistant">
          {assistantPanelSlot ?? (
            <Card>
              <CardContent className="p-6 text-sm text-muted-foreground">
                Trip Advisor Q&amp;A loading...
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {/* Fallback Share Modal when browser native Web Share API is unavailable */}
      <Dialog open={shareModalOpen} onOpenChange={setShareModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Share Your Itinerary</DialogTitle>
            <DialogDescription>
              Create a revocable public read-only link, copy the formatted text summary, or export
              a PDF.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 rounded-lg border border-border bg-secondary/30 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <Link2 className="h-3.5 w-3.5 text-primary" />
                Public Read-Only Link
              </span>
              {shareEnabled && shareToken ? (
                <Badge variant="verified">Active Link</Badge>
              ) : (
                <Badge variant="outline">Disabled</Badge>
              )}
            </div>

            {shareEnabled && shareToken ? (
              <div className="space-y-2">
                <Input
                  readOnly
                  aria-label="Public read-only share URL"
                  value={
                    typeof window !== "undefined"
                      ? `${window.location.origin}/share/${shareToken}`
                      : `/share/${shareToken}`
                  }
                  className="h-8 font-mono text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const fullUrl =
                        typeof window !== "undefined"
                          ? `${window.location.origin}/share/${shareToken}`
                          : `/share/${shareToken}`;
                      void navigator.clipboard?.writeText(fullUrl);
                      toast.success("Public share URL copied.");
                    }}
                  >
                    <Copy className="h-3 w-3" />
                    Copy Share URL
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-destructive"
                    disabled={updatingShareLink}
                    onClick={() => void handleRevokePublicShareLink()}
                  >
                    <ShieldOff className="h-3 w-3" />
                    Revoke Link
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-muted-foreground">
                  Anyone with the token can view the itinerary &amp; budget (notes stay private).
                </p>
                <Button
                  type="button"
                  size="sm"
                  disabled={updatingShareLink}
                  onClick={() => void handleEnablePublicShareLink()}
                >
                  {updatingShareLink ? "Enabling..." : "Generate Share Link"}
                </Button>
              </div>
            )}
          </div>

          <Textarea
            readOnly
            value={shareText}
            rows={10}
            className="font-mono text-xs"
            aria-label="Shareable itinerary summary"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShareModalOpen(false)}>
              Close
            </Button>
            <Button type="button" variant="outline" onClick={() => void handleExportPdf()}>
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </Button>
            <Button type="button" onClick={() => void handleCopyShareText()}>
              <Copy className="h-3.5 w-3.5" />
              Copy Summary
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Trip Metadata Modal */}
      <Dialog open={editMetaOpen} onOpenChange={setEditMetaOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Trip Details</DialogTitle>
            <DialogDescription>
              Update your trip title, target budget, traveller count, or intercity travel mode.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveTripMetadata} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="meta-title">Trip Title</Label>
              <Input
                id="meta-title"
                value={metaTitle}
                onChange={(e) => setMetaTitle(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="meta-budget">Target Budget ({trip.currency})</Label>
                <Input
                  id="meta-budget"
                  type="number"
                  min={1}
                  step="any"
                  value={metaBudget}
                  onChange={(e) => setMetaBudget(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="meta-travellers">Travellers</Label>
                <Input
                  id="meta-travellers"
                  type="number"
                  min={1}
                  max={20}
                  value={metaTravellers}
                  onChange={(e) => setMetaTravellers(e.target.value)}
                  required
                />
              </div>
            </div>
            {trip.originName?.trim() ? (
              <TransportModeSelector
                value={metaIntercityMode}
                onChange={setMetaIntercityMode}
                estimate={metaEstimate ?? trip.expectedTravelPlan ?? null}
                currency={trip.currency}
                isLoading={estimatingMeta}
                compact
                idPrefix="meta-intercity-mode"
              />
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditMetaOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingMeta}>
                {savingMeta ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Activity Modal */}
      {selectedDay && activityModalOpen ? (
        <ActivityEditorDialog
          key={editingActivity?.id ?? `new-${selectedDay.id}`}
          open={activityModalOpen}
          onOpenChange={setActivityModalOpen}
          tripId={trip.id}
          dayId={selectedDay.id}
          destinationName={trip.destinationName}
          initialActivity={editingActivity}
          onSaved={handleActivitySaved}
        />
      ) : null}

      {/* Regenerate Day Modal */}
      {selectedDay && regenDayOpen ? (
        <RegenerateDayDialog
          key={`regen-${selectedDay.id}`}
          open={regenDayOpen}
          onOpenChange={setRegenDayOpen}
          tripId={trip.id}
          day={selectedDay}
          onApplied={handleDayApplied}
        />
      ) : null}
    </div>
  );
}
