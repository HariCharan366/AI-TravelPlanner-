import Link from "next/link";
import { BrandLogo } from "@/components/layout/brand-logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";

export function PublicNavbar({
  user,
}: {
  user?: { name: string; email: string } | null;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-card/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-6 sm:px-6 lg:px-8">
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
            Maps &amp; Planning
          </Link>
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <ThemeToggle />
          {user ? (
            <>
              <Button variant="ghost" size="sm" asChild className="hidden sm:inline-flex">
                <Link href="/trips">My Trips</Link>
              </Button>
              <Button size="sm" asChild className="px-2.5 sm:px-3">
                <Link href="/dashboard">Dashboard</Link>
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" asChild className="px-2 sm:px-3">
                <Link href="/login">Sign In</Link>
              </Button>
              <Button size="sm" asChild className="px-2.5 sm:px-3">
                <Link href="/register">Plan Free</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
