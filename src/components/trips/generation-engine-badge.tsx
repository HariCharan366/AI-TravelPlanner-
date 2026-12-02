import { AlertCircle, Cpu, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  formatGenerationEngineLabel,
  type TripGenerationSummary,
} from "@/lib/ai/engine-label";

/**
 * Displays which engine/model produced the saved itinerary from persisted TripGenerationMetadata,
 * along with an understandable fallback reason and expandable sanitized diagnostics when fallback occurred.
 */
export function GenerationEngineBadge({
  metadata,
  showFallbackDetails = false,
}: {
  metadata?: TripGenerationSummary | null;
  showFallbackDetails?: boolean;
}) {
  const formatted = formatGenerationEngineLabel(metadata);

  if (!formatted) {
    return (
      <Badge
        variant="outline"
        data-testid="generation-engine-badge"
        title="No TripGenerationMetadata row recorded for this itinerary."
      >
        <Cpu className="h-3 w-3" />
        Engine telemetry unavailable
      </Badge>
    );
  }

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <Badge
        variant={formatted.isAi ? "verified" : "secondary"}
        data-testid="generation-engine-badge"
        title={formatted.detail}
        className="max-w-full whitespace-normal text-left break-words"
      >
        {formatted.isAi ? (
          <Sparkles className="h-3 w-3 shrink-0" />
        ) : (
          <Cpu className="h-3 w-3 shrink-0" />
        )}
        {formatted.label}
      </Badge>

      {showFallbackDetails && formatted.fallbackUsed && formatted.fallbackExplanation ? (
        <details
          data-testid="generation-fallback-diagnostics"
          className="max-w-full rounded-md border border-border bg-secondary/40 px-2.5 py-1.5 text-[11px] text-muted-foreground"
        >
          <summary className="flex cursor-pointer items-center gap-1 font-medium text-foreground">
            <AlertCircle className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
            {formatted.fallbackExplanation}
          </summary>
          <p className="mt-1 break-words font-mono text-[10px] leading-relaxed">
            {formatted.detail}
          </p>
        </details>
      ) : null}
    </div>
  );
}
