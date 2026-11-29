import { z } from "zod";
import type { VerifiedPlaceRecord } from "@/lib/google/places";
import { buildTripDateList } from "@/lib/utils";

export const aiActivitySchema = z.object({
  period: z.enum(["MORNING", "AFTERNOON", "EVENING"]),
  category: z.enum(["ATTRACTION", "RESTAURANT", "LODGING", "TRANSPORT", "OTHER"]),
  placeId: z.string().nullable(),
  title: z.string().min(2).max(180),
  description: z.string().min(4).max(600),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMinutes: z.number().int().min(15).max(480),
  estimatedCost: z.number().min(0).max(500000),
  costBasis: z.string().min(2).max(200),
  cuisineType: z.string().nullable(),
});

export const aiDaySchema = z.object({
  dayNumber: z.number().int().min(1).max(21),
  title: z.string().min(2).max(160),
  summary: z.string().min(4).max(500),
  practicalTip: z.string().min(2).max(320),
  activities: z.array(aiActivitySchema).min(2).max(10),
});

export const aiExpenseItemSchema = z.object({
  category: z.enum([
    "ACCOMMODATION",
    "FOOD",
    "LOCAL_TRANSPORT",
    "ACTIVITIES",
    "SHOPPING",
    "MISCELLANEOUS",
  ]),
  estimatedAmount: z.number().min(0).max(10_000_000),
  notes: z.string().min(2).max(240),
});

export const aiGeneratedTripSchema = z.object({
  tripTitle: z.string().min(3).max(160),
  overviewDescription: z.string().min(10).max(800),
  days: z.array(aiDaySchema).min(1).max(21),
  expenses: z.array(aiExpenseItemSchema).length(6),
  practicalTips: z.array(z.string().min(4).max(260)).min(2).max(8),
  excludedExpenses: z.array(z.string().min(4).max(220)).min(2).max(6),
});

export const aiRegeneratedDaySchema = z.object({
  day: aiDaySchema,
  warnings: z.array(z.string().max(240)),
});

export const aiAssistantResponseSchema = z.object({
  answer: z.string().min(5).max(2500),
  verifiedFactsReferenced: z.array(z.string().max(240)).max(8),
  estimatesOrSuggestions: z.array(z.string().max(240)).max(8),
  uncertainties: z.array(z.string().max(240)).max(6),
});

export type AiGeneratedTrip = z.infer<typeof aiGeneratedTripSchema>;
export type AiDay = z.infer<typeof aiDaySchema>;
export type AiActivity = z.infer<typeof aiActivitySchema>;
export type AiRegeneratedDay = z.infer<typeof aiRegeneratedDaySchema>;
export type AiAssistantResponse = z.infer<typeof aiAssistantResponseSchema>;

export interface GroundedActivity {
  orderIndex: number;
  period: AiActivity["period"];
  category: AiActivity["category"];
  title: string;
  description: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  estimatedCost: number;
  costBasis: string;
  googlePlaceId: string | null;
  sourceType: "GOOGLE_PLACE" | "UNVERIFIED_SUGGESTION";
  isVerifiedPlace: boolean;
  cuisineType: string | null;
  travelMinutesFromPrev: number | null;
  travelDistanceMeters: number | null;
}

export interface GroundedDay {
  dayNumber: number;
  date: Date;
  title: string;
  summary: string;
  practicalTip: string;
  activities: GroundedActivity[];
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 55, totalMinutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function groundAndValidateDay(params: {
  aiDay: AiDay;
  expectedDayNumber: number;
  date: Date;
  placesById: Record<string, VerifiedPlaceRecord>;
}): { day: GroundedDay; verifiedCount: number; unverifiedCount: number; warnings: string[] } {
  const warnings: string[] = [];
  let verifiedCount = 0;
  let unverifiedCount = 0;

  // Sort chronologically by startTime, then period order
  const periodRank = { MORNING: 0, AFTERNOON: 1, EVENING: 2 } as const;
  const sorted = [...params.aiDay.activities].sort((a, b) => {
    const diff = timeToMinutes(a.startTime) - timeToMinutes(b.startTime);
    if (diff !== 0) return diff;
    return periodRank[a.period] - periodRank[b.period];
  });

  const groundedActivities: GroundedActivity[] = [];
  let lastEndMinutes = -1;

  sorted.forEach((act, idx) => {
    let startMin = timeToMinutes(act.startTime);
    let endMin = timeToMinutes(act.endTime);

    if (endMin <= startMin) {
      endMin = Math.min(23 * 60 + 50, startMin + act.durationMinutes);
    }

    // Prevent overlapping scheduled times inside the same day
    if (lastEndMinutes >= 0 && startMin < lastEndMinutes + 10) {
      startMin = Math.min(23 * 60 + 30, lastEndMinutes + 15);
      endMin = Math.min(23 * 60 + 55, startMin + Math.max(20, act.durationMinutes));
      warnings.push(
        `Day ${params.expectedDayNumber}: adjusted "${act.title}" schedule to avoid time overlap.`
      );
    }

    lastEndMinutes = endMin;
    const durationMinutes = Math.max(15, endMin - startMin);

    const matchedPlace =
      act.placeId && params.placesById[act.placeId] ? params.placesById[act.placeId] : undefined;

    if (matchedPlace) {
      verifiedCount += 1;
      groundedActivities.push({
        orderIndex: idx,
        period: act.period,
        category: act.category,
        title: matchedPlace.name, // Enforce real retrieved Google Place name
        description: act.description,
        startTime: minutesToTime(startMin),
        endTime: minutesToTime(endMin),
        durationMinutes,
        estimatedCost: Math.max(0, Math.round(act.estimatedCost * 100) / 100),
        costBasis: act.costBasis,
        googlePlaceId: matchedPlace.placeId,
        sourceType: "GOOGLE_PLACE",
        isVerifiedPlace: true,
        cuisineType: act.cuisineType,
        travelMinutesFromPrev: null,
        travelDistanceMeters: null,
      });
    } else {
      unverifiedCount += 1;
      if (act.placeId) {
        warnings.push(
          `Day ${params.expectedDayNumber}: "${act.title}" referenced an unrecognized place ID and was marked unverified.`
        );
      }
      groundedActivities.push({
        orderIndex: idx,
        period: act.period,
        category: act.category,
        title: act.title,
        description: act.description,
        startTime: minutesToTime(startMin),
        endTime: minutesToTime(endMin),
        durationMinutes,
        estimatedCost: Math.max(0, Math.round(act.estimatedCost * 100) / 100),
        costBasis: act.costBasis,
        googlePlaceId: null,
        sourceType: "UNVERIFIED_SUGGESTION",
        isVerifiedPlace: false,
        cuisineType: act.cuisineType,
        travelMinutesFromPrev: null,
        travelDistanceMeters: null,
      });
    }
  });

  return {
    day: {
      dayNumber: params.expectedDayNumber,
      date: params.date,
      title: params.aiDay.title,
      summary: params.aiDay.summary,
      practicalTip: params.aiDay.practicalTip,
      activities: groundedActivities,
    },
    verifiedCount,
    unverifiedCount,
    warnings,
  };
}

export function validateAndGroundGeneratedTrip(params: {
  aiTrip: AiGeneratedTrip;
  departureDate: Date;
  durationDays: number;
  placesById: Record<string, VerifiedPlaceRecord>;
}): {
  tripTitle: string;
  overviewDescription: string;
  days: GroundedDay[];
  expenses: AiGeneratedTrip["expenses"];
  practicalTips: string[];
  excludedExpenses: string[];
  verifiedCount: number;
  unverifiedCount: number;
  warnings: string[];
} {
  const expectedDates = buildTripDateList(params.departureDate, params.durationDays);
  const aiDaysByNum = new Map<number, AiDay>();
  for (const d of params.aiTrip.days) {
    aiDaysByNum.set(d.dayNumber, d);
  }

  const warnings: string[] = [];
  const groundedDays: GroundedDay[] = [];
  let verifiedCount = 0;
  let unverifiedCount = 0;

  for (let i = 0; i < params.durationDays; i++) {
    const dayNum = i + 1;
    const date = expectedDates[i]!;
    const matchedDay = aiDaysByNum.get(dayNum);
    if (!matchedDay) {
      throw new Error(`AI itinerary omitted required Day ${dayNum}.`);
    }

    const res = groundAndValidateDay({
      aiDay: matchedDay,
      expectedDayNumber: dayNum,
      date,
      placesById: params.placesById,
    });

    groundedDays.push(res.day);
    verifiedCount += res.verifiedCount;
    unverifiedCount += res.unverifiedCount;
    warnings.push(...res.warnings);
  }

  // Ensure all 6 expense categories are normalized without duplicates
  const allCats: AiGeneratedTrip["expenses"][number]["category"][] = [
    "ACCOMMODATION",
    "FOOD",
    "LOCAL_TRANSPORT",
    "ACTIVITIES",
    "SHOPPING",
    "MISCELLANEOUS",
  ];
  const expMap = new Map(params.aiTrip.expenses.map((e) => [e.category, e]));
  const normalizedExpenses = allCats.map((cat) => {
    const item = expMap.get(cat);
    return (
      item ?? {
        category: cat,
        estimatedAmount: 0,
        notes: "No automatic estimate provided; adjust manually if needed.",
      }
    );
  });

  return {
    tripTitle: params.aiTrip.tripTitle,
    overviewDescription: params.aiTrip.overviewDescription,
    days: groundedDays,
    expenses: normalizedExpenses,
    practicalTips: params.aiTrip.practicalTips,
    excludedExpenses: params.aiTrip.excludedExpenses,
    verifiedCount,
    unverifiedCount,
    warnings,
  };
}
