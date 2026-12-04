import { z } from "zod";
import { validateAndCritiqueItinerary } from "@/lib/ai/critic";
import {
  generateJsonWithFailover,
  getConfiguredAiProviders,
  type ProviderAttemptLog,
} from "@/lib/ai/providers/adapters";
import {
  computeAiGenerationCacheKey,
  getCachedAiGeneration,
  reserveGlobalAiQuota,
  saveCachedAiGeneration,
} from "@/lib/ai/quota-cache";
import {
  describeAiReasonCode,
  type AiFailureReasonCode,
} from "@/lib/ai/reason-codes";
import {
  AI_SAFETY_SYSTEM_RULES,
  sanitizeUserTextForPrompt,
  stripEmailsAndSecrets,
  wrapUntrustedUserData,
} from "@/lib/ai/safety";
import {
  aiBudgetOptimizationSchema,
  aiItineraryPlanSchema,
  aiResearcherOutputSchema,
  type AiItineraryPlan,
  type AiResearcherOutput,
} from "@/lib/ai/schemas";
import { getServerEnv } from "@/lib/env";
import type { CuratedDestination } from "@/lib/planner/destinations";
import type { DiningTier, MealFit } from "@/lib/planner/dining-archetypes";
import type { JourneyScheduleWindow, ResolvedIntercityMode } from "@/lib/planner/transit-and-costs";
import type { PublicLandmarkItem } from "@/lib/planner/public-places";
import {
  EXPENSE_CATEGORIES,
  type CreateTripInput,
  type IntercityTransportMode,
} from "@/lib/validation/trip";

export type PipelineTripInput = Omit<CreateTripInput, "intercityTransportMode"> & {
  intercityTransportMode?: IntercityTransportMode;
};

export interface AiPipelineTelemetry {
  providerUsed: string;
  modelUsed: string;
  promptVersion: string;
  retriesCount: number;
  criticPassed: boolean;
  fallbackUsed: boolean;
  cacheHit: boolean;
  criticIssues: string[];
  errorCode: string | null;
  reasonCode: AiFailureReasonCode | null;
  fallbackReason: string | null;
}

export type AiPipelineResult =
  | {
      usedFallback: false;
      plan: AiItineraryPlan;
      researchSummary: AiResearcherOutput | null;
      telemetry: AiPipelineTelemetry;
    }
  | {
      usedFallback: true;
      telemetry: AiPipelineTelemetry;
    };

function extractAvoidTerms(prefLower: string): string[] {
  const avoided: string[] = [];
  if (prefLower.includes("no shopping") || prefLower.includes("avoid shopping")) {
    avoided.push("shopping", "mall", "bazaar");
  }
  if (prefLower.includes("no beach") || prefLower.includes("avoid beach")) {
    avoided.push("beach");
  }
  if (prefLower.includes("no nightlife") || prefLower.includes("avoid nightlife")) {
    avoided.push("nightlife", "club", "pub");
  }
  return avoided;
}

function buildFallbackResult(params: {
  promptVersion: string;
  retriesCount?: number;
  criticPassed?: boolean;
  reasonCode: AiFailureReasonCode;
  errorCode?: string;
  criticIssues?: string[];
  attemptsSummary?: string;
}): AiPipelineResult {
  const baseMessage = describeAiReasonCode(params.reasonCode);
  const fallbackReason = params.attemptsSummary
    ? `${baseMessage} [${params.attemptsSummary}]`
    : baseMessage;
  return {
    usedFallback: true,
    telemetry: {
      providerUsed: "rule-based",
      modelUsed: "TravelMate-RuleEngine-v2",
      promptVersion: params.promptVersion,
      retriesCount: params.retriesCount ?? 0,
      criticPassed: params.criticPassed ?? false,
      fallbackUsed: true,
      cacheHit: false,
      criticIssues: params.criticIssues ?? (params.attemptsSummary ? [params.attemptsSummary] : []),
      errorCode: params.errorCode ?? params.reasonCode,
      reasonCode: params.reasonCode,
      fallbackReason,
    },
  };
}

function needsBudgetOptimization(params: {
  plan: AiItineraryPlan;
  totalBudget: number;
  budgetConstrained: boolean;
  recommendedTransportTotal: number;
}): boolean {
  const presentCats = new Set(params.plan.expenses.map((e) => e.category));
  if (EXPENSE_CATEGORIES.some((c) => !presentCats.has(c))) return true;
  const sum = params.plan.expenses.reduce((s, e) => s + e.estimatedAmount, 0);
  const ceiling = params.budgetConstrained
    ? params.totalBudget
    : params.totalBudget * 1.05;
  if (sum > ceiling) return true;
  const transport =
    params.plan.expenses.find((e) => e.category === "LOCAL_TRANSPORT")?.estimatedAmount ?? 0;
  if (params.recommendedTransportTotal > 0 && transport < params.recommendedTransportTotal * 0.6) {
    return true;
  }
  return false;
}

/**
 * Multi-step free AI generation pipeline:
 * 1) Destination Researcher -> 2) Itinerary Builder (Zod retry) -> 3) Conditional Budget Optimizer
 * -> 4) Critic / Validator (with 1 targeted re-plan pass), plus Postgres cache, execution budget & daily quota.
 */
export async function runMultiStepAiTripPipeline(params: {
  input: PipelineTripInput;
  displayDestination: string;
  durationDays: number;
  curatedDest: CuratedDestination | null;
  publicLandmarks: PublicLandmarkItem[];
  journeyWindow: JourneyScheduleWindow;
  intercityModeUsed?: ResolvedIntercityMode;
  intercityModeLabel?: string;
  budgetConstrained: boolean;
  perUserAiRateAllowed: boolean;
  recommendedTransportTotal: number;
  diningTier?: DiningTier;
  perMealBudgetRangeLabel?: string;
  vegetarianPref?: boolean;
  recommendedDiningGuides?: Array<{
    title: string;
    tier: DiningTier;
    mealFit: MealFit;
    cuisineType: string;
    vegetarianFriendly: boolean;
    areaLabel: string;
  }>;
}): Promise<AiPipelineResult> {
  const promptVersion = "MultiAgent-Critic-v2";
  const env = getServerEnv();
  const deadlineAt = Date.now() + env.AI_OVERALL_BUDGET_MS;

  const safeDestination = sanitizeUserTextForPrompt(params.displayDestination, 140);
  const safeOrigin = sanitizeUserTextForPrompt(params.input.originName, 120);
  const safePrefs = sanitizeUserTextForPrompt(params.input.additionalPreferences, 400);

  const cacheKey = computeAiGenerationCacheKey({
    destinationName: safeDestination,
    originName: safeOrigin,
    durationDays: params.durationDays,
    travellersCount: params.input.travellersCount,
    totalBudget: params.input.totalBudget,
    currency: params.input.currency,
    travelStyle: params.input.travelStyle,
    intercityTransportMode: params.input.intercityTransportMode ?? "AUTO",
    interests: params.input.interests,
    additionalPreferences: safePrefs,
  });

  // 1. Check PostgreSQL SHA-256 response cache first (zero API quota consumed!)
  const cached = await getCachedAiGeneration<{
    plan: AiItineraryPlan;
    researchSummary: AiResearcherOutput | null;
    modelUsed?: string;
  }>(cacheKey);
  if (cached.hit) {
    const validCached = aiItineraryPlanSchema.safeParse(cached.payload.plan);
    if (validCached.success) {
      return {
        usedFallback: false,
        plan: validCached.data,
        researchSummary: cached.payload.researchSummary,
        telemetry: {
          providerUsed: cached.providerUsed,
          modelUsed: cached.payload.modelUsed ?? `${cached.providerUsed}:cached`,
          promptVersion,
          retriesCount: 0,
          criticPassed: true,
          fallbackUsed: false,
          cacheHit: true,
          criticIssues: [],
          errorCode: null,
          reasonCode: null,
          fallbackReason: null,
        },
      };
    }
  }

  // 2. Check configured providers, per-user rate limit, and global daily Postgres quota
  const configured = getConfiguredAiProviders();
  if (configured.length === 0) {
    return buildFallbackResult({
      promptVersion,
      criticPassed: true,
      reasonCode: "missing_key",
      errorCode: "NO_AI_KEYS_CONFIGURED",
    });
  }

  if (!params.perUserAiRateAllowed) {
    return buildFallbackResult({
      promptVersion,
      criticPassed: true,
      reasonCode: "http_429",
      errorCode: "USER_AI_RATE_LIMITED",
      attemptsSummary: "Per-user AI burst limit exceeded; wait briefly and retry.",
    });
  }

  const quota = await reserveGlobalAiQuota(2200, `trip:${cacheKey}:${params.input.idempotencyKey ?? Date.now()}`);
  if (!quota.allowed) {
    const quotaReason = quota.reasonCode ?? "daily_limit_reached";
    return buildFallbackResult({
      promptVersion,
      criticPassed: true,
      reasonCode: quotaReason,
      errorCode: quotaReason,
      attemptsSummary: quota.errorDetail,
    });
  }

  let totalRetries = 0;

  // Grounding catalog (strictly non-PII facts from existing curated & OSM lookup)
  const curatedAttractions =
    params.curatedDest?.attractions.map((a) => ({
      title: a.title,
      periodHint: a.periodHint,
      interests: a.interests,
      areaLabel: a.areaLabel,
      entryInrPerPerson: a.estimatedEntryInrPerPerson,
    })) ?? [];
  const osmCandidates = params.publicLandmarks.map((l) => ({
    title: l.title,
    kind: l.kind,
    areaLabel: l.areaLabel,
  }));

  const effectiveDiningTier: DiningTier =
    params.diningTier ??
    (params.budgetConstrained || params.input.travelStyle === "BUDGET"
      ? "BUDGET"
      : params.input.travelStyle === "LUXURY"
        ? "LUXURY"
        : "MODERATE");

  const diningTierStyleGuidance =
    effectiveDiningTier === "BUDGET"
      ? "street-food stalls, tiffin counters, casual messes, and low-cost bakeries"
      : effectiveDiningTier === "LUXURY"
        ? "upscale fine-dining rooms, palace/heritage courtyard restaurants, and gourmet tasting venues"
        : "sit-down neighborhood cafes, regional bistro dining, and authentic local restaurants";

  const groundingDiningPool =
    params.recommendedDiningGuides && params.recommendedDiningGuides.length > 0
      ? params.recommendedDiningGuides
      : params.curatedDest?.foodGuides.map((f) => ({
          title: f.title,
          tier: f.tier,
          mealFit: f.mealFit,
          cuisineType: f.cuisineType,
          vegetarianFriendly: f.vegetarianFriendly,
          areaLabel: f.areaLabel,
        })) ?? [];

  const untrustedContext = wrapUntrustedUserData("TRIP_PARAMETERS", {
    destination: safeDestination,
    origin: safeOrigin || null,
    durationDays: params.durationDays,
    travellersCount: params.input.travellersCount,
    totalBudget: params.input.totalBudget,
    currency: params.input.currency,
    travelStyle: params.input.travelStyle,
    intercityTransportMode: params.intercityModeUsed ?? params.input.intercityTransportMode ?? "AUTO",
    intercityModeLabel: params.intercityModeLabel ?? null,
    diningTier: effectiveDiningTier,
    perMealBudgetRange: params.perMealBudgetRangeLabel ?? null,
    vegetarianPreference: Boolean(params.vegetarianPref),
    interests: params.input.interests,
    preferencesNote: safePrefs || null,
    journeyWindow: params.journeyWindow,
    expectedTransportEstimateTotal: params.recommendedTransportTotal,
    groundingLandmarks: curatedAttractions.length > 0 ? curatedAttractions : osmCandidates,
    groundingDiningOptions: groundingDiningPool,
  });

  // STAGE 1: Destination Researcher
  const researcherRes = await generateJsonWithFailover({
    systemPrompt: `${AI_SAFETY_SYSTEM_RULES} You are Stage 1 (Destination Researcher). Return strictly valid JSON summarizing realistic trip themes, budget stay neighborhoods, transit notes, and local cuisine categories grounded in the input.`,
    userPrompt: stripEmailsAndSecrets(
      `Research trip context and respond with JSON keys: mustVisitThemes (string[]), recommendedNeighborhoods (string[]), localTransitNote (string), foodFocus (string[]).\n\n${untrustedContext}`
    ),
    schema: aiResearcherOutputSchema,
    maxTokens: 1200,
    deadlineAt,
  });

  totalRetries += researcherRes.retriesCount;
  if (!researcherRes.ok) {
    const fatalAcrossAll =
      researcherRes.reasonCode === "http_401" ||
      researcherRes.reasonCode === "http_403" ||
      researcherRes.reasonCode === "timeout";
    if (fatalAcrossAll || deadlineAt - Date.now() < 2500) {
      return buildFallbackResult({
        promptVersion,
        retriesCount: totalRetries,
        reasonCode: researcherRes.reasonCode,
        errorCode: researcherRes.errorCode,
        attemptsSummary: researcherRes.attemptsSummary,
      });
    }
  }
  const researchSummary: AiResearcherOutput | null = researcherRes.ok ? researcherRes.data : null;

  const transitModeBrief =
    params.journeyWindow.hasIntercityTravel && params.intercityModeUsed
      ? ` Selected intercity travel mode: ${params.intercityModeLabel ?? params.intercityModeUsed} (~${(
          params.journeyWindow.oneWayTravelMinutes / 60
        )
          .toFixed(1)
          .replace(/\.0$/, "")}h door-to-door each way).`
      : "";

  // STAGE 2: Itinerary Builder
  const builderSystemPrompt = `${AI_SAFETY_SYSTEM_RULES} You are Stage 2 (Itinerary Builder). Build a realistic ${params.durationDays}-day itinerary returning strictly valid JSON matching: { title, overviewDescription, practicalTips, days: [{ dayNumber, title, summary, practicalTip, activities: [{ period: "MORNING"|"AFTERNOON"|"EVENING", category: "ATTRACTION"|"RESTAURANT"|"LODGING"|"TRANSPORT"|"OTHER", title, description, startTime: "HH:MM", endTime: "HH:MM", durationMinutes, estimatedCost, cuisineType, reason }] }], expenses: [{ category: 7 exact categories ACCOMMODATION, LOCAL_TRANSPORT, FOOD, ATTRACTIONS, ACTIVITIES, SHOPPING, MISCELLANEOUS, estimatedAmount, notes }] }.${transitModeBrief} Keep Day 1 sightseeing after ${params.journeyWindow.day1ArrivalStartTime} and Day ${params.durationDays} ending before ${params.journeyWindow.lastDayReturnCutoffTime}. Avoid cross-day attraction duplicates and time overlaps. DINING RULES (STRICT): Use resolved diningTier=${effectiveDiningTier} (${diningTierStyleGuidance}); keep per-meal cost around ${params.perMealBudgetRangeLabel ?? "the trip budget tier"}${params.vegetarianPref ? "; prioritize vegetarian-friendly spots" : ""}; lunch and dinner on the same day MUST be different restaurants or areas; NEVER repeat any restaurant venue name across any day of the trip; prefer curated groundingDiningOptions matching diningTier before broader area-level descriptions; never claim meal prices, availability, or opening hours are live-verified.`;

  const builderUserPrompt = stripEmailsAndSecrets(
    `Create complete JSON itinerary and 7 expenses within budget ${params.input.totalBudget} ${params.input.currency}.\nResearcher Brief: ${JSON.stringify(
      researchSummary ?? { note: "Use provided grounding landmarks" }
    )}\n\n${untrustedContext}`
  );

  const builderRes = await generateJsonWithFailover({
    systemPrompt: builderSystemPrompt,
    userPrompt: builderUserPrompt,
    schema: aiItineraryPlanSchema,
    maxTokens: 6144,
    deadlineAt,
  });
  totalRetries += builderRes.retriesCount;

  if (!builderRes.ok) {
    const failedReason: AiFailureReasonCode = builderRes.reasonCode;
    const attemptLines = collectAttemptDescriptions(
      !researcherRes.ok ? researcherRes.attempts : [],
      builderRes.attempts
    );
    return buildFallbackResult({
      promptVersion,
      retriesCount: totalRetries,
      reasonCode: failedReason,
      errorCode: builderRes.errorCode,
      attemptsSummary: attemptLines || builderRes.attemptsSummary,
    });
  }

  let candidatePlan = builderRes.data;
  let activeProvider = builderRes.providerUsed;
  let activeModel = builderRes.modelUsed;

  // STAGE 3: Conditional Budget Optimizer (skip redundant LLM call when Builder already fits budget cleanly)
  if (
    deadlineAt - Date.now() >= 4500 &&
    needsBudgetOptimization({
      plan: candidatePlan,
      totalBudget: params.input.totalBudget,
      budgetConstrained: params.budgetConstrained,
      recommendedTransportTotal: params.recommendedTransportTotal,
    })
  ) {
    const optimizerRes = await generateJsonWithFailover({
      systemPrompt: `${AI_SAFETY_SYSTEM_RULES} You are Stage 3 (Budget Optimizer). Optimize the 7 expense categories strictly within ${params.input.totalBudget} ${params.input.currency}, respecting minimum estimated transit (${params.recommendedTransportTotal} ${params.input.currency}). Return strictly valid JSON: { expenses: [{ category, estimatedAmount, notes }], budgetTip }.`,
      userPrompt: stripEmailsAndSecrets(
        `Optimize these expenses for ${params.durationDays} days and ${params.input.travellersCount} travellers (target <= ${params.input.totalBudget} ${params.input.currency}):\n${JSON.stringify(
          candidatePlan.expenses
        )}`
      ),
      schema: aiBudgetOptimizationSchema,
      maxTokens: 1200,
      deadlineAt,
    });
    totalRetries += optimizerRes.retriesCount;
    if (optimizerRes.ok) {
      const optTotal = optimizerRes.data.expenses.reduce((s, e) => s + e.estimatedAmount, 0);
      if (optTotal <= params.input.totalBudget || !params.budgetConstrained) {
        candidatePlan = {
          ...candidatePlan,
          expenses: optimizerRes.data.expenses,
          practicalTips: [optimizerRes.data.budgetTip, ...candidatePlan.practicalTips].slice(0, 6),
        };
      }
    }
  }

  // STAGE 4: Critic / Validator + single targeted Re-Plan pass
  const avoidTerms = extractAvoidTerms((params.input.additionalPreferences ?? "").toLowerCase());
  let critic = validateAndCritiqueItinerary({
    plan: candidatePlan,
    durationDays: params.durationDays,
    totalBudget: params.input.totalBudget,
    budgetConstrained: params.budgetConstrained,
    journeyWindow: params.journeyWindow,
    avoidTerms,
    diningTier: effectiveDiningTier,
  });

  if (!critic.passed && deadlineAt - Date.now() >= 3500) {
    totalRetries += 1;
    const replanPrompt = stripEmailsAndSecrets(
      `${builderUserPrompt}\n\nCRITIC RE-PLAN REQUIRED — Fix ALL of these issues strictly:\n- ${critic.issues.join(
        "\n- "
      )}\nPrevious JSON:\n${JSON.stringify(candidatePlan)}`
    );

    const replanRes = await generateJsonWithFailover({
      systemPrompt: builderSystemPrompt,
      userPrompt: replanPrompt,
      schema: aiItineraryPlanSchema,
      maxTokens: 6144,
      deadlineAt,
    });
    totalRetries += replanRes.retriesCount;

    if (replanRes.ok) {
      candidatePlan = replanRes.data;
      activeProvider = replanRes.providerUsed;
      activeModel = replanRes.modelUsed;
      critic = validateAndCritiqueItinerary({
        plan: candidatePlan,
        durationDays: params.durationDays,
        totalBudget: params.input.totalBudget,
        budgetConstrained: params.budgetConstrained,
        journeyWindow: params.journeyWindow,
        avoidTerms,
        diningTier: effectiveDiningTier,
      });
    }
  }

  if (!critic.passed) {
    return buildFallbackResult({
      promptVersion,
      retriesCount: totalRetries,
      criticPassed: false,
      reasonCode: "schema_invalid",
      errorCode: "CRITIC_VALIDATION_FAILED",
      criticIssues: critic.issues,
      attemptsSummary: `Critic rejected after retry (${critic.issues.slice(0, 2).join("; ")})`,
    });
  }

  // Save valid result in PostgreSQL SHA-256 cache for 24h
  await saveCachedAiGeneration({
    cacheKey,
    providerUsed: activeProvider,
    payload: {
      plan: candidatePlan,
      researchSummary,
      modelUsed: activeModel,
    },
    ttlHours: 24,
  });

  const verified = z.object({ ok: z.literal(true) }).parse({ ok: true });
  void verified;

  return {
    usedFallback: false,
    plan: candidatePlan,
    researchSummary,
    telemetry: {
      providerUsed: activeProvider,
      modelUsed: activeModel,
      promptVersion,
      retriesCount: totalRetries,
      criticPassed: true,
      fallbackUsed: false,
      cacheHit: false,
      criticIssues: [],
      errorCode: null,
      reasonCode: null,
      fallbackReason: null,
    },
  };
}

function collectAttemptDescriptions(
  ...lists: ProviderAttemptLog[][]
): string {
  const flat = lists.flat().filter((a) => !a.ok);
  if (flat.length === 0) return "";
  return Array.from(
    new Set(flat.map((a) => `${a.provider}(${a.model}): ${a.reasonCode}`))
  ).join("; ");
}
