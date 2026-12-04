import { Info } from "lucide-react";
import { CURATED_VENUE_DISCLAIMER_TEXT } from "@/lib/planner/dining-archetypes";
import { cn } from "@/lib/utils";

export { CURATED_VENUE_DISCLAIMER_TEXT };

export function VenueDisclaimer({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      role="note"
      data-testid="venue-disclaimer"
      className={cn(
        "flex items-start gap-2 rounded-lg border border-border/80 bg-muted/40 text-muted-foreground",
        compact ? "px-3 py-2 text-[11px] leading-snug" : "px-3.5 py-2.5 text-xs leading-relaxed",
        className
      )}
    >
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/80" aria-hidden="true" />
      <span>{CURATED_VENUE_DISCLAIMER_TEXT}</span>
    </div>
  );
}
