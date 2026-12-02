import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Compass,
  Download,
  DollarSign,
  Navigation,
  RefreshCw,
  ShieldCheck,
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
    title: "Choose or discover your destination",
    description:
      "Search curated destination guides, type any city worldwide, or request instant free destination recommendations ranked by your budget, days, travellers, and interests.",
  },
  {
    step: "02",
    title: "Generate transparent day-wise plans",
    description:
      "Our internal planning engine organizes non-overlapping morning, afternoon, and evening activities, regional food categories, and a 7-category budget breakdown without fabricating venues.",
  },
  {
    step: "03",
    title: "Navigate, edit, export PDF, and save",
    description:
      "Open stops directly in standard Google Maps for live directions, customize expenses, export a full PDF itinerary, share plans, and keep trips saved permanently.",
  },
];

const FEATURE_HIGHLIGHTS = [
  {
    icon: ShieldCheck,
    title: "100% Free & Honest Data",
    description:
      "No paid APIs, subscriptions, or paywalls. Curated landmarks are separated clearly from general suggestions, and live hours or menus are verified directly in Google Maps.",
  },
  {
    icon: CalendarDays,
    title: "Balanced Day-Wise Schedules",
    description:
      "Every day includes structured morning, afternoon, and evening blocks with non-overlapping times, meal category guidance, and zero duplicate attractions.",
  },
  {
    icon: DollarSign,
    title: "7-Category Budget Calculator",
    description:
      "Calculates Accommodation, Transportation, Food, Attractions, Activities, Shopping, and Miscellaneous estimates—plus daily budgets, per-person totals, and overrun alerts.",
  },
  {
    icon: Navigation,
    title: "Free Google Maps Links",
    description:
      "Launch standard Google Maps search and turn-by-turn directions from your starting location or previous stop with zero API key requirements.",
  },
  {
    icon: RefreshCw,
    title: "Single-Day Refresh & Full Editing",
    description:
      "Add custom stops, reorder activities, save personal notes, or preview an alternative single day while keeping all other days intact.",
  },
  {
    icon: Download,
    title: "Free PDF Export & Sharing",
    description:
      "Download a clean multi-section PDF itinerary—including daily schedules and budget breakdowns—or share via browser Share / copy summary.",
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
                100% Free Forever · No Subscriptions or Paid API Keys
              </Badge>

              <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-5xl lg:leading-[1.12]">
                Plan realistic trips with free smart recommendations, transparent budgets, and Maps links.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                TravelMate AI combines curated static destination guides, a complete 7-category
                budget calculator, standard Google Maps directions links, and free PDF exports—so
                every traveller gets every feature with zero paywalls.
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
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                  All features free to everyone
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                  7-category budget calculator
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                  Instant PDF export &amp; DB save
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
                      Complete Free Workspace
                    </p>
                    <p className="text-sm font-medium text-foreground">
                      Day-by-day schedule + Google Maps Links + PDF Export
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
              How TravelMate AI builds transparent, free itineraries
            </h2>
            <p className="mt-3 text-base text-muted-foreground">
              Instead of guessing prices or fabricating restaurant names from an opaque external API,
              TravelMate AI pairs curated public landmark data with clear planning estimates and
              direct Google Maps navigation links.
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
              <h2 className="text-3xl font-bold tracking-tight text-foreground">
                Sample generated itinerary: Kyoto, Japan (2-Day Preview)
              </h2>
              <p className="text-base text-muted-foreground">
                Explore how TravelMate AI structures daily periods, non-overlapping times, and
                external Google Maps search and directions links without requiring paid APIs.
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
                Ready to plan your next trip completely free?
              </h2>
              <p className="text-base text-slate-300">
                Create a free account to discover matching destinations, customize schedules and
                7-category budgets, export PDFs, and save trips across sessions.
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
