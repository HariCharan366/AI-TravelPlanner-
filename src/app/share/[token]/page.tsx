import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, ExternalLink, MapPin, ShieldCheck, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { calculateBudgetSummary } from "@/lib/budget/calculator";
import { buildGoogleMapsSearchUrl } from "@/lib/maps/links";
import { prisma } from "@/lib/prisma";
import { formatCurrency, formatDateRange } from "@/lib/utils";
import { VenueDisclaimer } from "@/components/trips/venue-disclaimer";

export const dynamic = "force-dynamic";

export default async function PublicSharedTripPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const trip = await prisma.trip.findUnique({
    where: { shareToken: token },
    select: {
      id: true,
      title: true,
      destinationName: true,
      originName: true,
      departureDate: true,
      returnDate: true,
      durationDays: true,
      travellersCount: true,
      totalBudget: true,
      currency: true,
      travelStyle: true,
      intercityTransportMode: true,
      overviewDescription: true,
      practicalTips: true,
      excludedExpenses: true,
      shareEnabled: true,
      days: {
        orderBy: { dayNumber: "asc" },
        select: {
          id: true,
          dayNumber: true,
          date: true,
          title: true,
          summary: true,
          practicalTip: true,
          activities: {
            orderBy: { orderIndex: "asc" },
            select: {
              id: true,
              period: true,
              category: true,
              title: true,
              description: true,
              startTime: true,
              endTime: true,
              estimatedCost: true,
            },
          },
        },
      },
      expenses: {
        select: {
          category: true,
          estimatedAmount: true,
          userEditedAmount: true,
          isUserOverride: true,
          notes: true,
        },
      },
    },
  });

  if (!trip || !trip.shareEnabled) {
    notFound();
  }

  const budgetSummary = calculateBudgetSummary({
    totalBudget: Number(trip.totalBudget),
    travellersCount: trip.travellersCount,
    currency: trip.currency,
    excludedExpenses: trip.excludedExpenses,
    expenses: trip.expenses.map((e) => ({
      category: e.category,
      estimatedAmount: Number(e.estimatedAmount),
      userEditedAmount: e.userEditedAmount !== null ? Number(e.userEditedAmount) : null,
      isUserOverride: e.isUserOverride,
      notes: e.notes,
    })),
  });

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5 font-semibold text-foreground">
            <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#0d1e38] shadow-xs">
              <Image
                src="/images/logo-mark.png"
                alt="TravelMate AI Logo"
                width={72}
                height={72}
                sizes="72px"
                className="h-full w-full object-cover object-center"
              />
            </span>
            <span>TravelMate AI · Shared Read-Only Itinerary</span>
          </div>
          <Button size="sm" asChild>
            <Link href="/register">Plan Your Own Free Trip</Link>
          </Button>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>
            Public read-only view shared via revocable token. Personal notes and account details
            remain private.
          </span>
        </div>

        <Card>
          <CardHeader className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <MapPin className="h-4 w-4 text-primary" />
                <span className="font-medium text-foreground">{trip.destinationName}</span>
                {trip.originName ? <span>· From {trip.originName}</span> : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {trip.originName ? (
                  <Badge variant="secondary">Travel: {trip.intercityTransportMode}</Badge>
                ) : null}
                <Badge variant="outline">{trip.travelStyle}</Badge>
              </div>
            </div>
            <CardTitle className="text-2xl sm:text-3xl">{trip.title}</CardTitle>
            {trip.overviewDescription ? (
              <CardDescription className="text-sm leading-relaxed">
                {trip.overviewDescription}
              </CardDescription>
            ) : null}
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-border p-3 text-xs">
              <p className="flex items-center gap-1 text-muted-foreground">
                <CalendarDays className="h-3.5 w-3.5" />
                Dates ({trip.durationDays}d)
              </p>
              <p className="mt-1 font-semibold text-foreground">
                {formatDateRange(trip.departureDate, trip.returnDate)}
              </p>
            </div>
            <div className="rounded-lg border border-border p-3 text-xs">
              <p className="flex items-center gap-1 text-muted-foreground">
                <Users className="h-3.5 w-3.5" />
                Travellers
              </p>
              <p className="mt-1 font-semibold text-foreground">{trip.travellersCount}</p>
            </div>
            <div className="rounded-lg border border-border p-3 text-xs">
              <p className="text-muted-foreground">Target Budget</p>
              <p className="mt-1 font-semibold text-foreground">
                {formatCurrency(budgetSummary.totalBudget, budgetSummary.currency)}
              </p>
            </div>
            <div className="rounded-lg border border-border p-3 text-xs">
              <p className="text-muted-foreground">Estimated Total</p>
              <p className="mt-1 font-semibold text-primary">
                {formatCurrency(budgetSummary.estimatedTotalCost, budgetSummary.currency)}
              </p>
            </div>
          </CardContent>
        </Card>

        <section className="space-y-4">
          <h2 className="text-xl font-bold text-foreground">Day-by-Day Schedule</h2>
          {trip.days.map((day) => (
            <Card key={day.id}>
              <CardHeader className="pb-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Day {day.dayNumber} · {day.date.toISOString().slice(0, 10)}
                </p>
                <CardTitle className="text-lg">{day.title}</CardTitle>
                {day.summary ? <CardDescription>{day.summary}</CardDescription> : null}
              </CardHeader>
              <CardContent className="space-y-2.5">
                {day.activities.map((act) => (
                  <div
                    key={act.id}
                    className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-secondary/20 p-3 sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-primary">
                        {act.startTime}–{act.endTime} · {act.period} · {act.category}
                      </p>
                      <p className="font-semibold text-foreground">{act.title}</p>
                      {act.description ? (
                        <p className="text-xs text-muted-foreground">{act.description}</p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="text-xs font-semibold text-foreground">
                        {Number(act.estimatedCost) > 0
                          ? formatCurrency(Number(act.estimatedCost), trip.currency)
                          : "Free"}
                      </span>
                      <Button size="sm" variant="outline" className="h-7 text-xs" asChild>
                        <a
                          href={buildGoogleMapsSearchUrl(`${act.title} ${trip.destinationName}`)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Maps
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
          <VenueDisclaimer />
        </section>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">7-Category Budget Summary</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {budgetSummary.categories.map((cat) => (
              <div
                key={cat.category}
                className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm"
              >
                <span className="text-muted-foreground">{cat.label}</span>
                <span className="font-semibold text-foreground">
                  {formatCurrency(cat.effectiveAmount, budgetSummary.currency)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
