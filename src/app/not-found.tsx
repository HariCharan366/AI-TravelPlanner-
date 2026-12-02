import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center">
      <div className="relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-[#0d1e38] shadow-sm">
        <Image
          src="/images/logo-mark.png"
          alt="TravelMate AI Logo"
          width={96}
          height={96}
          sizes="96px"
          className="h-full w-full object-cover object-center"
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
