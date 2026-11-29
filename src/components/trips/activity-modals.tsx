"use client";

import { useState } from "react";
import { Loader2, MapPin, RefreshCw, Search, Sparkles, Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import type { VerifiedPlaceRecord } from "@/lib/google/places";
import {
  ACTIVITY_CATEGORIES,
  ACTIVITY_PERIODS,
  type ActivityCategory,
  type ActivityPeriod,
} from "@/lib/validation/trip";
import type { TripActivityItem, TripDayItem } from "@/components/trips/types";

export function ActivityEditorDialog({
  open,
  onOpenChange,
  tripId,
  dayId,
  destinationName,
  initialActivity,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  dayId: string;
  destinationName: string;
  initialActivity: TripActivityItem | null;
  onSaved: (activity: TripActivityItem, place?: VerifiedPlaceRecord | null) => void;
}) {
  const isEditing = Boolean(initialActivity);

  const [title, setTitle] = useState(initialActivity?.title ?? "");
  const [period, setPeriod] = useState<ActivityPeriod>(initialActivity?.period ?? "MORNING");
  const [category, setCategory] = useState<ActivityCategory>(
    initialActivity?.category ?? "ATTRACTION"
  );
  const [startTime, setStartTime] = useState(initialActivity?.startTime ?? "10:00");
  const [endTime, setEndTime] = useState(initialActivity?.endTime ?? "11:30");
  const [durationMinutes, setDurationMinutes] = useState(
    String(initialActivity?.durationMinutes ?? 90)
  );
  const [estimatedCost, setEstimatedCost] = useState(
    String(initialActivity?.estimatedCost ?? 0)
  );
  const [costBasis, setCostBasis] = useState(initialActivity?.costBasis ?? "");
  const [description, setDescription] = useState(initialActivity?.description ?? "");
  const [userNotes, setUserNotes] = useState(initialActivity?.userNotes ?? "");
  const [googlePlaceId, setGooglePlaceId] = useState<string | null>(
    initialActivity?.googlePlaceId ?? null
  );

  // Optional Google Place search when adding a new activity
  const [placeSearchQuery, setPlaceSearchQuery] = useState("");
  const [placeResults, setPlaceResults] = useState<VerifiedPlaceRecord[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleSearchPlaces() {
    const q = placeSearchQuery.trim();
    if (q.length < 2) return;
    setSearchingPlaces(true);
    try {
      const res = await fetch("/api/places/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: `${q} in ${destinationName}` }),
      });
      const json = (await res.json()) as { places?: VerifiedPlaceRecord[]; error?: string };
      if (!res.ok) {
        toast.error(json.error ?? "Google Places search is unavailable.");
        return;
      }
      setPlaceResults(json.places ?? []);
    } catch {
      toast.error("Network error while searching places.");
    } finally {
      setSearchingPlaces(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        dayId,
        period,
        category,
        title,
        description,
        startTime,
        endTime,
        durationMinutes: Number(durationMinutes) || 60,
        estimatedCost: Number(estimatedCost) || 0,
        costBasis,
        googlePlaceId,
        userNotes,
      };

      const url = isEditing
        ? `/api/trips/${tripId}/activities/${initialActivity!.id}`
        : `/api/trips/${tripId}/activities`;
      const method = isEditing ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        activity?: TripActivityItem;
        place?: VerifiedPlaceRecord | null;
        error?: string;
      };

      if (!res.ok || !json.activity) {
        toast.error(json.error ?? "Unable to save activity.");
        return;
      }

      toast.success(isEditing ? "Activity updated." : "Activity added to itinerary.");
      onSaved(json.activity, json.place);
      onOpenChange(false);
    } catch {
      toast.error("Network error while saving activity.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit Activity" : "Add Place or Activity"}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Adjust activity timing, cost estimate, or personal notes."
              : "Search Google Places to add a verified venue, or enter a custom stop."}
          </DialogDescription>
        </DialogHeader>

        {!isEditing ? (
          <div className="space-y-2 rounded-lg border border-border bg-secondary/40 p-3">
            <Label htmlFor="place-search-add">Find Verified Place in {destinationName}</Label>
            <div className="flex gap-2">
              <Input
                id="place-search-add"
                value={placeSearchQuery}
                onChange={(e) => setPlaceSearchQuery(e.target.value)}
                placeholder="Search museum, cafe, park..."
              />
              <Button
                type="button"
                variant="outline"
                onClick={handleSearchPlaces}
                disabled={searchingPlaces}
              >
                {searchingPlaces ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
                Search
              </Button>
            </div>
            {placeResults.length > 0 ? (
              <div className="max-h-40 space-y-1 overflow-y-auto pt-1">
                {placeResults.map((place) => (
                  <button
                    key={place.placeId}
                    type="button"
                    onClick={() => {
                      setTitle(place.name);
                      setGooglePlaceId(place.placeId);
                      setCategory(
                        place.primaryType?.includes("restaurant") ||
                          place.primaryType?.includes("cafe")
                          ? "RESTAURANT"
                          : "ATTRACTION"
                      );
                      setPlaceResults([]);
                    }}
                    className="flex w-full cursor-pointer items-start gap-2 rounded-md border border-border bg-card p-2 text-left text-xs hover:bg-secondary"
                  >
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    <div>
                      <p className="font-semibold text-foreground">{place.name}</p>
                      {place.formattedAddress ? (
                        <p className="text-muted-foreground">{place.formattedAddress}</p>
                      ) : null}
                    </div>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="act-title">Activity / Venue Name</Label>
            <Input
              id="act-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="act-period">Time of Day</Label>
              <Select value={period} onValueChange={(v) => setPeriod(v as ActivityPeriod)}>
                <SelectTrigger id="act-period">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ACTIVITY_PERIODS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="act-category">Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as ActivityCategory)}>
                <SelectTrigger id="act-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ACTIVITY_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="act-start">Start Time</Label>
              <Input
                id="act-start"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="act-end">End Time</Label>
              <Input
                id="act-end"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="act-duration">Duration (min)</Label>
              <Input
                id="act-duration"
                type="number"
                min={10}
                max={720}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="act-cost">Estimated Cost</Label>
              <Input
                id="act-cost"
                type="number"
                min={0}
                step="any"
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="act-basis">Cost Basis</Label>
              <Input
                id="act-basis"
                value={costBasis}
                onChange={(e) => setCostBasis(e.target.value)}
                placeholder="e.g. Estimated entry for 2"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="act-description">Description</Label>
            <Textarea
              id="act-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="act-notes">Personal Notes (Optional)</Label>
            <Input
              id="act-notes"
              value={userNotes}
              onChange={(e) => setUserNotes(e.target.value)}
              placeholder="Booking ref, reminder, dress code..."
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : isEditing ? (
                "Save Changes"
              ) : (
                "Add to Day"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RegenerateDayDialog({
  open,
  onOpenChange,
  tripId,
  day,
  onApplied,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  day: TripDayItem;
  onApplied: (updatedDay: TripDayItem, newPlaces?: Record<string, VerifiedPlaceRecord>) => void;
}) {
  const [focusNote, setFocusNote] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [applying, setApplying] = useState(false);
  const [previewDay, setPreviewDay] = useState<TripDayItem | null>(null);
  const [previewPlaces, setPreviewPlaces] = useState<Record<string, VerifiedPlaceRecord>>({});
  const [warnings, setWarnings] = useState<string[]>([]);

  async function handleGeneratePreview() {
    setLoadingPreview(true);
    setWarnings([]);
    try {
      const res = await fetch(`/api/trips/${tripId}/days/${day.id}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "preview", focusNote }),
      });
      const json = (await res.json()) as {
        previewDay?: TripDayItem;
        warnings?: string[];
        placesById?: Record<string, VerifiedPlaceRecord>;
        error?: string;
      };
      if (!res.ok || !json.previewDay) {
        toast.error(json.error ?? "Unable to generate a replacement day right now.");
        return;
      }
      setPreviewDay(json.previewDay);
      setWarnings(json.warnings ?? []);
      setPreviewPlaces(json.placesById ?? {});
    } catch {
      toast.error("Network error while regenerating day.");
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleApplyReplacement() {
    if (!previewDay) return;
    setApplying(true);
    try {
      const res = await fetch(`/api/trips/${tripId}/days/${day.id}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "apply",
          focusNote,
          proposedDay: {
            title: previewDay.title,
            summary: previewDay.summary ?? "",
            practicalTip: previewDay.practicalTip ?? "",
            activities: previewDay.activities.map((a) => ({
              period: a.period,
              category: a.category,
              title: a.title,
              description: a.description ?? "",
              startTime: a.startTime,
              endTime: a.endTime,
              durationMinutes: a.durationMinutes,
              estimatedCost: a.estimatedCost,
              costBasis: a.costBasis ?? "",
              travelMinutesFromPrev: a.travelMinutesFromPrev,
              travelDistanceMeters: a.travelDistanceMeters,
              googlePlaceId: a.googlePlaceId,
              sourceType: a.sourceType,
              isVerifiedPlace: a.isVerifiedPlace,
              cuisineType: a.cuisineType,
            })),
          },
        }),
      });
      const json = (await res.json()) as {
        day?: TripDayItem;
        error?: string;
      };
      if (!res.ok || !json.day) {
        toast.error(json.error ?? "Failed to apply regenerated day.");
        return;
      }
      toast.success(`Day ${day.dayNumber} updated. All other days were preserved.`);
      onApplied(json.day, previewPlaces);
      onOpenChange(false);
    } catch {
      toast.error("Network error while saving replacement day.");
    } finally {
      setApplying(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Regenerate Day {day.dayNumber}</DialogTitle>
          <DialogDescription>
            Preview a fresh schedule for Day {day.dayNumber} ({day.date}) before applying. All
            other days in your trip remain completely preserved.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="regen-focus">What should we adjust for Day {day.dayNumber}?</Label>
            <Textarea
              id="regen-focus"
              value={focusNote}
              onChange={(e) => setFocusNote(e.target.value)}
              placeholder="e.g. Focus more on waterfront parks and lower-cost food options, less walking..."
              rows={2}
            />
          </div>

          <Button type="button" onClick={handleGeneratePreview} disabled={loadingPreview}>
            {loadingPreview ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Generating Preview...
              </>
            ) : (
              <>
                <RefreshCw className="h-4 w-4" />
                {previewDay ? "Generate Another Option" : "Preview Replacement Day"}
              </>
            )}
          </Button>

          {warnings.length > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {warnings[0]}
            </div>
          ) : null}

          {previewDay ? (
            <div className="space-y-3 rounded-xl border border-primary/30 bg-accent/30 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase text-primary">
                    Proposed Replacement Preview
                  </p>
                  <p className="text-base font-bold text-foreground">{previewDay.title}</p>
                </div>
                <Badge variant="outline">Review before applying</Badge>
              </div>
              {previewDay.summary ? (
                <p className="text-xs text-muted-foreground">{previewDay.summary}</p>
              ) : null}

              <div className="space-y-2">
                {previewDay.activities.map((act, idx) => (
                  <div
                    key={`${act.title}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-foreground">
                        {act.startTime}–{act.endTime} · {act.title}
                      </p>
                      <p className="text-muted-foreground">{act.description}</p>
                    </div>
                    <Badge variant={act.isVerifiedPlace ? "verified" : "unverified"}>
                      {act.isVerifiedPlace ? "Verified Place" : "Unverified"}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {previewDay ? (
            <Button type="button" onClick={handleApplyReplacement} disabled={applying}>
              {applying ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Applying...
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  Apply Replacement to Day {day.dayNumber}
                </>
              )}
            </Button>
          ) : (
            <Button type="button" disabled>
              <Sparkles className="h-4 w-4" />
              Generate Preview First
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
