import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Compass,
} from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { PublicNavbar } from "@/components/layout/public-navbar";
import { Footer } from "@/components/layout/footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { InteractiveLandingPreview } from "@/components/landing/interactive-landing-preview";
import { VenueDisclaimer } from "@/components/trips/venue-disclaimer";

export const dynamic = "force-dynamic";

const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Choose or discover your destination",
    description:
      "Type any city worldwide, pick a curated destination guide, or request budget-matched destination recommendations ranked by days, travellers, and interests.",
  },
  {
    step: "02",
    title: "Run the budget-checked AI pipeline",
    description:
      "A 4-stage pipeline (Researcher, Builder, Optimizer, and Critic) builds non-overlapping morning, afternoon, and evening schedules across Gemini, Groq, OpenRouter, or Cloudflare—automatically falling back to our built-in planner if AI is unavailable.",
  },
  {
    step: "03",
    title: "Explore route maps, customize, and export",
    description:
      "Check live Open-Meteo weather, inspect numbered stops on the interactive Leaflet map, edit 7-category budgets or currency conversions, preview AI advisor diffs, and export PDF or .ics calendars.",
  },
];

const FEATURE_HIGHLIGHTS = [
  {
    iconSrc: "/images/features/ai-shield.jpg",
    title: "Multi-Provider Free AI + Built-In Fallback",
    description:
      "Orchestrates free Gemini, Groq, OpenRouter, and Cloudflare models with schema retries, Critic budget checks, and a deterministic built-in planner that works even when AI is offline.",
  },
  {
    iconSrc: "/images/features/schedule-calendar.jpg",
    title: "Balanced Day-Wise Schedules",
    description:
      "Every day includes structured morning, afternoon, and evening blocks with non-overlapping times, regional meal guidance, and zero duplicate attractions.",
  },
  {
    iconSrc: "/images/features/budget-charts.jpg",
    title: "7-Category Budget Charts & Live FX",
    description:
      "Tracks Accommodation, Local Transport, Food, Attractions, Activities, Shopping, and Miscellaneous costs with Recharts visuals, daily caps, overrun alerts, and ECB currency conversion.",
  },
  {
    iconSrc: "/images/features/route-map.jpg",
    title: "Interactive Route Maps & Google Links",
    description:
      "View numbered day-by-day route pins on an interactive OpenStreetMap Leaflet canvas alongside one-click Google Maps search and directions links with zero map fees.",
  },
  {
    iconSrc: "/images/features/weather-advisor.jpg",
    title: "Live Weather & Grounded Diff Advisor",
    description:
      "Reads Open-Meteo forecasts or seasonal archives for pacing tips, streams grounded Q&A suggestions with preview diffs, and supports single-day refresh or manual stop editing.",
  },
  {
    iconSrc: "/images/features/pdf-share.jpg",
    title: "Free PDF, .ics Calendar & Share Links",
    description:
      "Download a multi-section PDF itinerary or RFC 5545 .ics calendar file, or enable a revocable public read-only link for co-travellers.",
  },
];

export default async function HomePage() {
  const user = await getCurrentUser();

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <PublicNavbar user={user} />

      <main id="main-content" className="flex-1">
        {/* Hero Section */}
        <section className="border-b border-border bg-card">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-6 py-16 lg:grid-cols-12 lg:px-8 lg:py-20">
            <div className="space-y-6 lg:col-span-6">
              <Badge variant="outline" className="px-3 py-1 text-xs font-medium">
                <Compass className="mr-1 h-3.5 w-3.5 text-primary" />
                Free AI Trip Planner · Live Weather · Interactive Maps · Try for free
              </Badge>

              <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-5xl lg:leading-[1.12]">
                Plan budget-validated AI itineraries with live weather, currency rates, and route maps.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                TravelMate AI generates day-by-day itineraries with a multi-step AI pipeline that
                validates every plan against your budget. It adds live weather, currency conversion,
                an interactive route map, budget charts, and PDF or calendar export, all built on
                free services. If AI is unavailable, a built-in planner keeps working.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button size="lg" asChild>
                  <Link href={user ? "/trips/new" : "/register"}>
                    {user ? "Create a New Trip" : "Start Planning Free"}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <Link href="#sample-itinerary">View Example Itinerary</Link>
                </Button>
                {!user ? (
                  <Button size="lg" variant="ghost" asChild>
                    <Link href="/login">Sign In</Link>
                  </Button>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                  Multi-provider AI + built-in fallback
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                  Live weather, FX &amp; budget charts
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                  Route maps, PDF &amp; .ics export
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-2xl border border-border bg-slate-100 dark:bg-slate-900 shadow-lg">
                <div className="relative aspect-[16/10] w-full">
                  <Image
                    src="/images/hero-destination.jpg"
                    alt="Terraced coastal town overlooking clear sea at golden hour"
                    fill
                    priority
                    sizes="(max-width: 1024px) 100vw, 50vw"
                    className="object-cover"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border bg-card px-5 py-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                      Budget-Validated AI Workspace
                    </p>
                    <p className="text-sm font-medium text-foreground">
                      Multi-step AI + Live Weather &amp; Route Map + PDF &amp; .ics Export
                    </p>
                  </div>
                  <Button size="sm" variant="outline" asChild>
                    <Link href={user ? "/dashboard" : "/register"}>Open Planner</Link>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="mx-auto max-w-7xl px-6 py-16 lg:px-8 lg:py-20">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              Workflow
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-foreground">
              How TravelMate AI builds validated itineraries on free tiers
            </h2>
            <p className="mt-3 text-base text-muted-foreground">
              Every trip passes through a 4-stage AI generation and budget-verification loop backed
              by live Open-Meteo weather, Frankfurter exchange rates, OpenStreetMap routing, and a
              deterministic built-in fallback planner.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
            {HOW_IT_WORKS.map((item) => (
              <Card key={item.step} className="bg-card">
                <CardHeader>
                  <span className="text-xs font-bold tracking-widest text-primary">
                    STEP {item.step}
                  </span>
                  <CardTitle className="mt-1">{item.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Feature Highlights */}
        <section id="features" className="border-y border-border bg-card">
          <div className="mx-auto max-w-7xl px-6 py-16 lg:px-8 lg:py-20">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                Capabilities
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-foreground">
                Built for desktop planning depth and responsive mobile browsing
              </h2>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {FEATURE_HIGHLIGHTS.map((feature) => (
                <Card key={feature.title} className="border-border bg-background/50">
                  <CardHeader>
                    <div className="flex items-center gap-3.5">
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[#0d1e38] shadow-sm ring-1 ring-border/70">
                        <Image
                          src={feature.iconSrc}
                          alt=""
                          aria-hidden="true"
                          width={96}
                          height={96}
                          sizes="56px"
                          className="h-full w-full object-cover object-center"
                        />
                      </div>
                      <CardTitle className="text-base leading-snug">{feature.title}</CardTitle>
                    </div>
                    <CardDescription className="pt-2 leading-relaxed">
                      {feature.description}
                    </CardDescription>
                  </CardHeader>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Sample Itinerary & Map Preview */}
        <section id="sample-itinerary" className="mx-auto max-w-7xl px-6 py-16 lg:px-8 lg:py-20">
          <div className="mb-10 grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-7">
              <Badge variant="outline">Example Itinerary (Preview)</Badge>
              <h2 className="text-3xl font-bold tracking-tight text-foreground">
                Example itinerary: Kyoto, Japan (2-Day Preview)
              </h2>
              <p className="text-base text-muted-foreground">
                Explore an example of how TravelMate AI organizes daily periods, non-overlapping
                schedules, and external Maps links before opening your live workspace with weather,
                route maps, budget charts, and AI customization.
              </p>
            </div>
            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
                <div className="relative aspect-[16/9] w-full">
                  <Image
                    src="/images/kyoto-sample.jpg"
                    alt="Historic wooden street in Kyoto during soft morning light"
                    fill
                    sizes="(max-width: 1024px) 100vw, 40vw"
                    className="object-cover"
                  />
                </div>
              </div>
            </div>
          </div>

          <div id="map-preview">
            <InteractiveLandingPreview />
            <VenueDisclaimer compact className="mt-4" />
          </div>
        </section>

        {/* Benefits & CTA */}
        <section className="border-t border-border bg-slate-900 text-white">
          <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 px-6 py-16 lg:flex-row lg:items-center lg:px-8">
            <div className="max-w-2xl space-y-3">
              <h2 className="text-3xl font-bold tracking-tight">
                Ready to plan your next trip with free AI and live travel tools?
              </h2>
              <p className="text-base text-slate-300">
                Create a free account to generate budget-validated itineraries, view live weather and
                interactive route maps, customize 7-category charts, and export PDF or .ics files.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button size="lg" asChild>
                <Link href={user ? "/trips/new" : "/register"}>
                  {user ? "Create Trip Now" : "Create Free Account"}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button
                size="lg"
                variant="outline"
                className="border-slate-700 bg-transparent text-white hover:bg-slate-800 hover:text-white"
                asChild
              >
                <Link href="/login">Sign In</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
