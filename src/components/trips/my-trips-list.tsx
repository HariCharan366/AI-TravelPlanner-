"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CalendarDays,
  Compass,
  MapPin,
  PlusCircle,
  Search,
  Trash2,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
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
import { formatCurrency, formatDateRange } from "@/lib/utils";

export interface TripListItem {
  id: string;
  title: string;
  destinationName: string;
  departureDate: string;
  returnDate: string;
  durationDays: number;
  travellersCount: number;
  totalBudget: number;
  estimatedTotalCost: number;
  currency: string;
  travelStyle: string;
  status: string;
  updatedAt: string;
}

export function MyTripsList({ initialTrips }: { initialTrips: TripListItem[] }) {
  const router = useRouter();
  const [trips, setTrips] = useState(initialTrips);
  const [searchQuery, setSearchQuery] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filteredTrips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return trips;
    return trips.filter(
      (trip) =>
        trip.title.toLowerCase().includes(q) ||
        trip.destinationName.toLowerCase().includes(q)
    );
  }, [trips, searchQuery]);

  async function handleDelete(tripId: string) {
    setDeletingId(tripId);
    try {
      const res = await fetch(`/api/trips/${tripId}`, { method: "DELETE" });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(json.error ?? "Unable to delete trip.");
        return;
      }
      setTrips((prev) => prev.filter((t) => t.id !== tripId));
      toast.success("Trip deleted from your account.");
      router.refresh();
    } catch {
      toast.error("Network error while deleting trip.");
    } finally {
      setDeletingId(null);
    }
  }

  if (trips.length === 0) {
    return (
      <EmptyState
        icon={<Compass className="h-6 w-6" />}
        title="No saved trips yet"
        description="Once you generate a trip, it is saved automatically to PostgreSQL so you can revisit, edit, and map it anytime."
        action={
          <Button asChild>
            <Link href="/trips/new">
              <PlusCircle className="h-4 w-4" />
              Create Your First Trip
            </Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative max-w-md flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by destination or trip title..."
            className="pl-9"
            aria-label="Filter saved trips"
          />
        </div>
        <Button asChild>
          <Link href="/trips/new">
            <PlusCircle className="h-4 w-4" />
            Create Trip
          </Link>
        </Button>
      </div>

      {filteredTrips.length === 0 ? (
        <EmptyState
          title="No matching trips"
          description="Try clearing your search filter to see all saved trips."
          action={
            <Button variant="outline" onClick={() => setSearchQuery("")}>
              Clear Search
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredTrips.map((trip) => {
            const overBudget = trip.estimatedTotalCost > trip.totalBudget;
            return (
              <Card key={trip.id} className="flex flex-col justify-between">
                <CardHeader className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="outline">{trip.status}</Badge>
                    <Badge variant={overBudget ? "unverified" : "verified"}>
                      {overBudget ? "Over Budget Est." : "Within Budget Est."}
                    </Badge>
                  </div>
                  <CardTitle className="line-clamp-1 text-lg">{trip.title}</CardTitle>
                  <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span className="truncate">{trip.destinationName}</span>
                  </p>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="space-y-2 rounded-lg border border-border bg-secondary/40 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <CalendarDays className="h-3.5 w-3.5" />
                        Dates
                      </span>
                      <span className="font-medium">
                        {formatDateRange(trip.departureDate, trip.returnDate)} ({trip.durationDays}d)
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <Users className="h-3.5 w-3.5" />
                        Travellers
                      </span>
                      <span className="font-medium">{trip.travellersCount}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <Wallet className="h-3.5 w-3.5" />
                        Budget / Est.
                      </span>
                      <span className="font-semibold">
                        {formatCurrency(trip.totalBudget, trip.currency)} /{" "}
                        {formatCurrency(trip.estimatedTotalCost, trip.currency)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button className="flex-1" variant="outline" asChild>
                      <Link href={`/trips/${trip.id}`}>
                        Open Trip
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </Button>

                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="outline"
                          size="icon"
                          aria-label={`Delete ${trip.title}`}
                          disabled={deletingId === trip.id}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete saved trip?</AlertDialogTitle>
                          <AlertDialogDescription>
                            This will permanently delete <strong>{trip.title}</strong>, its
                            day-by-day itinerary, notes, and budget overrides from your account.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction onClick={() => handleDelete(trip.id)}>
                            Delete Trip
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
