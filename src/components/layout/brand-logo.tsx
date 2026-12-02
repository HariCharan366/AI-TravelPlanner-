import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

export function BrandLogo({
  href = "/",
  className,
}: {
  href?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-2.5 rounded-md font-semibold tracking-tight text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full ring-1 ring-amber-500/50 shadow-xs">
        <Image
          src="/images/Logo.png"
          alt="TravelMate AI Logo"
          fill
          sizes="36px"
          priority
          className="object-cover object-center"
        />
      </span>
      <span className="flex flex-col leading-none">
        <span className="text-base font-bold tracking-tight text-foreground">TravelMate AI</span>
        <span className="text-[11px] font-medium text-muted-foreground">
          Free Smart Trip Planner
        </span>
      </span>
    </Link>
  );
}
