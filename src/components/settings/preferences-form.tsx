"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save, Check } from "lucide-react";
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
import { useSessionDraft } from "@/lib/draft-storage";
import { SUPPORTED_CURRENCIES, cn } from "@/lib/utils";
import { TRAVEL_INTERESTS, TRAVEL_STYLES, type TravelStyle } from "@/lib/validation/trip";

interface PreferencesFormProps {
  initialName: string;
  email: string;
  initialPreferences: {
    defaultCurrency: string;
    favouriteStyles: TravelStyle[];
    preferredCuisines: string[];
    activityInterests: string[];
    accessibilityNeeds: string[];
    additionalNotes: string;
  };
}

const CUISINE_PRESETS = [
  "Local Regional",
  "Vegetarian-friendly",
  "Vegan",
  "Halal",
  "Gluten-free",
  "Seafood",
  "Street Food",
  "Fine Dining",
  "Cafes & Bakeries",
];

const ACCESSIBILITY_PRESETS = [
  "Step-free / Wheelchair accessible",
  "Low walking intensity",
  "Family & stroller friendly",
  "Public transit accessible",
];

export function PreferencesForm({
  initialName,
  email,
  initialPreferences,
}: PreferencesFormProps) {
  const router = useRouter();
  const prefsDraftKey = "settings:preferences:v1";
  const prefsDefaults = useMemo(
    () => ({
      name: initialName,
      defaultCurrency: initialPreferences.defaultCurrency,
      favouriteStyles: initialPreferences.favouriteStyles,
      preferredCuisines: initialPreferences.preferredCuisines,
      activityInterests: initialPreferences.activityInterests,
      accessibilityNeeds: initialPreferences.accessibilityNeeds,
      additionalNotes: initialPreferences.additionalNotes,
    }),
    [initialName, initialPreferences]
  );

  const {
    value: prefsDraft,
    updateDraft: updatePrefsDraft,
    clearDraft: clearPrefsDraft,
  } = useSessionDraft(prefsDraftKey, prefsDefaults);

  const {
    name,
    defaultCurrency,
    favouriteStyles,
    preferredCuisines,
    activityInterests,
    accessibilityNeeds,
    additionalNotes,
  } = prefsDraft;

  const setName = (v: string) => updatePrefsDraft({ name: v });
  const setDefaultCurrency = (v: string) => updatePrefsDraft({ defaultCurrency: v });
  const setFavouriteStyles = (v: TravelStyle[]) => updatePrefsDraft({ favouriteStyles: v });
  const setPreferredCuisines = (v: string[]) => updatePrefsDraft({ preferredCuisines: v });
  const setActivityInterests = (v: string[]) => updatePrefsDraft({ activityInterests: v });
  const setAccessibilityNeeds = (v: string[]) => updatePrefsDraft({ accessibilityNeeds: v });
  const setAdditionalNotes = (v: string) => updatePrefsDraft({ additionalNotes: v });

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);

  function toggleItem<T extends string>(list: T[], value: T, setter: (next: T[]) => void) {
    if (list.includes(value)) {
      setter(list.filter((item) => item !== value));
    } else {
      setter([...list, value]);
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(json.error ?? "Unable to update profile.");
        return;
      }
      clearPrefsDraft();
      toast.success("Profile updated.");
      router.refresh();
    } catch {
      toast.error("Network error while saving profile.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePreferences(e: React.FormEvent) {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      const res = await fetch("/api/user/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultCurrency,
          favouriteStyles,
          preferredCuisines,
          activityInterests,
          accessibilityNeeds,
          additionalNotes,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(json.error ?? "Unable to save preferences.");
        return;
      }
      clearPrefsDraft();
      toast.success("Travel preferences saved. Future trips will prefill these defaults.");
      router.refresh();
    } catch {
      toast.error("Network error while saving preferences.");
    } finally {
      setSavingPrefs(false);
    }
  }

  function clearPreferences() {
    setDefaultCurrency("INR");
    setFavouriteStyles([]);
    setPreferredCuisines([]);
    setActivityInterests([]);
    setAccessibilityNeeds([]);
    setAdditionalNotes("");
  }

  return (
    <div className="space-y-8">
      <Card>
        <CardHeader>
          <CardTitle>Account Profile</CardTitle>
          <CardDescription>Manage your display name and review your verified email.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={saveProfile} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="profile-name">Full name</Label>
              <Input
                id="profile-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="profile-email">Email address</Label>
              <Input id="profile-email" value={email} disabled />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={savingProfile}>
                {savingProfile ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    Save Profile
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Personalization &amp; Travel Preferences</CardTitle>
          <CardDescription>
            Saved preferences pre-fill new trip forms and guide destination recommendations and
            itinerary planning.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={savePreferences} className="space-y-6">
            <div className="max-w-xs space-y-1.5">
              <Label htmlFor="default-currency">Default Currency</Label>
              <Select value={defaultCurrency} onValueChange={setDefaultCurrency}>
                <SelectTrigger id="default-currency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Preferred Travel Styles</Label>
              <div className="flex flex-wrap gap-2">
                {TRAVEL_STYLES.map((style) => {
                  const selected = favouriteStyles.includes(style);
                  return (
                    <button
                      key={style}
                      type="button"
                      onClick={() => toggleItem(favouriteStyles, style, setFavouriteStyles)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors",
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground hover:bg-secondary"
                      )}
                    >
                      {selected ? <Check className="h-3.5 w-3.5" /> : null}
                      {style.charAt(0) + style.slice(1).toLowerCase()}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Default Activity Interests</Label>
              <div className="flex flex-wrap gap-2">
                {TRAVEL_INTERESTS.map((interest) => {
                  const selected = activityInterests.includes(interest);
                  return (
                    <button
                      key={interest}
                      type="button"
                      onClick={() => toggleItem(activityInterests, interest, setActivityInterests)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                        selected
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-foreground hover:bg-secondary"
                      )}
                    >
                      {interest}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Preferred Cuisines &amp; Dietary Notes</Label>
              <div className="flex flex-wrap gap-2">
                {CUISINE_PRESETS.map((cuisine) => {
                  const selected = preferredCuisines.includes(cuisine);
                  return (
                    <button
                      key={cuisine}
                      type="button"
                      onClick={() => toggleItem(preferredCuisines, cuisine, setPreferredCuisines)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                        selected
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-foreground hover:bg-secondary"
                      )}
                    >
                      {cuisine}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Accessibility &amp; Pacing Needs</Label>
              <div className="flex flex-wrap gap-2">
                {ACCESSIBILITY_PRESETS.map((item) => {
                  const selected = accessibilityNeeds.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleItem(accessibilityNeeds, item, setAccessibilityNeeds)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                        selected
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-foreground hover:bg-secondary"
                      )}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pref-notes">Additional Standing Instructions</Label>
              <Textarea
                id="pref-notes"
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                placeholder="Example: Prefer museums before midday, avoid late nightlife, include coffee breaks."
                maxLength={800}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button type="button" variant="outline" onClick={clearPreferences}>
                Clear All Defaults
              </Button>
              <Button type="submit" disabled={savingPrefs}>
                {savingPrefs ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving preferences...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    Save Travel Preferences
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
