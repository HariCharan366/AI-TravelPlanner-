import type { TripWorkspaceData } from "@/components/trips/types";
import { CURATED_VENUE_DISCLAIMER_TEXT } from "@/lib/planner/dining-archetypes";

function escapeIcsText(input: string): string {
  return input
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function toIcsUtcDateTime(dateIso: string, hhmm: string): string {
  // Format YYYYMMDDTHHMMSS (floating local travel schedule time, standard for itineraries)
  const cleanDate = dateIso.replace(/-/g, "");
  const [h = "09", m = "00"] = hhmm.split(":");
  return `${cleanDate}T${h.padStart(2, "0")}${m.padStart(2, "0")}00`;
}

/**
 * Generates an RFC 5545 .ics calendar string for all scheduled trip activities.
 * Works 100% locally with zero external API keys.
 */
export function buildTripIcsContent(trip: Pick<TripWorkspaceData, "id" | "title" | "destinationName" | "days">): string {
  const dtStamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TravelMate AI//Free AI Trip Planner//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(trip.title)}`,
  ];

  for (const day of trip.days) {
    for (const act of day.activities) {
      const uid = `${trip.id}-${day.dayNumber}-${act.id}@travelmate.free`;
      const summary = `[Day ${day.dayNumber}] ${act.title}`;
      const baseDesc = act.description
        ? `${act.description} (Est. ${act.estimatedCost > 0 ? act.estimatedCost : "Free"})`
        : `Scheduled ${act.period.toLowerCase()} stop`;
      const desc = `${baseDesc} — ${CURATED_VENUE_DISCLAIMER_TEXT}`;

      lines.push(
        "BEGIN:VEVENT",
        `UID:${uid}`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART:${toIcsUtcDateTime(day.date, act.startTime)}`,
        `DTEND:${toIcsUtcDateTime(day.date, act.endTime)}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        `LOCATION:${escapeIcsText(`${act.title}, ${trip.destinationName}`)}`,
        `DESCRIPTION:${escapeIcsText(desc)}`,
        "END:VEVENT"
      );
    }
  }

  lines.push("END:VCALENDAR", "");
  return lines.join("\r\n");
}

export function downloadTripIcs(trip: Pick<TripWorkspaceData, "id" | "title" | "destinationName" | "days">): {
  filename: string;
} {
  const content = buildTripIcsContent(trip);
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const slug =
    trip.destinationName
      .split(",")[0]
      ?.toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "trip";
  const filename = `travelmate-${slug}-itinerary.ics`;

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);

  return { filename };
}
