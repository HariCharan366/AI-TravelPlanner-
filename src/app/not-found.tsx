import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center">
      <div className="relative h-14 w-14 overflow-hidden rounded-full ring-1 ring-amber-500/50 shadow-sm">
        <Image
          src="/images/Logo.png"
          alt="TravelMate AI Logo"
          fill
          sizes="56px"
          className="object-cover object-center"
        />
      </div>
      <h1 className="mt-4 text-2xl font-bold tracking-tight text-foreground">
        Page or trip not found
      </h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        The page or itinerary you requested does not exist or you do not have permission to view
        it.
      </p>
      <div className="mt-6 flex gap-3">
        <Button asChild>
          <Link href="/dashboard">Go to Dashboard</Link>
        </Button>
        <Button variant="outline" asChild>
          <Link href="/">Return Home</Link>
        </Button>
      </div>
    </div>
  );
}
