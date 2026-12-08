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
        "inline-flex min-w-0 shrink-0 items-center gap-2 rounded-md font-semibold tracking-tight text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-3",
        className
      )}
    >
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#0d1e38] shadow-sm sm:h-11 sm:w-11">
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
      <span className="flex min-w-0 flex-col justify-center leading-tight">
        <span className="whitespace-nowrap text-sm font-bold tracking-tight text-foreground sm:text-base">
          TravelMate AI
        </span>
        <span className="whitespace-nowrap text-[10px] font-medium text-muted-foreground sm:text-[11px]">
          Free AI Trip Planner
        </span>
      </span>
    </Link>
  );
}
