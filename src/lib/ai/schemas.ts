import { z } from "zod";
import {
  ACTIVITY_CATEGORIES,
  ACTIVITY_PERIODS,
  EXPENSE_CATEGORIES,
} from "@/lib/validation/trip";

export const aiResearcherOutputSchema = z.object({
  mustVisitThemes: z.array(z.string().min(2).max(120)).min(2).max(8),
  recommendedNeighborhoods: z.array(z.string().min(2).max(120)).min(1).max(5),
  localTransitNote: z.string().min(5).max(260),
  foodFocus: z.array(z.string().min(2).max(100)).min(1).max(6),
});

export type AiResearcherOutput = z.infer<typeof aiResearcherOutputSchema>;

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export const aiPlannedActivitySchema = z.object({
  period: z.enum(ACTIVITY_PERIODS),
  category: z.enum(ACTIVITY_CATEGORIES),
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().min(5).max(400),
  startTime: z.string().regex(HHMM_REGEX, "startTime must use HH:MM 24h format"),
  endTime: z.string().regex(HHMM_REGEX, "endTime must use HH:MM 24h format"),
  durationMinutes: z.number().int().min(15).max(360),
  estimatedCost: z.number().min(0).max(1_000_000),
  cuisineType: z.string().trim().max(80).nullable().optional(),
  reason: z.string().trim().min(4).max(220),
});

export const aiPlannedDaySchema = z.object({
  dayNumber: z.number().int().min(1).max(14),
  title: z.string().trim().min(3).max(120),
  summary: z.string().trim().min(8).max(320),
  practicalTip: z.string().trim().min(5).max(280),
  activities: z.array(aiPlannedActivitySchema).min(1).max(6),
});

export const aiExpenseAllocationSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES),
  estimatedAmount: z.number().min(0).max(10_000_000),
  notes: z.string().trim().min(3).max(280),
});

export const aiItineraryPlanSchema = z.object({
  title: z.string().trim().min(4).max(120),
  overviewDescription: z.string().trim().min(10).max(500),
  practicalTips: z.array(z.string().trim().min(5).max(260)).min(2).max(6),
  days: z.array(aiPlannedDaySchema).min(1).max(14),
  expenses: z.array(aiExpenseAllocationSchema).length(7),
});

export type AiItineraryPlan = z.infer<typeof aiItineraryPlanSchema>;

export const aiBudgetOptimizationSchema = z.object({
  expenses: z.array(aiExpenseAllocationSchema).length(7),
  budgetTip: z.string().trim().min(5).max(260),
});

export type AiBudgetOptimization = z.infer<typeof aiBudgetOptimizationSchema>;

export const aiAdvisorMutationOpSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("UPDATE_ACTIVITY"),
    activityId: z.string().min(3).max(64),
    dayNumber: z.number().int().min(1).max(14),
    previousTitle: z.string().min(1).max(140),
    newTitle: z.string().trim().min(2).max(120),
    newDescription: z.string().trim().min(4).max(360),
    previousCost: z.number().min(0),
    newEstimatedCost: z.number().min(0).max(1_000_000),
    newStartTime: z.string().regex(HHMM_REGEX).optional(),
    newEndTime: z.string().regex(HHMM_REGEX).optional(),
  }),
  z.object({
    op: z.literal("ADD_ACTIVITY"),
    dayId: z.string().min(3).max(64),
    dayNumber: z.number().int().min(1).max(14),
    period: z.enum(ACTIVITY_PERIODS),
    category: z.enum(ACTIVITY_CATEGORIES),
    title: z.string().trim().min(2).max(120),
    description: z.string().trim().min(4).max(360),
    startTime: z.string().regex(HHMM_REGEX),
    endTime: z.string().regex(HHMM_REGEX),
    durationMinutes: z.number().int().min(15).max(360),
    estimatedCost: z.number().min(0).max(1_000_000),
    cuisineType: z.string().trim().max(80).nullable().optional(),
  }),
  z.object({
    op: z.literal("UPDATE_EXPENSE"),
    category: z.enum(EXPENSE_CATEGORIES),
    previousAmount: z.number().min(0),
    newEstimatedAmount: z.number().min(0).max(10_000_000),
    newNotes: z.string().trim().min(3).max(260),
  }),
]);

export type AiAdvisorMutationOp = z.infer<typeof aiAdvisorMutationOpSchema>;

export const aiAdvisorProposalPayloadSchema = z.object({
  summary: z.string().trim().min(4).max(300),
  estimatedBudgetDelta: z.number(),
  operations: z.array(aiAdvisorMutationOpSchema).min(1).max(10),
});

export type AiAdvisorProposalPayload = z.infer<typeof aiAdvisorProposalPayloadSchema>;

export const aiAdvisorStructuredReplySchema = z.object({
  answer: z.string().trim().min(4).max(2000),
  proposal: aiAdvisorProposalPayloadSchema.nullable().optional(),
});
