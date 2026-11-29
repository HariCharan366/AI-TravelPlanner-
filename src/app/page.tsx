import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Compass,
  DollarSign,
  Map as MapIcon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { PublicNavbar } from "@/components/layout/public-navbar";
import { Footer } from "@/components/layout/footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { InteractiveLandingPreview } from "@/components/landing/interactive-landing-preview";

export const dynamic = "force-dynamic";

const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Define your trip parameters",
    description:
      "Search a verified destination, choose departure and return dates, enter your traveller count, set your total budget and currency, and pick your interests.",
  },
  {
    step: "02",
    title: "Ground in real-world places",
    description:
      "Before AI schedules anything, our backend queries Google Places API for real attractions, restaurants, addresses, opening hours, and route travel times.",
  },
  {
    step: "03",
    title: "Review, edit, map, and save",
    description:
      "Inspect your itinerary alongside interactive Google Maps, adjust category expense estimates, regenerate individual days, and save permanently to your account.",
  },
];

const FEATURE_HIGHLIGHTS = [
  {
    icon: ShieldCheck,
    title: "Verified Place Grounding",
    description:
      "Attractions and restaurants are tied to retrieved Google Place IDs. Any unverified suggestion is explicitly labeled rather than disguised as fact.",
  },
  {
    icon: CalendarDays,
    title: "Realistic Day Pacing",
    description:
      "Schedules organize morning, afternoon, and evening blocks with non-overlapping times, meal breaks, and route-aware transitions.",
  },
  {
    icon: DollarSign,
    title: "Transparent Budget Breakdown",
    description:
      "View category estimates across lodging, food, transit, activities, shopping, and buffer—edit any estimate and catch over-budget plans immediately.",
  },
  {
    icon: MapIcon,
    title: "Interactive Google Maps",
    description:
      "Filter markers by day, inspect verified place details, open directions in Google Maps, and fall back cleanly to list mode if maps cannot load.",
  },
  {
    icon: RefreshCw,
    title: "Single-Day Regeneration",
    description:
      "Preview and apply an alternative plan for a single day without losing edits you made on the rest of your itinerary.",
  },
  {
    icon: Sparkles,
    title: "Read-Only AI Travel Assistant",
    description:
      "Ask questions about pacing, restaurant alternatives, or packing using your saved trip as context without unsolicited edits.",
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
                Built for Real-World Trip Planning
              </Badge>

              <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl lg:leading-[1.12]">
                Plan realistic trips backed by real places, transparent budgets, and interactive maps.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                TravelMate AI combines structured AI itinerary planning with Google Places location
                data so you can build day-by-day travel schedules, track category spending, edit
                every stop, and keep your trips saved across sessions.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button size="lg" asChild>
                  <Link href={user ? "/trips/new" : "/register"}>
                    {user ? "Create a New Trip" : "Start Planning Free"}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <Link href="#sample-itinerary">View Sample Itinerary</Link>
                </Button>
                {!user ? (
                  <Button size="lg" variant="ghost" asChild>
                    <Link href="/login">Sign In</Link>
                  </Button>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                  Real Google Place IDs
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                  Editable budget estimates
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                  Saved in PostgreSQL
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-2xl border border-border bg-slate-100 shadow-lg">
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
                      Structured Workspace
                    </p>
                    <p className="text-sm font-medium text-foreground">
                      Day-by-day schedule + Map Pins + Budget Controls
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
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
              How TravelMate AI builds trustworthy itineraries
            </h2>
            <p className="mt-3 text-base text-muted-foreground">
              Instead of asking an AI model to invent restaurant names or coordinates from memory,
              TravelMate AI retrieves real place candidates first and validates every scheduled output.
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
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
                Built for desktop planning depth without sacrificing clarity
              </h2>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {FEATURE_HIGHLIGHTS.map((feature) => {
                const Icon = feature.icon;
                return (
                  <Card key={feature.title} className="border-border bg-background/50">
                    <CardHeader>
                      <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Icon className="h-5 w-5" />
                      </div>
                      <CardTitle className="text-base">{feature.title}</CardTitle>
                      <CardDescription className="leading-relaxed">
                        {feature.description}
                      </CardDescription>
                    </CardHeader>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* Sample Itinerary & Map Preview */}
        <section id="sample-itinerary" className="mx-auto max-w-7xl px-6 py-16 lg:px-8 lg:py-20">
          <div className="mb-10 grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-7">
              <Badge variant="outline">Illustrative Example</Badge>
              <h2 className="text-3xl font-bold tracking-tight text-slate-900">
                Sample generated itinerary: Kyoto, Japan (2-Day Preview)
              </h2>
              <p className="text-base text-muted-foreground">
                Explore how TravelMate AI structures daily periods, walking transitions, and map
                locations. Live trips generated inside your account fetch real-time Google Places
                details, opening hours, and route estimates.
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
          </div>
        </section>

        {/* Benefits & CTA */}
        <section className="border-t border-border bg-slate-900 text-white">
          <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 px-6 py-16 lg:flex-row lg:items-center lg:px-8">
            <div className="max-w-2xl space-y-3">
              <h2 className="text-3xl font-bold tracking-tight">
                Ready to structure your next trip with verified clarity?
              </h2>
              <p className="text-base text-slate-300">
                Create a free account to generate, edit, map, and save personalized itineraries
                across your devices.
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
