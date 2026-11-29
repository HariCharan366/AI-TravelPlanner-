import Link from "next/link";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Button } from "@/components/ui/button";

export function PublicNavbar({
  user,
}: {
  user?: { name: string; email: string } | null;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-card/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-6 lg:px-8">
        <BrandLogo href="/" />

        <nav aria-label="Primary navigation" className="hidden items-center gap-7 md:flex">
          <Link
            href="/#how-it-works"
            className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            How it works
          </Link>
          <Link
            href="/#features"
            className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Features
          </Link>
          <Link
            href="/#sample-itinerary"
            className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Sample Itinerary
          </Link>
          <Link
            href="/#map-preview"
            className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Map Experience
          </Link>
        </nav>

        <div className="flex items-center gap-3">
          {user ? (
            <>
              <Button variant="ghost" asChild>
                <Link href="/trips">My Trips</Link>
              </Button>
              <Button asChild>
                <Link href="/dashboard">Open Dashboard</Link>
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" asChild>
                <Link href="/login">Sign In</Link>
              </Button>
              <Button asChild>
                <Link href="/register">Plan a Trip</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
