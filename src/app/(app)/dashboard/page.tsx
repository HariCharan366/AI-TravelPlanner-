import Link from "next/link";
import {
  CalendarDays,
  Compass,
  MapPin,
  PlusCircle,
  Users,
  Wallet,
  ArrowRight,
  Clock,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/auth/guards";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { DeleteTripButton } from "@/components/trips/delete-trip-button";
import { formatCurrency, formatDateRange } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requirePageUser("/dashboard");

  const trips = await prisma.trip.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
    include: {
      days: {
        select: { id: true },
      },
      expenses: {
        select: {
          estimatedAmount: true,
          userEditedAmount: true,
          isUserOverride: true,
        },
      },
    },
  });

  const totalTrips = trips.length;
  const totalPlannedDays = trips.reduce((acc, trip) => acc + trip.durationDays, 0);
  const latestTrip = trips[0] ?? null;

  return (
    <div className="space-y-8">
      {/* Welcome Header */}
      <section className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-6 shadow-xs sm:flex-row sm:items-center lg:p-8">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Travel Planning Workspace
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Welcome back, {user.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage saved trips, review 7-category budget estimates, or build a free personalized
            itinerary.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <Button variant="outline" asChild>
            <Link href="/settings">Travel Preferences</Link>
          </Button>
          <Button size="lg" asChild>
            <Link href="/trips/new">
              <PlusCircle className="h-4 w-4" />
              Create Trip
            </Link>
          </Button>
        </div>
      </section>

      {/* Real Account Summary Metrics */}
      <section className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Saved Trips</CardDescription>
            <CardTitle className="text-3xl font-bold">{totalTrips}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Stored persistently in your PostgreSQL account library
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Planned Travel Days</CardDescription>
            <CardTitle className="text-3xl font-bold">{totalPlannedDays}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Across all active and archived itineraries
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Most Recent Destination</CardDescription>
            <CardTitle className="truncate text-xl font-bold">
              {latestTrip ? latestTrip.destinationName : "None planned yet"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {latestTrip
              ? `${formatDateRange(latestTrip.departureDate, latestTrip.returnDate)} · ${latestTrip.travellersCount} traveller${latestTrip.travellersCount === 1 ? "" : "s"}`
              : "Create your first trip to begin planning"}
          </CardContent>
        </Card>
      </section>

      {/* Saved Trips & Recent Activity */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              Your Saved Trips &amp; Recent Activity
            </h2>
            <p className="text-sm text-muted-foreground">
              Open any trip to view its interactive map, edit activities, or adjust budget
              estimates.
            </p>
          </div>
          {trips.length > 0 ? (
            <Button variant="outline" size="sm" asChild>
              <Link href="/trips">View All Trips</Link>
            </Button>
          ) : null}
        </div>

        {trips.length === 0 ? (
          <EmptyState
            icon={<Compass className="h-6 w-6" />}
            title="You have not created any trips yet"
            description="Enter a destination or request free recommendations tailored to your dates, budget, and interests to build a saved day-wise itinerary."
            action={
              <Button asChild>
                <Link href="/trips/new">
                  <PlusCircle className="h-4 w-4" />
                  Create Your First Trip
                </Link>
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {trips.slice(0, 6).map((trip) => {
              const estTotal = trip.expenses.reduce((sum, exp) => {
                const effective =
                  exp.isUserOverride && exp.userEditedAmount !== null
                    ? Number(exp.userEditedAmount)
                    : Number(exp.estimatedAmount);
                return sum + effective;
              }, 0);
              const budget = Number(trip.totalBudget);
              const overBudget = estTotal > budget;

              return (
                <Card
                  key={trip.id}
                  className="flex flex-col justify-between transition-shadow hover:shadow-md"
                >
                  <CardHeader className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <Badge variant="outline">{trip.status}</Badge>
                      <Badge variant={overBudget ? "unverified" : "verified"}>
                        {overBudget ? "Over Budget Est." : "Within Budget Est."}
                      </Badge>
                    </div>
                    <div>
                      <CardTitle className="line-clamp-1 text-lg">{trip.title}</CardTitle>
                      <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <span className="truncate">{trip.destinationName}</span>
                      </p>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4">
                    <div className="space-y-2 rounded-lg border border-border bg-secondary/40 p-3 text-xs">
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <CalendarDays className="h-3.5 w-3.5" />
                          Dates
                        </span>
                        <span className="font-medium text-foreground">
                          {formatDateRange(trip.departureDate, trip.returnDate)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5" />
                          Duration
                        </span>
                        <span className="font-medium text-foreground">
                          {trip.durationDays} {trip.durationDays === 1 ? "day" : "days"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5" />
                          Travellers
                        </span>
                        <span className="font-medium text-foreground">{trip.travellersCount}</span>
                      </div>
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <Wallet className="h-3.5 w-3.5" />
                          Budget / Est.
                        </span>
                        <span className="font-semibold text-foreground">
                          {formatCurrency(budget, trip.currency)} /{" "}
                          {formatCurrency(estTotal, trip.currency)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button className="flex-1" variant="outline" asChild>
                        <Link href={`/trips/${trip.id}`}>
                          Open Trip Workspace
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </Button>
                      <DeleteTripButton tripId={trip.id} tripTitle={trip.title} />
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
