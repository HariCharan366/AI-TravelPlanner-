"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarDays,
  Clock,
  Edit3,
  Loader2,
  MapPin,
  MessageSquareText,
  NotebookPen,
  Plus,
  RefreshCw,
  Route,
  Save,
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
import { GoogleTripMap, type MapStopItem } from "@/components/trips/google-trip-map";
import { BudgetManager } from "@/components/trips/budget-manager";
import { ActivityEditorDialog, RegenerateDayDialog } from "@/components/trips/activity-modals";
import { PlacesDirectory } from "@/components/trips/places-directory";
import type {
  TripActivityItem,
  TripDayItem,
  TripWorkspaceInitialProps,
} from "@/components/trips/types";
import type { VerifiedPlaceRecord } from "@/lib/google/places";
import { formatDistanceLabel } from "@/lib/google/routes";
import { cn, formatCurrency, formatDateRange, formatDurationMinutes } from "@/lib/utils";

export function TripWorkspace({
  initialTrip,
  initialBudget,
  initialPlacesById,
  placesMessage,
  browserApiKey,
  mapId,
  assistantPanelSlot,
}: TripWorkspaceInitialProps & {
  assistantPanelSlot?: React.ReactNode;
}) {
  const router = useRouter();
  const [trip, setTrip] = useState(initialTrip);
  const [budgetSummary, setBudgetSummary] = useState(initialBudget);
  const [placesById, setPlacesById] = useState(initialPlacesById);
  const [activeTab, setActiveTab] = useState("itinerary");

  const [selectedDayNum, setSelectedDayNum] = useState<number>(
    initialTrip.days[0]?.dayNumber ?? 1
  );
  const [mapDayFilter, setMapDayFilter] = useState<number | "ALL">("ALL");
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);

  // Edit trip metadata modal
  const [editMetaOpen, setEditMetaOpen] = useState(false);
  const [metaTitle, setMetaTitle] = useState(initialTrip.title);
  const [metaBudget, setMetaBudget] = useState(String(initialTrip.totalBudget));
  const [metaTravellers, setMetaTravellers] = useState(String(initialTrip.travellersCount));
  const [savingMeta, setSavingMeta] = useState(false);
  const [deletingTrip, setDeletingTrip] = useState(false);

  // Activity modal state
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<TripActivityItem | null>(null);
  const [regenDayOpen, setRegenDayOpen] = useState(false);

  // Notes state
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  const selectedDay =
    trip.days.find((d) => d.dayNumber === selectedDayNum) ?? trip.days[0] ?? null;

  const mapStops = useMemo<MapStopItem[]>(() => {
    return trip.days.flatMap((d) =>
      d.activities.map((a) => {
        const live = a.googlePlaceId ? placesById[a.googlePlaceId] : undefined;
        return {
          id: a.id,
          dayNumber: d.dayNumber,
          title: a.title,
          category: a.category,
          startTime: a.startTime,
          endTime: a.endTime,
          googlePlaceId: a.googlePlaceId,
          isVerifiedPlace: a.isVerifiedPlace,
          address: live?.formattedAddress ?? null,
          lat: live?.lat ?? null,
          lng: live?.lng ?? null,
          rating: live?.rating ?? null,
          googleMapsUri: live?.googleMapsUri ?? null,
        };
      })
    );
  }, [trip.days, placesById]);

  async function handleSaveTripMetadata(e: React.FormEvent) {
    e.preventDefault();
    setSavingMeta(true);
    try {
      const res = await fetch(`/api/trips/${trip.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: metaTitle,
          totalBudget: Number(metaBudget),
          travellersCount: Number(metaTravellers),
        }),
      });
      const json = (await res.json()) as {
        trip?: { title: string; totalBudget: number; travellersCount: number };
        budgetSummary?: typeof budgetSummary;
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
      }));
      if (json.budgetSummary) {
        setBudgetSummary(json.budgetSummary);
      }
      setEditMetaOpen(false);
      toast.success("Trip details saved.");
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
      toast.success("Trip deleted permanently.");
      router.push("/trips");
      router.refresh();
    } catch {
      toast.error("Network error while deleting trip.");
    } finally {
      setDeletingTrip(false);
    }
  }

  function handleActivitySaved(saved: TripActivityItem, place?: VerifiedPlaceRecord | null) {
    if (place) {
      setPlacesById((prev) => ({ ...prev, [place.placeId]: place }));
    }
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

  function handleDayApplied(
    updatedDay: TripDayItem,
    newPlaces?: Record<string, VerifiedPlaceRecord>
  ) {
    if (newPlaces) {
      setPlacesById((prev) => ({ ...prev, ...newPlaces }));
    }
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
          <Button variant="outline" size="sm" onClick={() => setEditMetaOpen(true)}>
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
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <MapPin className="h-4 w-4 text-primary" />
              <span className="font-medium text-foreground">{trip.destinationName}</span>
              {trip.originName ? <span>· Origin: {trip.originName}</span> : null}
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline">{trip.travelStyle}</Badge>
              <Badge variant={budgetSummary.isOverBudget ? "unverified" : "verified"}>
                {budgetSummary.isOverBudget ? "Over Budget Est." : "Within Budget Est."}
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

      {/* Main Desktop-First Tabbed Workspace */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="itinerary">Itinerary &amp; Map</TabsTrigger>
          <TabsTrigger value="budget">Budget &amp; Expenses</TabsTrigger>
          <TabsTrigger value="places">Attractions &amp; Restaurants</TabsTrigger>
          <TabsTrigger value="notes">Tips &amp; Notes ({trip.notes.length})</TabsTrigger>
          <TabsTrigger value="assistant">
            <MessageSquareText className="h-3.5 w-3.5" />
            AI Assistant
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: Split-View Desktop Itinerary + Interactive Google Map */}
        <TabsContent value="itinerary" className="space-y-4">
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
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                          Day {selectedDay.dayNumber} · {selectedDay.date}
                        </p>
                        <CardTitle className="mt-1 text-xl">{selectedDay.title}</CardTitle>
                      </div>
                    </div>
                    {selectedDay.summary ? (
                      <CardDescription>{selectedDay.summary}</CardDescription>
                    ) : null}
                    {selectedDay.practicalTip ? (
                      <p className="mt-2 rounded-md border border-border bg-secondary/50 px-3 py-2 text-xs text-muted-foreground">
                        <strong>Day tip:</strong> {selectedDay.practicalTip}
                      </p>
                    ) : null}
                  </CardHeader>

                  <CardContent className="space-y-3">
                    {selectedDay.activities.length === 0 ? (
                      <p className="py-6 text-center text-sm text-muted-foreground">
                        No activities scheduled for Day {selectedDay.dayNumber}. Click &ldquo;Add
                        Activity&rdquo; above to build this day.
                      </p>
                    ) : (
                      selectedDay.activities.map((act, idx) => {
                        const live = act.googlePlaceId ? placesById[act.googlePlaceId] : undefined;
                        const distLabel = formatDistanceLabel(act.travelDistanceMeters);

                        return (
                          <div
                            key={act.id}
                            className={cn(
                              "rounded-xl border p-4 transition-colors",
                              selectedActivityId === act.id
                                ? "border-primary bg-accent/35"
                                : "border-border bg-card hover:bg-secondary/30"
                            )}
                          >
                            {act.travelMinutesFromPrev ? (
                              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                                <Route className="h-3 w-3 text-primary" />
                                <span>
                                  Est. {act.travelMinutesFromPrev} min travel from previous stop
                                  {distLabel ? ` (${distLabel})` : ""}
                                </span>
                              </div>
                            ) : null}

                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge variant="secondary">{act.period}</Badge>
                                  <span className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
                                    <Clock className="h-3.5 w-3.5 text-primary" />
                                    {act.startTime}–{act.endTime} (
                                    {formatDurationMinutes(act.durationMinutes)})
                                  </span>
                                  <Badge
                                    variant={act.isVerifiedPlace ? "verified" : "unverified"}
                                  >
                                    {act.isVerifiedPlace
                                      ? "Verified Place"
                                      : act.sourceType === "USER_CUSTOM"
                                        ? "Custom Stop"
                                        : "Unverified Suggestion"}
                                  </Badge>
                                </div>

                                <h4 className="text-base font-semibold text-foreground">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedActivityId(act.id)}
                                    className="cursor-pointer rounded text-left hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    {idx + 1}. {act.title}
                                  </button>
                                </h4>

                                {live?.formattedAddress ? (
                                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                                    <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
                                    {live.formattedAddress}
                                  </p>
                                ) : null}

                                {act.description ? (
                                  <p className="text-xs leading-relaxed text-muted-foreground">
                                    {act.description}
                                  </p>
                                ) : null}

                                {act.userNotes ? (
                                  <p className="text-xs italic text-primary">
                                    Note: {act.userNotes}
                                  </p>
                                ) : null}

                                <p className="text-xs font-medium text-slate-700">
                                  Est. spend:{" "}
                                  {formatCurrency(act.estimatedCost, budgetSummary.currency)}
                                  {act.costBasis ? ` · ${act.costBasis}` : ""}
                                </p>
                              </div>

                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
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
                                  aria-label={`Remove ${act.title}`}
                                  className="text-muted-foreground hover:text-destructive"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDeleteActivity(selectedDay.id, act.id);
                                  }}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </CardContent>
                </Card>
              ) : null}
            </div>

            {/* Right: Sticky Google Map */}
            <div className="lg:col-span-5">
              <Card className="sticky top-24">
                <CardHeader className="pb-3">
                  <CardTitle className="text-lg">Interactive Trip Map</CardTitle>
                  <CardDescription>
                    Click any marker or select a day to inspect locations and open directions.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <GoogleTripMap
                    stops={mapStops}
                    selectedDayNumber={mapDayFilter}
                    onSelectDayNumber={setMapDayFilter}
                    selectedActivityId={selectedActivityId}
                    onSelectActivity={setSelectedActivityId}
                    dayNumbers={trip.days.map((d) => d.dayNumber)}
                    browserApiKey={browserApiKey}
                    mapId={mapId}
                  />
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* TAB 2: Budget & Expense Management */}
        <TabsContent value="budget">
          <BudgetManager
            tripId={trip.id}
            travellersCount={trip.travellersCount}
            budgetSummary={budgetSummary}
            onBudgetUpdated={setBudgetSummary}
            onJumpToItinerary={() => setActiveTab("itinerary")}
          />
        </TabsContent>

        {/* TAB 3: Verified Attractions & Restaurants */}
        <TabsContent value="places">
          <PlacesDirectory
            days={trip.days}
            placesById={placesById}
            currency={trip.currency}
            placesMessage={placesMessage}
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

        {/* TAB 5: Contextual AI Travel Assistant */}
        <TabsContent value="assistant">
          {assistantPanelSlot ?? (
            <Card>
              <CardContent className="p-6 text-sm text-muted-foreground">
                AI Travel Assistant loading...
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {/* Edit Trip Metadata Modal */}
      <Dialog open={editMetaOpen} onOpenChange={setEditMetaOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Trip Details</DialogTitle>
            <DialogDescription>
              Update your trip title, target budget, or traveller count.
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
            <div className="grid grid-cols-2 gap-3">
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
