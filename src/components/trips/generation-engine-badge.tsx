import { Cpu, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  formatGenerationEngineLabel,
  type TripGenerationSummary,
} from "@/lib/ai/engine-label";

/**
 * Displays which engine produced the saved itinerary directly from persisted TripGenerationMetadata.
 */
export function GenerationEngineBadge({
  metadata,
}: {
  metadata?: TripGenerationSummary | null;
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
    <Badge
      variant={formatted.isAi ? "verified" : "secondary"}
      data-testid="generation-engine-badge"
      title={formatted.detail}
    >
      {formatted.isAi ? (
        <Sparkles className="h-3 w-3" />
      ) : (
        <Cpu className="h-3 w-3" />
      )}
      {formatted.label}
    </Badge>
  );
}
