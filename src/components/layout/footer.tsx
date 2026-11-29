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
              TravelMate AI pairs AI itinerary design with Google Places location data and
              transparent budget estimates to help you build realistic, editable travel plans.
            </p>
            <p className="text-xs text-muted-foreground">
              Costs shown in itineraries are estimates unless confirmed directly with providers.
              Location details and maps rely on Google Maps Platform services when configured.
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
          <p>&copy; {new Date().getFullYear()} TravelMate AI. Desktop-first travel planning web application.</p>
          <p>Powered by OpenAI &amp; Google Maps Platform</p>
        </div>
      </div>
    </footer>
  );
}
