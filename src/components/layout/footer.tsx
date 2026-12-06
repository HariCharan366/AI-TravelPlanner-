import Link from "next/link";
import { BrandLogo } from "@/components/layout/brand-logo";

export function Footer() {
  return (
    <footer className="border-t border-border bg-card">
      <div className="mx-auto max-w-7xl px-6 py-12 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
          <div className="space-y-3 md:col-span-2">
            <BrandLogo />
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
              TravelMate AI generates day-by-day itineraries using a multi-step free AI pipeline with
              budget validation, live weather, currency conversion, interactive route maps, budget
              charts, PDF and .ics exports, and an automatic built-in fallback planner.
            </p>
            <p className="text-xs text-muted-foreground">
              Costs shown in itineraries are planning estimates rather than guaranteed live prices.
              Verify opening hours, live transit routes, and booking fares externally before travel.
            </p>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
              Platform
            </h4>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>
                <Link href="/#how-it-works" className="hover:text-foreground">
                  How It Works
                </Link>
              </li>
              <li>
                <Link href="/#sample-itinerary" className="hover:text-foreground">
                  Sample Itinerary
                </Link>
              </li>
              <li>
                <Link href="/trips/new" className="hover:text-foreground">
                  Create a Trip
                </Link>
              </li>
              <li>
                <Link href="/dashboard" className="hover:text-foreground">
                  Dashboard
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
              Account
            </h4>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>
                <Link href="/login" className="hover:text-foreground">
                  Sign In
                </Link>
              </li>
              <li>
                <Link href="/register" className="hover:text-foreground">
                  Create Account
                </Link>
              </li>
              <li>
                <Link href="/forgot-password" className="hover:text-foreground">
                  Reset Password
                </Link>
              </li>
              <li>
                <Link href="/trips" className="hover:text-foreground">
                  My Saved Trips
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-4 border-t border-border pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center">
          <p>&copy; {new Date().getFullYear()} TravelMate AI. Free AI travel planning platform. Try it for free.</p>
          <p>Multi-Provider Free AI · Live Open-Meteo &amp; ECB FX · Interactive Route Maps</p>
        </div>
      </div>
    </footer>
  );
}
