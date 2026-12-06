import { z } from "zod";
import { calculateDurationDays, parseIsoDateOnly, SUPPORTED_CURRENCIES } from "@/lib/utils";

export const TRAVEL_INTERESTS = [
  "Nature",
  "Adventure",
  "History",
  "Culture",
  "Food",
  "Shopping",
  "Beaches",
  "Relaxation",
  "Photography",
  "Nightlife",
  "Architecture",
  "Religious or heritage sites",
] as const;

export const TRAVEL_STYLES = ["BUDGET", "MODERATE", "LUXURY"] as const;
export const INTERCITY_TRANSPORT_MODES = ["AUTO", "TRAIN", "BUS", "FLIGHT"] as const;

export const EXPENSE_CATEGORIES = [
  "ACCOMMODATION",
  "LOCAL_TRANSPORT",
  "FOOD",
  "ATTRACTIONS",
  "ACTIVITIES",
  "SHOPPING",
  "MISCELLANEOUS",
] as const;

export const ACTIVITY_PERIODS = ["MORNING", "AFTERNOON", "EVENING"] as const;
export const ACTIVITY_CATEGORIES = [
  "ATTRACTION",
  "RESTAURANT",
  "LODGING",
  "TRANSPORT",
  "OTHER",
] as const;

export const ACTIVITY_SOURCE_TYPES = [
  "CURATED_GUIDE",
  "GOOGLE_PLACE",
  "UNVERIFIED_SUGGESTION",
  "USER_CUSTOM",
] as const;

const currencyCodes = SUPPORTED_CURRENCIES.map((c) => c.code) as [string, ...string[]];

export const createTripSchema = z
  .object({
    destinationName: z
      .string()
      .trim()
      .min(2, "Please enter or select a valid destination (at least 2 characters).")
      .max(200, "Destination name is too long."),
    destinationPlaceId: z
      .string()
      .trim()
      .max(255)
      .optional()
      .default(""),
    originName: z.string().trim().max(200).optional().or(z.literal("")),
    originPlaceId: z.string().trim().max(255).optional().or(z.literal("")),
    intercityTransportMode: z.enum(INTERCITY_TRANSPORT_MODES).default("AUTO"),
    departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid departure date."),
    returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid return date."),
    travellersCount: z.coerce
      .number()
      .int("Travellers must be a whole number.")
      .min(1, "At least 1 traveller is required.")
      .max(20, "Maximum 20 travellers per trip."),
    totalBudget: z.coerce
      .number()
      .positive("Budget must be greater than zero.")
      .max(50_000_000, "Budget exceeds supported limit."),
    currency: z.enum(currencyCodes).default("INR"),
    travelStyle: z.enum(TRAVEL_STYLES).default("MODERATE"),
    interests: z
      .array(z.enum(TRAVEL_INTERESTS))
      .min(1, "Select at least one travel interest.")
      .max(12),
    additionalPreferences: z
      .string()
      .trim()
      .max(1000, "Additional preferences must be 1000 characters or fewer.")
      .optional()
      .default(""),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .superRefine((data, ctx) => {
    try {
      const start = parseIsoDateOnly(data.departureDate);
      const end = parseIsoDateOnly(data.returnDate);
      const days = calculateDurationDays(start, end);
      if (days > 21) {
        ctx.addIssue({
          code: "custom",
          path: ["returnDate"],
          message: "Trips currently support up to 21 days for detailed scheduling.",
        });
      }
    } catch (err) {
      ctx.addIssue({
        code: "custom",
        path: ["returnDate"],
        message: err instanceof Error ? err.message : "Invalid travel dates.",
      });
    }
  });

export const destinationRecommendSchema = z.object({
  totalBudget: z.coerce.number().positive("Enter a budget greater than zero.").max(50_000_000),
  currency: z.enum(currencyCodes).default("INR"),
  durationDays: z.coerce.number().int().min(1).max(21).default(3),
  travellersCount: z.coerce.number().int().min(1).max(20).default(2),
  travelStyle: z.enum(TRAVEL_STYLES).default("MODERATE"),
  interests: z.array(z.enum(TRAVEL_INTERESTS)).max(12).default(["Culture"]),
  additionalPreferences: z.string().trim().max(500).optional().default(""),
});

export const updateTripMetadataSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    travellersCount: z.coerce.number().int().min(1).max(20).optional(),
    totalBudget: z.coerce.number().positive().max(50_000_000).optional(),
    travelStyle: z.enum(TRAVEL_STYLES).optional(),
    intercityTransportMode: z.enum(INTERCITY_TRANSPORT_MODES).optional(),
    additionalPreferences: z.string().trim().max(1000).optional(),
    status: z.enum(["DRAFT", "GENERATED", "SAVED", "ARCHIVED"]).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "Provide at least one field to update.",
  });

export const activityInputSchema = z.object({
  dayId: z.string().trim().min(1),
  period: z.enum(ACTIVITY_PERIODS),
  category: z.enum(ACTIVITY_CATEGORIES),
  title: z.string().trim().min(2, "Activity title is required.").max(180),
  description: z.string().trim().max(800).optional().default(""),
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM format (e.g., 09:30)."),
  endTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM format (e.g., 11:30)."),
  durationMinutes: z.coerce.number().int().min(10).max(720),
  estimatedCost: z.coerce.number().min(0).max(5_000_000).default(0),
  costBasis: z.string().trim().max(240).optional().default(""),
  googlePlaceId: z.string().trim().max(255).optional().nullable(),
  cuisineType: z.string().trim().max(80).optional().nullable(),
  userNotes: z.string().trim().max(500).optional().nullable(),
});

export const activityPatchSchema = activityInputSchema.partial().omit({ dayId: true }).extend({
  dayId: z.string().trim().min(1).optional(),
  orderIndex: z.coerce.number().int().min(0).max(100).optional(),
});

export const reorderActivitiesSchema = z.object({
  dayId: z.string().trim().min(1),
  orderedActivityIds: z.array(z.string().trim().min(1)).min(1).max(50),
});

export const updateExpensesSchema = z.object({
  expenses: z
    .array(
      z.object({
        category: z.enum(EXPENSE_CATEGORIES),
        userEditedAmount: z.coerce.number().min(0).max(50_000_000),
        notes: z.string().trim().max(300).optional().nullable(),
      })
    )
    .min(1)
    .max(7),
});

export const regenerateDaySchema = z.object({
  mode: z.enum(["preview", "apply"]).default("preview"),
  focusNote: z.string().trim().max(400).optional().default(""),
  proposedDay: z
    .object({
      title: z.string().trim().min(2).max(180),
      summary: z.string().trim().max(600).optional().default(""),
      practicalTip: z.string().trim().max(400).optional().default(""),
      activities: z
        .array(
          z.object({
            period: z.enum(ACTIVITY_PERIODS),
            category: z.enum(ACTIVITY_CATEGORIES),
            title: z.string().trim().min(2).max(180),
            description: z.string().trim().max(800).optional().default(""),
            startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
            endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
            durationMinutes: z.number().int().min(10).max(720),
            estimatedCost: z.number().min(0).max(5_000_000),
            costBasis: z.string().trim().max(240).optional().default(""),
            travelMinutesFromPrev: z.number().int().min(0).max(600).nullable().optional(),
            travelDistanceMeters: z.number().int().min(0).max(500_000).nullable().optional(),
            googlePlaceId: z.string().trim().max(255).nullable().optional(),
            sourceType: z.enum(ACTIVITY_SOURCE_TYPES),
            isVerifiedPlace: z.boolean(),
            cuisineType: z.string().trim().max(80).nullable().optional(),
          })
        )
        .min(1)
        .max(15),
    })
    .optional(),
});

export const userPreferencesSchema = z.object({
  defaultCurrency: z.enum(currencyCodes).default("INR"),
  favouriteStyles: z.array(z.enum(TRAVEL_STYLES)).max(3).default([]),
  preferredCuisines: z.array(z.string().trim().min(1).max(60)).max(15).default([]),
  activityInterests: z.array(z.enum(TRAVEL_INTERESTS)).max(12).default([]),
  accessibilityNeeds: z.array(z.string().trim().min(1).max(100)).max(10).default([]),
  additionalNotes: z.string().trim().max(800).optional().default(""),
});

export const assistantQuestionSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, "Please enter a question about your trip.")
    .max(600, "Question must be 600 characters or fewer."),
  stream: z.boolean().optional(),
});

export const transitEstimateRequestSchema = z.object({
  originName: z.string().trim().min(2).max(160),
  originPlaceId: z.string().trim().max(255).optional().default(""),
  destinationName: z.string().trim().min(2).max(160),
  destinationPlaceId: z.string().trim().max(255).optional().default(""),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  travellersCount: z.number().int().min(1).max(20).optional().default(2),
  totalBudget: z.number().min(100).max(50_000_000).optional(),
  currency: z.enum(currencyCodes).optional().default("INR"),
  travelStyle: z.enum(TRAVEL_STYLES).optional().default("MODERATE"),
  intercityTransportMode: z.enum(INTERCITY_TRANSPORT_MODES).optional().default("AUTO"),
});

export const budgetEstimateRequestSchema = z
  .object({
    destinationId: z.string().trim().max(255).optional().default(""),
    destinationPlaceId: z.string().trim().max(255).optional().default(""),
    destinationName: z.string().trim().min(2, "Enter a destination name.").max(160),
    durationDays: z.number().int().min(1).max(30).optional(),
    departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    travellersCount: z.number().int().min(1).max(20),
    currency: z.enum(currencyCodes).optional().default("INR"),
    originName: z.string().trim().max(160).optional().default(""),
    intercityTransportMode: z.enum(INTERCITY_TRANSPORT_MODES).optional().default("AUTO"),
    enteredBudget: z.number().finite().positive().max(50_000_000).nullable().optional(),
    selectedStyle: z.enum(TRAVEL_STYLES).nullable().optional(),
    interests: z.array(z.string().trim().min(1).max(60)).max(12).optional().default([]),
  })
  .superRefine((val, ctx) => {
    const hasDates = Boolean(val.departureDate && val.returnDate);
    if (!val.durationDays && !hasDates) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide either durationDays or both departureDate and returnDate.",
        path: ["durationDays"],
      });
      return;
    }
    if (val.departureDate && val.returnDate) {
      try {
        const dep = parseIsoDateOnly(val.departureDate);
        const ret = parseIsoDateOnly(val.returnDate);
        const diff = calculateDurationDays(dep, ret);
        if (diff > 30) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Trip length cannot exceed 30 days.",
            path: ["returnDate"],
          });
        }
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : "Invalid travel dates.",
          path: ["returnDate"],
        });
      }
    }
  });

export type CreateTripInput = z.infer<typeof createTripSchema>;
export type DestinationRecommendInput = z.infer<typeof destinationRecommendSchema>;
export type TransitEstimateRequestInput = z.infer<typeof transitEstimateRequestSchema>;
export type BudgetEstimateRequestInput = z.infer<typeof budgetEstimateRequestSchema>;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type TravelStyle = (typeof TRAVEL_STYLES)[number];
export type IntercityTransportMode = (typeof INTERCITY_TRANSPORT_MODES)[number];
export type ActivityPeriod = (typeof ACTIVITY_PERIODS)[number];
export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];
export type ActivitySourceType = (typeof ACTIVITY_SOURCE_TYPES)[number];
