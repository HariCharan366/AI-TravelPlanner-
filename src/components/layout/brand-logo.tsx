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
        "inline-flex items-center gap-3 rounded-md font-semibold tracking-tight text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      <span className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#0d1e38] shadow-sm">
        <Image
          src="/images/logo-mark.png"
          alt="TravelMate AI Logo"
          width={96}
          height={96}
          sizes="(max-width: 768px) 88px, 128px"
          priority
          className="h-full w-full object-cover object-center"
        />
      </span>
      <span className="flex flex-col justify-center leading-tight">
        <span className="text-base font-bold tracking-tight text-foreground">TravelMate AI</span>
        <span className="text-[11px] font-medium text-muted-foreground">
          Free Smart Trip Planner
        </span>
      </span>
    </Link>
  );
}
