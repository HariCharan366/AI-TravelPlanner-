import { jsPDF } from "jspdf";
import {
  calculateDailyBudgetBreakdown,
  type BudgetSummary,
} from "@/lib/budget/calculator";
import type { PlacePhotoItem } from "@/lib/live/place-photos";
import {
  formatApproxDistanceLabel,
  getActivityProperties,
  getDestinationLifestyleGuide,
} from "@/lib/planner/guide-enrichment";
import { formatCurrency, formatDateRange } from "@/lib/utils";
import { CURATED_VENUE_DISCLAIMER_TEXT } from "@/lib/planner/dining-archetypes";
import type { TripWorkspaceData } from "@/components/trips/types";

/**
 * Normalizes non-WinAnsi Unicode glyphs (e.g., Indian Rupee sign `₹`, arrows `↔`/`→`,
 * em-dashes, smart quotes) into crisp printable ASCII so jsPDF built-in Helvetica never
 * emits garbled characters like `¹` or `!”` or miscalculates line wrap widths.
 */
export function toPdfSafeText(input: string | null | undefined): string {
  if (!input) return "";
  return input
    .replace(/\u20B9\s*/g, "INR ")
    .replace(/\u20AC\s*/g, "EUR ")
    .replace(/\u00A3\s*/g, "GBP ")
    .replace(/\u00A5\s*/g, "JPY ")
    .replace(/\u2194/g, "<->")
    .replace(/\u2192/g, "->")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/\u00B7/g, "|")
    .replace(/\u00B0/g, " deg")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x20-\x7E\n]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function formatPdfMoney(amount: number, currency: string): string {
  return toPdfSafeText(formatCurrency(amount, currency));
}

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
    lines.push(
      `Chosen Intercity Mode: ${trip.expectedTravelPlan.resolvedIntercityMode} (Requested: ${trip.expectedTravelPlan.requestedIntercityMode})`
    );
    lines.push(`Trip Window: ${trip.expectedTravelPlan.journeyWindow.summaryLine}`);
    lines.push(`Travel Options: ${trip.expectedTravelPlan.transportSummaryLine}`);
    if (trip.expectedTravelPlan.flightEstimate?.available) {
      lines.push(
        `Flight Est.: ${trip.expectedTravelPlan.flightEstimate.label} | ${trip.expectedTravelPlan.flightEstimate.rangeLabel} (${trip.expectedTravelPlan.flightEstimate.note})`
      );
    }
    lines.push(
      `Train Est.: ${trip.expectedTravelPlan.trainEstimate.rangeLabel} | Bus Est.: ${trip.expectedTravelPlan.busEstimate.rangeLabel}`
    );
    lines.push(trip.expectedTravelPlan.unavailableModesNote);
  }
  lines.push("");

  lines.push(
    "Note: All schedules, ticket amounts, distances, and meal budgets are planning estimates—verify live fares and opening hours before travel."
  );
  lines.push(CURATED_VENUE_DISCLAIMER_TEXT);

  return lines.join("\n");
}

export function buildTripItineraryPdfDoc(params: {
  trip: TripWorkspaceData;
  budgetSummary: BudgetSummary;
  placePhotos?: PlacePhotoItem[];
}): { doc: jsPDF; filename: string; pageCount: number } {
  const { trip, budgetSummary, placePhotos = [] } = params;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  // Slightly conservative wrap width prevents PDF viewer font substitution overflow on bold lines
  const contentWidth = pageWidth - margin * 2;
  const wrapSafeMargin = 5;
  let y = 14;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 16) {
      doc.addPage();
      y = 16;
    }
  };

  const splitSafe = (rawText: string, widthMm: number): string[] => {
    const clean = toPdfSafeText(rawText);
    if (!clean) return [];
    return doc.splitTextToSize(clean, Math.max(30, widthMm)) as string[];
  };

  const writeWrapped = (
    text: string,
    opts?: {
      fontSize?: number;
      bold?: boolean;
      color?: [number, number, number];
      indent?: number;
      lineHeight?: number;
      maxWidthOverride?: number;
    }
  ) => {
    const fontSize = opts?.fontSize ?? 9.5;
    const indent = opts?.indent ?? 0;
    const lineHeight = opts?.lineHeight ?? Math.max(4.2, fontSize * 0.44);
    doc.setFont("helvetica", opts?.bold ? "bold" : "normal");
    doc.setFontSize(fontSize);
    if (opts?.color) {
      doc.setTextColor(...opts.color);
    } else {
      doc.setTextColor(15, 23, 42);
    }
    const availableW = (opts?.maxWidthOverride ?? contentWidth) - indent - wrapSafeMargin;
    const lines = splitSafe(text, availableW);
    for (const line of lines) {
      ensureSpace(lineHeight + 2);
      doc.text(line, margin + indent, y);
      y += lineHeight;
    }
  };

  const writeSectionHeading = (title: string) => {
    y += 4;
    ensureSpace(14);
    doc.setFillColor(240, 253, 250);
    doc.setDrawColor(153, 246, 228);
    doc.roundedRect(margin, y - 4.5, contentWidth, 8, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(15, 118, 110);
    doc.text(toPdfSafeText(title), margin + 3, y + 0.8);
    y += 8.5;
  };

  // 1. Clean Top Header Banner (set font BEFORE splitSafe so line wrap widths are exact)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  const titleLines = splitSafe(trip.title, contentWidth - 10);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  const subTitleText = `TravelMate AI Smart Itinerary | ${trip.destinationName}${
    trip.originName ? ` (From ${trip.originName})` : ""
  }`;
  const subLines = splitSafe(subTitleText, contentWidth - 10);
  const bannerHeight = Math.max(28, 10 + titleLines.length * 6.5 + subLines.length * 4.5 + 4);

  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, pageWidth, bannerHeight, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(255, 255, 255);
  let headerY = 11;
  for (const tl of titleLines) {
    doc.text(tl, margin, headerY);
    headerY += 6.5;
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(220, 252, 244);
  for (const sl of subLines) {
    doc.text(sl, margin, headerY);
    headerY += 4.5;
  }

  y = bannerHeight + 7;

  // 2. Trip Metadata Card
  const metaText = `Dates: ${formatDateRange(trip.departureDate, trip.returnDate)} (${
    trip.durationDays
  } days)  |  Travellers: ${trip.travellersCount}  |  Style: ${trip.travelStyle}`;
  writeWrapped(metaText, { fontSize: 9.5, bold: true });
  if (trip.interests.length > 0) {
    writeWrapped(`Interests: ${trip.interests.join(", ")}`, {
      fontSize: 9,
      color: [71, 85, 105],
    });
  }
  if (trip.overviewDescription) {
    y += 1.5;
    writeWrapped(trip.overviewDescription, { fontSize: 9, color: [51, 65, 85] });
  }

  // 3. Real Photos of Mentioned Places (from Wikipedia/Wikimedia when available)
  if (placePhotos.length > 0) {
    writeSectionHeading("Visual Highlights: Mentioned Places");
    const colGap = 6;
    const cardW = (contentWidth - colGap) / 2;
    const photoFrameW = cardW - 4;
    const photoH = 38;
    const cardH = photoH + 14;

    for (let i = 0; i < placePhotos.length; i += 2) {
      ensureSpace(cardH + 4);
      const rowPhotos = [placePhotos[i], placePhotos[i + 1]].filter(Boolean) as PlacePhotoItem[];
      rowPhotos.forEach((photo, colIdx) => {
        const cardX = margin + colIdx * (cardW + colGap);
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(cardX, y, cardW, cardH, 2, 2, "FD");
        doc.setFillColor(241, 245, 249);
        doc.rect(cardX + 2, y + 2, photoFrameW, photoH, "F");

        try {
          let drawW = photoFrameW;
          let drawH = photoH;
          let drawX = cardX + 2;
          let drawY = y + 2;
          if (typeof doc.getImageProperties === "function") {
            const props = doc.getImageProperties(photo.dataUrl);
            if (props && props.width > 0 && props.height > 0) {
              const scale = Math.min(photoFrameW / props.width, photoH / props.height);
              drawW = props.width * scale;
              drawH = props.height * scale;
              drawX = cardX + 2 + (photoFrameW - drawW) / 2;
              drawY = y + 2 + (photoH - drawH) / 2;
            }
          }
          doc.addImage(
            photo.dataUrl,
            photo.imageFormat,
            drawX,
            drawY,
            drawW,
            drawH,
            undefined,
            "FAST"
          );
        } catch {
          // Graceful no-op if a malformed thumbnail slips through
        }

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        const capLines = splitSafe(photo.title, cardW - 6);
        doc.text(capLines[0] ?? "", cardX + 3, y + photoH + 6.5);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.2);
        doc.setTextColor(100, 116, 139);
        const attrLines = splitSafe(photo.caption || photo.attribution, cardW - 6);
        doc.text(attrLines[0] ?? "Wikimedia Commons", cardX + 3, y + photoH + 10.8);
      });
      y += cardH + 4;
    }
  }

  // 4. Budget Summary Boxes & Clean 7-Category Table
  writeSectionHeading("Budget Summary & 7-Category Breakdown (Estimates)");
  ensureSpace(18);
  const kpis = [
    {
      label: "Target Budget",
      value: formatPdfMoney(budgetSummary.totalBudget, budgetSummary.currency),
    },
    {
      label: "Estimated Total",
      value: formatPdfMoney(budgetSummary.estimatedTotalCost, budgetSummary.currency),
    },
    {
      label: budgetSummary.isOverBudget ? "Est. Overrun" : "Est. Remaining",
      value: formatPdfMoney(
        budgetSummary.isOverBudget
          ? budgetSummary.overBudgetAmount
          : budgetSummary.remainingBudget,
        budgetSummary.currency
      ),
    },
    {
      label: "Per Traveller",
      value: formatPdfMoney(budgetSummary.perPersonEstimatedCost, budgetSummary.currency),
    },
  ];
  const kpiGap = 3;
  const kpiW = (contentWidth - kpiGap * 3) / 4;
  kpis.forEach((kpi, idx) => {
    const x = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, y, kpiW, 14, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(toPdfSafeText(kpi.label), x + 2.5, y + 4.8);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    const valLine = splitSafe(kpi.value, kpiW - 4)[0] ?? kpi.value;
    doc.text(valLine, x + 2.5, y + 10.5);
  });
  y += 19;

  writeWrapped(
    budgetSummary.isOverBudget
      ? `Budget Status: Over estimate by ${formatPdfMoney(
          budgetSummary.overBudgetAmount,
          budgetSummary.currency
        )}`
      : `Budget Status: ${budgetSummary.budgetStatusLabel} (${formatPdfMoney(
          budgetSummary.remainingBudget,
          budgetSummary.currency
        )} remaining)`,
    {
      fontSize: 9,
      bold: true,
      color: budgetSummary.isOverBudget ? [180, 83, 9] : [4, 120, 87],
    }
  );
  y += 2;

  // Structured Table Header
  ensureSpace(12);
  const colCatW = 36;
  const colAmtW = 30;
  const colNoteW = contentWidth - colCatW - colAmtW;
  doc.setFillColor(15, 118, 110);
  doc.rect(margin, y, contentWidth, 6.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(255, 255, 255);
  doc.text("Category", margin + 2, y + 4.4);
  doc.text("Estimate", margin + colCatW + 2, y + 4.4);
  doc.text("Planning Basis / Notes", margin + colCatW + colAmtW + 2, y + 4.4);
  y += 6.5;

  budgetSummary.categories.forEach((cat, idx) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    const catLines = splitSafe(cat.label, colCatW - 4);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    const noteLines = splitSafe(cat.notes || "Planning baseline estimate", colNoteW - 6);
    const lineCount = Math.max(catLines.length, noteLines.length, 1);
    const rowH = Math.max(7.5, lineCount * 3.8 + 3.2);
    ensureSpace(rowH + 2);

    if (idx % 2 === 0) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, rowH, "F");
    }
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowH, margin + contentWidth, y + rowH);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    catLines.forEach((cl, lineIdx) => {
      doc.text(cl, margin + 2, y + 4.4 + lineIdx * 3.8);
    });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.text(
      formatPdfMoney(cat.effectiveAmount, budgetSummary.currency),
      margin + colCatW + 2,
      y + 4.4
    );

    doc.setTextColor(71, 85, 105);
    doc.setFontSize(8);
    noteLines.forEach((nl, lineIdx) => {
      doc.text(nl, margin + colCatW + colAmtW + 2, y + 4.4 + lineIdx * 3.8);
    });
    y += rowH;
  });

  const dailyBreakdown = calculateDailyBudgetBreakdown({
    budgetSummary,
    days: trip.days,
  });

  // 5. Day-by-Day Itinerary Schedule Cards
  writeSectionHeading("Day-by-Day Itinerary Schedule");

  for (const day of trip.days) {
    const dayEst = dailyBreakdown.find((d) => d.dayNumber === day.dayNumber);
    y += 2;
    ensureSpace(18);

    const cleanDayTitle = day.title.replace(/^Day\s+\d+\s*:\s*/i, "").trim() || day.title;
    const dayHeaderStr = `Day ${day.dayNumber} (${day.date}): ${cleanDayTitle}${
      dayEst ? ` | Est. Day Spend: ${formatPdfMoney(dayEst.estimatedDayTotal, budgetSummary.currency)}` : ""
    }`;
    writeWrapped(dayHeaderStr, {
      fontSize: 10,
      bold: true,
      color: [15, 118, 110],
    });
    if (day.summary) {
      writeWrapped(day.summary, { fontSize: 8.5, color: [71, 85, 105], indent: 2 });
    }
    y += 1.5;

    for (const act of day.activities) {
      const distLabel = formatApproxDistanceLabel(act.travelDistanceMeters);
      const stopProps = getActivityProperties({
        googlePlaceId: act.googlePlaceId,
        category: act.category,
        title: act.title,
      });

      const titleStr = `${act.startTime}-${act.endTime} [${act.period}]  ${act.title}  (${
        act.estimatedCost > 0
          ? formatPdfMoney(act.estimatedCost, budgetSummary.currency)
          : "Free"
      })`;
      const metaLine = `Type: ${stopProps.subCategory} | Best: ${stopProps.bestTime} | Pace: ${stopProps.walkingLevel}${
        distLabel ? ` | Move: ${distLabel.replace(" straight-line", "")}` : ""
      }`;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      const tLines = splitSafe(titleStr, contentWidth - 10);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
      const mLines = splitSafe(metaLine, contentWidth - 10);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      const dLines = act.description ? splitSafe(act.description, contentWidth - 10) : [];

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      const nLines = act.userNotes ? splitSafe(`Personal Note: ${act.userNotes}`, contentWidth - 10) : [];

      const boxH =
        4 +
        tLines.length * 4.1 +
        mLines.length * 3.6 +
        dLines.length * 3.8 +
        nLines.length * 3.8 +
        2.5;
      ensureSpace(boxH + 3);

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(margin + 1, y, contentWidth - 2, boxH, 1.5, 1.5, "FD");

      let cy = y + 4.5;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      for (const l of tLines) {
        doc.text(l, margin + 4, cy);
        cy += 4.1;
      }

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
      doc.setTextColor(15, 118, 110);
      for (const l of mLines) {
        doc.text(l, margin + 4, cy);
        cy += 3.6;
      }

      if (dLines.length > 0) {
        doc.setFontSize(8.2);
        doc.setTextColor(71, 85, 105);
        for (const l of dLines) {
          doc.text(l, margin + 4, cy);
          cy += 3.8;
        }
      }

      if (nLines.length > 0) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(180, 83, 9);
        for (const l of nLines) {
          doc.text(l, margin + 4, cy);
          cy += 3.8;
        }
      }

      y += boxH + 2;
    }

    if (day.practicalTip) {
      writeWrapped(`Day ${day.dayNumber} Tip: ${day.practicalTip}`, {
        fontSize: 8.2,
        color: [71, 85, 105],
        indent: 2,
        lineHeight: 3.6,
      });
      y += 1;
    }
  }

  const guide =
    trip.lifestyleGuide ??
    getDestinationLifestyleGuide({
      destinationId: trip.destinationPlaceId,
      destinationName: trip.destinationName,
    });

  // 6. Stays, Regional Food & Transit Calculations
  writeSectionHeading("Low-Cost Lodge Zones, Food & Transport Guide");
  for (const zone of guide.stayZones) {
    writeWrapped(
      `- ${zone.zoneName} (${zone.priceRangeLabel}): ${zone.livingQualityNote} Transit: ${zone.transitAccess}`,
      { fontSize: 8.3, indent: 2, lineHeight: 3.55 }
    );
    y += 0.5;
  }
  writeWrapped(`- Famous Regional Dishes: ${guide.famousDishes.join(", ")}`, {
    fontSize: 8.3,
    indent: 2,
    lineHeight: 3.55,
  });
  writeWrapped(
    `- Reasonable Food Areas (${guide.reasonableFoodArea}): ${guide.reasonableFoodNote}`,
    { fontSize: 8.3, indent: 2, lineHeight: 3.55 }
  );
  writeWrapped(`- Local Transit Summary: ${guide.localTransitSummary}`, {
    fontSize: 8.3,
    indent: 2,
    lineHeight: 3.55,
  });

  if (trip.expectedTravelPlan) {
    writeWrapped(
      `- Intercity Mode: ${trip.expectedTravelPlan.resolvedIntercityMode} (Requested: ${trip.expectedTravelPlan.requestedIntercityMode}) - Estimated fares & durations only, not live pricing.`,
      {
        fontSize: 8.3,
        indent: 2,
        lineHeight: 3.55,
      }
    );
    writeWrapped(`- Trip Duration Fit: ${trip.expectedTravelPlan.journeyWindow.summaryLine}`, {
      fontSize: 8.3,
      indent: 2,
      lineHeight: 3.55,
    });
    if (trip.expectedTravelPlan.flightEstimate?.available) {
      const fl = trip.expectedTravelPlan.flightEstimate;
      writeWrapped(
        `- ${fl.label}: ${fl.rangeLabel} (~${((fl.doorToDoorMinutes ?? 0) / 60).toFixed(1).replace(/\.0$/, "")}h door-to-door) - ${fl.note}`,
        { fontSize: 8.3, indent: 2, lineHeight: 3.55 }
      );
    }
    writeWrapped(
      `- ${trip.expectedTravelPlan.trainEstimate.label}: ${trip.expectedTravelPlan.trainEstimate.rangeLabel} - ${trip.expectedTravelPlan.trainEstimate.note}`,
      { fontSize: 8.3, indent: 2, lineHeight: 3.55 }
    );
    writeWrapped(
      `- ${trip.expectedTravelPlan.busEstimate.label}: ${trip.expectedTravelPlan.busEstimate.rangeLabel} - ${trip.expectedTravelPlan.busEstimate.note}`,
      { fontSize: 8.3, indent: 2, lineHeight: 3.55 }
    );
    writeWrapped(`- Local Modes Check: ${trip.expectedTravelPlan.unavailableModesNote}`, {
      fontSize: 8.3,
      indent: 2,
      lineHeight: 3.55,
    });
  }

  // 7. Practical Tips & Personal Notes
  if (trip.practicalTips.length > 0 || trip.notes.length > 0) {
    writeSectionHeading("Important Travel Information & Saved Notes");
    for (const tip of trip.practicalTips) {
      writeWrapped(`- ${tip}`, { fontSize: 8.3, indent: 2, lineHeight: 3.55 });
    }
    if (trip.notes.length > 0) {
      y += 1.5;
      ensureSpace(16);
      writeWrapped("Personal Saved Notes:", { fontSize: 8.8, bold: true });
      for (const note of trip.notes) {
        writeWrapped(`- ${note.title}: ${note.content}`, {
          fontSize: 8.3,
          indent: 2,
          lineHeight: 3.55,
        });
      }
    }
  }

  y += 3;
  ensureSpace(22);
  writeWrapped(`Disclaimer: ${budgetSummary.disclaimer} ${CURATED_VENUE_DISCLAIMER_TEXT}`, {
    fontSize: 7.8,
    color: [100, 116, 139],
  });

  // Add consistent page numbers on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text("TravelMate AI - Free AI Trip Planner", margin, pageHeight - 7);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin - 20, pageHeight - 7);
  }

  const slug =
    trip.destinationName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "trip";
  const filename = `TravelMate-AI-${slug}-${trip.durationDays}d.pdf`;
  return { doc, filename, pageCount: totalPages };
}

export function exportTripItineraryPdf(params: {
  trip: TripWorkspaceData;
  budgetSummary: BudgetSummary;
  placePhotos?: PlacePhotoItem[];
}): { filename: string } {
  const { doc, filename } = buildTripItineraryPdfDoc(params);
  doc.save(filename);
  return { filename };
}
