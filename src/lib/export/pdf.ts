import { jsPDF } from "jspdf";
import {
  calculateDailyBudgetBreakdown,
  type BudgetSummary,
} from "@/lib/budget/calculator";
import {
  formatApproxDistanceLabel,
  getActivityProperties,
  getDestinationLifestyleGuide,
} from "@/lib/planner/guide-enrichment";
import { formatCurrency, formatDateRange } from "@/lib/utils";
import type { TripWorkspaceData } from "@/components/trips/types";

export function buildTripShareText(params: {
  trip: TripWorkspaceData;
  budgetSummary: BudgetSummary;
}): string {
  const { trip, budgetSummary } = params;
  const guide =
    trip.lifestyleGuide ??
    getDestinationLifestyleGuide({
      destinationId: trip.destinationPlaceId,
      destinationName: trip.destinationName,
    });
  const lines: string[] = [
    `${trip.title} — ${trip.destinationName}`,
    `Dates: ${formatDateRange(trip.departureDate, trip.returnDate)} (${trip.durationDays} days)`,
    `Travellers: ${trip.travellersCount} · Style: ${trip.travelStyle}`,
    `Target Budget: ${formatCurrency(budgetSummary.totalBudget, budgetSummary.currency)}`,
    `Estimated Total Cost: ${formatCurrency(budgetSummary.estimatedTotalCost, budgetSummary.currency)} (${budgetSummary.budgetStatusLabel})`,
    `Estimated Cost Per Traveller: ${formatCurrency(budgetSummary.perPersonEstimatedCost, budgetSummary.currency)}`,
    "",
  ];

  for (const day of trip.days) {
    lines.push(`Day ${day.dayNumber} (${day.date}): ${day.title}`);
    for (const act of day.activities) {
      const distLabel = formatApproxDistanceLabel(act.travelDistanceMeters);
      lines.push(
        `  • ${act.startTime}-${act.endTime} [${act.period}] ${act.title} (~${formatCurrency(act.estimatedCost, budgetSummary.currency)})${distLabel ? ` [${distLabel}]` : ""}`
      );
    }
    lines.push("");
  }

  lines.push(`Clean Budget Lodge Zones: ${guide.stayZones.map((z) => z.zoneName).join("; ")}`);
  lines.push(`Famous Local Food: ${guide.famousDishes.join(", ")}`);
  if (trip.expectedTravelPlan) {
    lines.push(`Trip Window: ${trip.expectedTravelPlan.journeyWindow.summaryLine}`);
    lines.push(`Travel Options: ${trip.expectedTravelPlan.transportSummaryLine}`);
    lines.push(
      `Train Est.: ${trip.expectedTravelPlan.trainEstimate.rangeLabel} | Bus Est.: ${trip.expectedTravelPlan.busEstimate.rangeLabel}`
    );
    lines.push(trip.expectedTravelPlan.unavailableModesNote);
  }
  lines.push("");

  lines.push(
    "Note: All schedules, ticket amounts, distances, and meal budgets are planning estimates—verify live fares and opening hours before travel."
  );

  return lines.join("\n");
}

export function exportTripItineraryPdf(params: {
  trip: TripWorkspaceData;
  budgetSummary: BudgetSummary;
}): { filename: string } {
  const { trip, budgetSummary } = params;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const maxWidth = pageWidth - margin * 2;
  let y = 18;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 16) {
      doc.addPage();
      y = 18;
    }
  };

  const writeWrapped = (
    text: string,
    opts?: { fontSize?: number; bold?: boolean; color?: [number, number, number]; indent?: number; lineHeight?: number }
  ) => {
    const fontSize = opts?.fontSize ?? 10;
    const indent = opts?.indent ?? 0;
    const lineHeight = opts?.lineHeight ?? fontSize * 0.45;
    doc.setFont("helvetica", opts?.bold ? "bold" : "normal");
    doc.setFontSize(fontSize);
    if (opts?.color) {
      doc.setTextColor(...opts.color);
    } else {
      doc.setTextColor(15, 23, 42);
    }
    const wrapped = doc.splitTextToSize(text, maxWidth - indent) as string[];
    for (const line of wrapped) {
      ensureSpace(lineHeight + 2);
      doc.text(line, margin + indent, y);
      y += lineHeight;
    }
  };

  // Header Banner
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, pageWidth, 28, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text(trip.title, margin, 13);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(
    `TravelMate AI Free Itinerary · ${trip.destinationName}${trip.originName ? ` (From ${trip.originName})` : ""}`,
    margin,
    21
  );

  y = 36;
  writeWrapped(
    `Dates: ${formatDateRange(trip.departureDate, trip.returnDate)} (${trip.durationDays} days)  |  Travellers: ${trip.travellersCount}  |  Style: ${trip.travelStyle}`,
    { fontSize: 10, bold: true }
  );
  if (trip.interests.length > 0) {
    y += 1.5;
    writeWrapped(`Interests: ${trip.interests.join(", ")}`, {
      fontSize: 9.5,
      color: [71, 85, 105],
    });
  }
  if (trip.overviewDescription) {
    y += 2;
    writeWrapped(trip.overviewDescription, { fontSize: 9.5, color: [51, 65, 85] });
  }

  // Budget Breakdown Section
  y += 5;
  ensureSpace(25);
  writeWrapped("Budget Summary & Category Breakdown (Estimates Only)", {
    fontSize: 12,
    bold: true,
    color: [15, 118, 110],
  });
  y += 1.5;
  writeWrapped(
    `Target Budget: ${formatCurrency(budgetSummary.totalBudget, budgetSummary.currency)}  |  Estimated Total: ${formatCurrency(budgetSummary.estimatedTotalCost, budgetSummary.currency)}  |  Per Traveller: ${formatCurrency(budgetSummary.perPersonEstimatedCost, budgetSummary.currency)}`,
    { fontSize: 9.5, bold: true }
  );
  writeWrapped(
    budgetSummary.isOverBudget
      ? `Status: Over Budget Estimate by ${formatCurrency(budgetSummary.overBudgetAmount, budgetSummary.currency)}`
      : `Status: ${budgetSummary.budgetStatusLabel} (${formatCurrency(budgetSummary.remainingBudget, budgetSummary.currency)} estimated remaining)`,
    {
      fontSize: 9.5,
      color: budgetSummary.isOverBudget ? [180, 83, 9] : [4, 120, 87],
    }
  );
  y += 2;

  for (const cat of budgetSummary.categories) {
    writeWrapped(
      `• ${cat.label}: ${formatCurrency(cat.effectiveAmount, budgetSummary.currency)}${cat.notes ? ` — ${cat.notes}` : ""}`,
      { fontSize: 9, indent: 2 }
    );
    y += 0.5;
  }

  const dailyBreakdown = calculateDailyBudgetBreakdown({
    budgetSummary,
    days: trip.days,
  });

  // Daily Itinerary Schedule
  y += 4;
  ensureSpace(20);
  writeWrapped("Day-by-Day Itinerary Schedule", {
    fontSize: 12,
    bold: true,
    color: [15, 118, 110],
  });

  for (const day of trip.days) {
    const dayEst = dailyBreakdown.find((d) => d.dayNumber === day.dayNumber);
    y += 3;
    ensureSpace(20);
    writeWrapped(
      `Day ${day.dayNumber} (${day.date}): ${day.title}${dayEst ? ` — Est. Daily Spend: ${formatCurrency(dayEst.estimatedDayTotal, budgetSummary.currency)}` : ""}`,
      { fontSize: 10.5, bold: true }
    );
    if (day.summary) {
      writeWrapped(day.summary, { fontSize: 9, color: [71, 85, 105], indent: 2 });
    }
    for (const act of day.activities) {
      const distLabel = formatApproxDistanceLabel(act.travelDistanceMeters);
      const stopProps = getActivityProperties({
        googlePlaceId: act.googlePlaceId,
        category: act.category,
        title: act.title,
      });
      writeWrapped(
        `${act.startTime}-${act.endTime} [${act.period}] ${act.title} (~${formatCurrency(act.estimatedCost, budgetSummary.currency)})`,
        { fontSize: 9.5, bold: true, indent: 3 }
      );
      writeWrapped(
        `Category: ${stopProps.subCategory} · Best Time: ${stopProps.bestTime} · Pace: ${stopProps.walkingLevel}${distLabel ? ` · Prev stop distance: ${distLabel}` : ""}`,
        { fontSize: 8, color: [100, 116, 139], indent: 5 }
      );
      if (act.description) {
        writeWrapped(act.description, { fontSize: 8.5, color: [71, 85, 105], indent: 5 });
      }
      if (act.userNotes) {
        writeWrapped(`Note: ${act.userNotes}`, { fontSize: 8.5, color: [15, 118, 110], indent: 5 });
      }
      y += 0.8;
    }
    if (day.practicalTip) {
      writeWrapped(`Tip: ${day.practicalTip}`, { fontSize: 8.5, color: [71, 85, 105], indent: 2 });
    }
  }

  const guide =
    trip.lifestyleGuide ??
    getDestinationLifestyleGuide({
      destinationId: trip.destinationPlaceId,
      destinationName: trip.destinationName,
    });

  // Low-Cost Lodge Zones & Famous Food Guide
  y += 4;
  ensureSpace(22);
  writeWrapped("Low-Cost Lodge Zones & Famous Regional Food Guide", {
    fontSize: 12,
    bold: true,
    color: [15, 118, 110],
  });
  for (const zone of guide.stayZones) {
    writeWrapped(`• ${zone.zoneName} (${zone.priceRangeLabel}): ${zone.livingQualityNote} Transit: ${zone.transitAccess}`, {
      fontSize: 8.5,
      indent: 2,
    });
    y += 0.5;
  }
  writeWrapped(`• Famous Dishes: ${guide.famousDishes.join(", ")}`, {
    fontSize: 8.5,
    indent: 2,
  });
  writeWrapped(`• Reasonable Food Areas (${guide.reasonableFoodArea}): ${guide.reasonableFoodNote}`, {
    fontSize: 8.5,
    indent: 2,
  });
  writeWrapped(`• Local Transit: ${guide.localTransitSummary}`, {
    fontSize: 8.5,
    indent: 2,
  });
  if (trip.expectedTravelPlan) {
    writeWrapped(`• Trip Window Fit: ${trip.expectedTravelPlan.journeyWindow.summaryLine}`, {
      fontSize: 8.5,
      indent: 2,
    });
    writeWrapped(
      `• Train (${trip.expectedTravelPlan.trainEstimate.label}): ${trip.expectedTravelPlan.trainEstimate.rangeLabel} — ${trip.expectedTravelPlan.trainEstimate.note}`,
      { fontSize: 8.5, indent: 2 }
    );
    writeWrapped(
      `• Bus (${trip.expectedTravelPlan.busEstimate.label}): ${trip.expectedTravelPlan.busEstimate.rangeLabel} — ${trip.expectedTravelPlan.busEstimate.note}`,
      { fontSize: 8.5, indent: 2 }
    );
    writeWrapped(`• Available Modes at Place: ${trip.expectedTravelPlan.unavailableModesNote}`, {
      fontSize: 8.5,
      indent: 2,
    });
  }

  // Important Travel Info & Notes
  if (trip.practicalTips.length > 0 || trip.notes.length > 0) {
    y += 4;
    ensureSpace(20);
    writeWrapped("Important Travel Information & Tips", {
      fontSize: 12,
      bold: true,
      color: [15, 118, 110],
    });
    for (const tip of trip.practicalTips) {
      writeWrapped(`• ${tip}`, { fontSize: 9, indent: 2 });
    }
    if (trip.notes.length > 0) {
      y += 2;
      writeWrapped("Personal Saved Notes:", { fontSize: 9.5, bold: true });
      for (const note of trip.notes) {
        writeWrapped(`• ${note.title}: ${note.content}`, { fontSize: 9, indent: 2 });
      }
    }
  }

  y += 3;
  ensureSpace(14);
  writeWrapped(`Disclaimer: ${budgetSummary.disclaimer}`, {
    fontSize: 8,
    color: [100, 116, 139],
  });

  const slug = trip.destinationName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "trip";
  const filename = `TravelMate-AI-${slug}-${trip.durationDays}d.pdf`;
  doc.save(filename);
  return { filename };
}
