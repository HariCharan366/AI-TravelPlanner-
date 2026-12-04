import { calculateBudgetSummary, convertFromInrEstimate, convertToInrEstimate } from "@/lib/budget/calculator";
import { DEFAULT_COST_BASELINE_INR, findCuratedDestination } from "@/lib/planner/destinations";
import {
  formatMealStopText,
  pickMealVenue,
  resolveDiningTier,
  type DiningTier,
} from "@/lib/planner/dining-picker";
import { getDestinationLifestyleGuide } from "@/lib/planner/guide-enrichment";
import { prisma } from "@/lib/prisma";
import { formatCurrency } from "@/lib/utils";
import {
  generateJsonWithFailover,
  getConfiguredAiProviders,
  streamTextWithFailover,
} from "@/lib/ai/providers/adapters";
import { reserveGlobalAiQuota } from "@/lib/ai/quota-cache";
import {
  describeAiReasonCode,
  type AiFailureReasonCode,
} from "@/lib/ai/reason-codes";
import { getServerEnv } from "@/lib/env";
import {
  AI_SAFETY_SYSTEM_RULES,
  sanitizeUserTextForPrompt,
  stripEmailsAndSecrets,
  wrapUntrustedUserData,
} from "@/lib/ai/safety";
import {
  aiAdvisorStructuredReplySchema,
  type AiAdvisorMutationOp,
  type AiAdvisorProposalPayload,
} from "@/lib/ai/schemas";

export interface TripAdvisorResult {
  answer: string;
  providerUsed: string;
  modelUsed: string;
  fallbackUsed: boolean;
  reasonCode: AiFailureReasonCode | null;
  fallbackReason: string | null;
  proposal: AiAdvisorProposalPayload | null;
  verifiedFactsReferenced: string[];
  estimatesOrSuggestions: string[];
  uncertainties: string[];
}

export async function loadGroundedTripSnapshot(params: {
  tripId: string;
  userId: string;
}) {
  const trip = await prisma.trip.findUnique({
    where: { id: params.tripId },
    include: {
      days: {
        orderBy: { dayNumber: "asc" },
        include: { activities: { orderBy: { orderIndex: "asc" } } },
      },
      expenses: true,
    },
  });

  if (!trip || trip.userId !== params.userId) {
    return null;
  }

  const budgetSummary = calculateBudgetSummary({
    totalBudget: Number(trip.totalBudget),
    travellersCount: trip.travellersCount,
    currency: trip.currency,
    expenses: trip.expenses.map((e) => ({
      category: e.category,
      estimatedAmount: Number(e.estimatedAmount),
      userEditedAmount: e.userEditedAmount !== null ? Number(e.userEditedAmount) : null,
      isUserOverride: e.isUserOverride,
      notes: e.notes,
    })),
    excludedExpenses: trip.excludedExpenses,
  });

  return { trip, budgetSummary };
}

function isMutationIntent(questionLower: string): boolean {
  return (
    /(make|cut|lower|reduce).*(day|budget|cost|cheap|spend|expense)/i.test(questionLower) ||
    /(swap|replace|change).*(activity|stop|lunch|dinner|place|attraction)/i.test(questionLower) ||
    /(add|insert).*(relax|calm|easy|park|evening|walk|temple)/i.test(questionLower)
  );
}

function clampProposalText(text: string, maxLen: number): string {
  const clean = text.trim();
  return clean.length <= maxLen ? clean : `${clean.slice(0, maxLen - 1).trimEnd()}...`;
}

function pickReplacementDiningProposal(params: {
  trip: NonNullable<Awaited<ReturnType<typeof loadGroundedTripSnapshot>>>["trip"];
  targetDay: NonNullable<Awaited<ReturnType<typeof loadGroundedTripSnapshot>>>["trip"]["days"][number];
  targetAct: NonNullable<Awaited<ReturnType<typeof loadGroundedTripSnapshot>>>["trip"]["days"][number]["activities"][number];
  targetTier: DiningTier;
}) {
  const curated =
    findCuratedDestination(params.trip.destinationPlaceId) ??
    findCuratedDestination(params.trip.destinationName);
  const lifestyle = getDestinationLifestyleGuide({
    destinationId: params.trip.destinationPlaceId,
    destinationName: params.trip.destinationName,
  });
  const usedFoodIds = new Set<string>();
  const sameDayIds = new Set<string>();
  const excludedIds = new Set<string>();

  for (const d of params.trip.days) {
    for (const a of d.activities) {
      if (a.category !== "RESTAURANT") continue;
      const cleanId = a.googlePlaceId?.replace(/^(curated-food:|archetype-food:)/, "");
      if (cleanId) {
        if (a.id === params.targetAct.id) excludedIds.add(cleanId);
        else {
          usedFoodIds.add(cleanId);
          if (d.id === params.targetDay.id) sameDayIds.add(cleanId);
        }
      }
    }
  }

  const mealType = params.targetAct.period === "EVENING" ? "DINNER" : "LUNCH";
  const vegetarianPref = (params.trip.additionalPreferences ?? "")
    .toLowerCase()
    .includes("vegetarian");
  const picked = pickMealVenue({
    guides: curated?.foodGuides ?? [],
    tier: params.targetTier,
    mealType,
    dayNumber: params.targetDay.dayNumber,
    usedIds: usedFoodIds,
    sameDayIds,
    excludedIds,
    vegetarianPref,
    interests: params.trip.interests,
    seedOffset: params.targetDay.dayNumber + 1,
    destinationName: params.trip.destinationName,
    reasonableFoodArea: lifestyle.reasonableFoodArea,
  });

  const perPersonInr =
    params.targetTier === "BUDGET"
      ? picked.guide.budgetCostPerPersonInr
      : params.targetTier === "LUXURY"
        ? picked.guide.luxuryCostPerPersonInr
        : picked.guide.moderateCostPerPersonInr;

  const estimatedCost = convertFromInrEstimate(
    perPersonInr * params.trip.travellersCount,
    params.trip.currency
  );
  const formatted = formatMealStopText({
    tier: params.targetTier,
    mealType,
    guide: picked.guide,
    famousDishes: lifestyle.famousDishes,
    vegetarianPref,
    travellersCount: params.trip.travellersCount,
  });

  return {
    title: clampProposalText(formatted.title, 118),
    description: clampProposalText(formatted.description, 320),
    estimatedCost,
  };
}

function buildDeterministicProposal(params: {
  questionLower: string;
  trip: NonNullable<Awaited<ReturnType<typeof loadGroundedTripSnapshot>>>["trip"];
}): { answer: string; proposal: AiAdvisorProposalPayload | null } {
  const { questionLower, trip } = params;
  const curated =
    findCuratedDestination(trip.destinationPlaceId) ?? findCuratedDestination(trip.destinationName);

  // Match requested day number (defaults to Day 2 if present for "day 2" or Day 1)
  const dayMatch = questionLower.match(/day\s*(\d+)/i);
  const requestedDayNum = dayMatch ? Number(dayMatch[1]) : 2;
  const targetDay =
    trip.days.find((d) => d.dayNumber === requestedDayNum) ?? trip.days[0];
  if (!targetDay) {
    return {
      answer: "No itinerary days exist yet to adjust.",
      proposal: null,
    };
  }

  // Intent 1: Make Day N cheaper
  if (/(cheaper|reduce|cut|lower|save|budget)/i.test(questionLower)) {
    const paidActs = targetDay.activities.filter((a) => Number(a.estimatedCost) > 0);
    const ops: AiAdvisorMutationOp[] = [];
    let delta = 0;

    for (const act of paidActs.slice(0, 2)) {
      const prevCost = Number(act.estimatedCost);
      if (act.category === "RESTAURANT") {
        const replacement = pickReplacementDiningProposal({
          trip,
          targetDay,
          targetAct: act,
          targetTier: "BUDGET",
        });
        const nextCost = Math.min(replacement.estimatedCost, Math.round(prevCost * 0.65));
        const saved = prevCost - nextCost;
        if (saved <= 0) continue;
        delta -= saved;

        ops.push({
          op: "UPDATE_ACTIVITY",
          activityId: act.id,
          dayNumber: targetDay.dayNumber,
          previousTitle: clampProposalText(act.title, 138),
          newTitle: clampProposalText(replacement.title, 118),
          newDescription: clampProposalText(
            `${replacement.description} Estimated saving: ~${formatCurrency(saved, trip.currency)}.`,
            355
          ),
          previousCost: prevCost,
          newEstimatedCost: nextCost,
        });
        continue;
      }

      const nextCost = 0;
      const saved = prevCost - nextCost;
      if (saved <= 0) continue;
      delta -= saved;

      ops.push({
        op: "UPDATE_ACTIVITY",
        activityId: act.id,
        dayNumber: targetDay.dayNumber,
        previousTitle: act.title,
        newTitle: `${act.title} (Free Exterior / Public Walk)`,
        newDescription: `Explores outer heritage grounds/public viewpoint without paid interior entry tickets to save ${formatCurrency(saved, trip.currency)}.`,
        previousCost: prevCost,
        newEstimatedCost: nextCost,
      });
    }

    if (ops.length === 0) {
      return {
        answer: `Day ${targetDay.dayNumber} already consists of low-cost/free public stops. To trim total spending further, lower Shopping or Activities in the Budget tab.`,
        proposal: null,
      };
    }

    return {
      answer: `I prepared a grounded cost-saving diff for Day ${targetDay.dayNumber} reducing scheduled activity/meal spend by ${formatCurrency(Math.abs(delta), trip.currency)}. Review the diff below before applying.`,
      proposal: {
        summary: `Reduce Day ${targetDay.dayNumber} spending by ${formatCurrency(Math.abs(delta), trip.currency)}`,
        estimatedBudgetDelta: delta,
        operations: ops,
      },
    };
  }

  // Intent 2: Add a relaxed evening
  if (/(add|insert).*(relax|calm|easy|park|evening|walk)/i.test(questionLower)) {
    const altStop = curated?.attractions.find(
      (a) =>
        a.relaxedPaceFriendly &&
        !trip.days.some((d) =>
          d.activities.some((existing) => existing.googlePlaceId === `curated:${a.id}`)
        )
    );
    const addTitle = altStop ? altStop.title : `Quiet Evening Park & Riverside Stroll`;
    const addDesc = altStop
      ? `${altStop.description} Relaxed low-walking addition suggested from your curated guide.`
      : `Unhurried calm evening stroll near central parks or pedestrian district of ${trip.destinationName}.`;

    const lastEnd = targetDay.activities[targetDay.activities.length - 1]?.endTime ?? "17:00";
    const startTime = lastEnd >= "18:00" ? "18:30" : "17:30";
    const endTime = startTime === "18:30" ? "19:30" : "18:30";

    return {
      answer: `I prepared a relaxed evening addition for Day ${targetDay.dayNumber} (${addTitle}, ${startTime}–${endTime}). Review and apply below if it fits your pace.`,
      proposal: {
        summary: `Add relaxed evening stop on Day ${targetDay.dayNumber}: ${addTitle}`,
        estimatedBudgetDelta: 0,
        operations: [
          {
            op: "ADD_ACTIVITY",
            dayId: targetDay.id,
            dayNumber: targetDay.dayNumber,
            period: "EVENING",
            category: "ATTRACTION",
            title: addTitle,
            description: addDesc,
            startTime,
            endTime,
            durationMinutes: 60,
            estimatedCost: 0,
            cuisineType: null,
          },
        ],
      },
    };
  }

  // Intent 3: Swap an activity (supporting specific meal swaps too)
  const swapTarget = /lunch/i.test(questionLower)
    ? (targetDay.activities.find((a) => a.category === "RESTAURANT" && a.period !== "EVENING") ??
        targetDay.activities.find((a) => a.category === "RESTAURANT"))
    : /dinner/i.test(questionLower)
      ? (targetDay.activities.find((a) => a.category === "RESTAURANT" && a.period === "EVENING") ??
          targetDay.activities.find((a) => a.category === "RESTAURANT"))
      : /(restaurant|dining|meal|food|cafe)/i.test(questionLower)
        ? targetDay.activities.find((a) => a.category === "RESTAURANT")
        : (targetDay.activities.find((a) => a.category !== "RESTAURANT") ??
            targetDay.activities[0]);
  if (!swapTarget) {
    return { answer: `Day ${targetDay.dayNumber} has no activity to swap.`, proposal: null };
  }

  if (swapTarget.category === "RESTAURANT") {
    const perPersonDayInr =
      convertToInrEstimate(Number(trip.totalBudget), trip.currency) /
      Math.max(1, trip.durationDays * trip.travellersCount);
    const tier = resolveDiningTier(
      trip.travelStyle,
      perPersonDayInr,
      curated?.dailyCostsInr ?? DEFAULT_COST_BASELINE_INR,
      { prefLower: (trip.additionalPreferences ?? "").toLowerCase() }
    );
    const replacement = pickReplacementDiningProposal({
      trip,
      targetDay,
      targetAct: swapTarget,
      targetTier: tier,
    });
    return {
      answer: `I proposed swapping "${swapTarget.title}" on Day ${targetDay.dayNumber} with "${replacement.title}". Check the preview diff below before saving.`,
      proposal: {
        summary: clampProposalText(
          `Swap Day ${targetDay.dayNumber} dining venue to ${replacement.title}`,
          295
        ),
        estimatedBudgetDelta: replacement.estimatedCost - Number(swapTarget.estimatedCost),
        operations: [
          {
            op: "UPDATE_ACTIVITY",
            activityId: swapTarget.id,
            dayNumber: targetDay.dayNumber,
            previousTitle: clampProposalText(swapTarget.title, 138),
            newTitle: clampProposalText(replacement.title, 118),
            newDescription: clampProposalText(replacement.description, 355),
            previousCost: Number(swapTarget.estimatedCost),
            newEstimatedCost: replacement.estimatedCost,
          },
        ],
      },
    };
  }

  const unusedCurated = curated?.attractions.find(
    (a) =>
      !trip.days.some((d) =>
        d.activities.some((ex) => ex.googlePlaceId === `curated:${a.id}`)
      )
  );
  const nextTitle = unusedCurated
    ? unusedCurated.title
    : `${trip.destinationName.split(",")[0]} Heritage Craft & Garden Walk`;
  const nextDesc = unusedCurated
    ? unusedCurated.description
    : `Alternative local sightseeing walk around ${trip.destinationName}; verify exact hours in Google Maps.`;
  const nextCost = unusedCurated
    ? Math.min(Number(swapTarget.estimatedCost), unusedCurated.estimatedEntryInrPerPerson * trip.travellersCount)
    : 0;

  return {
    answer: `I proposed swapping "${swapTarget.title}" on Day ${targetDay.dayNumber} with "${nextTitle}". Check the preview diff below before saving.`,
    proposal: {
      summary: `Swap Day ${targetDay.dayNumber} activity to ${nextTitle}`,
      estimatedBudgetDelta: nextCost - Number(swapTarget.estimatedCost),
      operations: [
        {
          op: "UPDATE_ACTIVITY",
          activityId: swapTarget.id,
          dayNumber: targetDay.dayNumber,
          previousTitle: swapTarget.title,
          newTitle: nextTitle,
          newDescription: nextDesc,
          previousCost: Number(swapTarget.estimatedCost),
          newEstimatedCost: nextCost,
        },
      ],
    },
  };
}

function validateProposalIntegrity(
  proposal: AiAdvisorProposalPayload | null | undefined,
  trip: NonNullable<Awaited<ReturnType<typeof loadGroundedTripSnapshot>>>["trip"]
): AiAdvisorProposalPayload | null {
  if (!proposal || proposal.operations.length === 0) return null;
  const validDayIds = new Set(trip.days.map((d) => d.id));
  const validActIds = new Set(trip.days.flatMap((d) => d.activities.map((a) => a.id)));

  const safeOps = proposal.operations.filter((op) => {
    if (op.op === "UPDATE_ACTIVITY") return validActIds.has(op.activityId);
    if (op.op === "ADD_ACTIVITY") return validDayIds.has(op.dayId);
    return true;
  });

  if (safeOps.length === 0) return null;
  return {
    summary: proposal.summary,
    estimatedBudgetDelta: proposal.estimatedBudgetDelta,
    operations: safeOps,
  };
}

export async function runGroundedAdvisor(params: {
  tripId: string;
  userId: string;
  question: string;
  onDelta?: (chunk: string) => void;
}): Promise<TripAdvisorResult | null> {
  const snapshot = await loadGroundedTripSnapshot({
    tripId: params.tripId,
    userId: params.userId,
  });
  if (!snapshot) return null;

  const { trip, budgetSummary } = snapshot;
  const cleanQuestion = sanitizeUserTextForPrompt(params.question, 600);
  const questionLower = cleanQuestion.toLowerCase();

  // Construct strictly grounded, PII-free snapshot of saved trip state
  const groundedTripJson = {
    destination: trip.destinationName,
    origin: trip.originName,
    durationDays: trip.durationDays,
    travellersCount: trip.travellersCount,
    travelStyle: trip.travelStyle,
    intercityTransportMode: trip.intercityTransportMode,
    interests: trip.interests,
    budget: {
      totalBudget: budgetSummary.totalBudget,
      estimatedTotalCost: budgetSummary.estimatedTotalCost,
      remainingBudget: budgetSummary.remainingBudget,
      currency: budgetSummary.currency,
      categories: budgetSummary.categories.map((c) => ({
        category: c.category,
        amount: c.effectiveAmount,
        notes: c.notes,
      })),
    },
    days: trip.days.map((d) => ({
      dayId: d.id,
      dayNumber: d.dayNumber,
      date: d.date.toISOString().slice(0, 10),
      title: d.title,
      activities: d.activities.map((a) => ({
        activityId: a.id,
        period: a.period,
        category: a.category,
        title: a.title,
        startTime: a.startTime,
        endTime: a.endTime,
        estimatedCost: Number(a.estimatedCost),
      })),
    })),
  };

  const totalStops = trip.days.reduce((s, d) => s + d.activities.length, 0);
  const verifiedFactsReferenced = [
    `Trip: ${trip.destinationName} (${trip.durationDays}d, ${trip.travellersCount} pax, ${trip.travelStyle})`,
    `Planned stops across days: ${totalStops}`,
    `Target budget: ${formatCurrency(budgetSummary.totalBudget, budgetSummary.currency)} · Current est.: ${formatCurrency(budgetSummary.estimatedTotalCost, budgetSummary.currency)}`,
  ];
  const uncertainties = [
    "Live opening hours, counter fares, and weather are verified externally via Google Maps / live weather panel.",
  ];

  const mutationRequested = isMutationIntent(questionLower);
  const providers = getConfiguredAiProviders();
  const deadlineAt = Date.now() + getServerEnv().AI_OVERALL_BUDGET_MS;
  let failureReasonCode: AiFailureReasonCode = "missing_key";
  let failureDetail = "";

  if (providers.length > 0) {
    const quota = await reserveGlobalAiQuota(
      1000,
      `advisor:${params.tripId}:${params.userId}:${cleanQuestion.slice(0, 48)}`
    );
    if (!quota.allowed) {
      failureReasonCode =
        quota.reasonCode === "quota_db_error" ? "quota_db_error" : "daily_limit_reached";
      failureDetail = quota.errorDetail ?? "";
    } else {
      if (mutationRequested) {
        const aiRes = await generateJsonWithFailover({
          systemPrompt: `${AI_SAFETY_SYSTEM_RULES} You are TravelMate's grounded AI Trip Advisor. Answer using ONLY facts in the provided TRIP_SNAPSHOT. Return strictly valid JSON { answer: string (<=1800 chars), proposal: { summary: string, estimatedBudgetDelta: number, operations: [1..5 items] } }. Allowed operations items: (1) { op: "UPDATE_ACTIVITY", activityId, dayNumber, previousTitle, newTitle, newDescription, previousCost, newEstimatedCost } using an exact activityId from TRIP_SNAPSHOT; (2) { op: "ADD_ACTIVITY", dayId, dayNumber, period: "MORNING"|"AFTERNOON"|"EVENING", category: "ATTRACTION"|"RESTAURANT"|"LODGING"|"TRANSPORT"|"OTHER", title, description, startTime: "HH:MM", endTime: "HH:MM", durationMinutes, estimatedCost, cuisineType: string|null } using an exact dayId; (3) { op: "UPDATE_EXPENSE", category: "ACCOMMODATION"|"LOCAL_TRANSPORT"|"FOOD"|"ATTRACTIONS"|"ACTIVITIES"|"SHOPPING"|"MISCELLANEOUS", previousAmount, newEstimatedAmount, newNotes }. When asked to make a day cheaper or adjust costs, propose 1-2 concrete UPDATE_ACTIVITY or UPDATE_EXPENSE operations targeting the paid items.`,
          userPrompt: stripEmailsAndSecrets(
            `User request:\n${wrapUntrustedUserData("USER_QUESTION", cleanQuestion)}\n\nTRIP_SNAPSHOT:\n${wrapUntrustedUserData(
              "TRIP_SNAPSHOT",
              groundedTripJson
            )}`
          ),
          schema: aiAdvisorStructuredReplySchema,
          maxTokens: 2048,
          deadlineAt,
        });

        if (aiRes.ok) {
          let validProposal = validateProposalIntegrity(aiRes.data.proposal, trip);
          let effectiveAnswer = aiRes.data.answer;
          if (!validProposal) {
            const detFallback = buildDeterministicProposal({ questionLower, trip });
            const verifiedDetProposal = validateProposalIntegrity(detFallback.proposal, trip);
            if (verifiedDetProposal) {
              validProposal = verifiedDetProposal;
              if (/\bno changes\b/i.test(effectiveAnswer)) {
                effectiveAnswer = `${effectiveAnswer}\n\nPrepared grounded preview diff: ${verifiedDetProposal.summary}`;
              }
            }
          }
          if (params.onDelta) {
            for (const word of effectiveAnswer.split(/(\s+)/)) {
              if (word) params.onDelta(word);
            }
          }
          return {
            answer: effectiveAnswer,
            providerUsed: aiRes.providerUsed,
            modelUsed: aiRes.modelUsed,
            fallbackUsed: false,
            reasonCode: null,
            fallbackReason: null,
            proposal: validProposal,
            verifiedFactsReferenced,
            estimatesOrSuggestions: validProposal
              ? [validProposal.summary]
              : [],
            uncertainties,
          };
        }
        failureReasonCode = aiRes.reasonCode;
        failureDetail = aiRes.attemptsSummary;
      } else {
        const streamRes = await streamTextWithFailover({
          systemPrompt: `${AI_SAFETY_SYSTEM_RULES} You are TravelMate's grounded AI Trip Advisor. Answer concisely (3-6 sentences) citing ONLY exact places, days, and budget numbers from TRIP_SNAPSHOT. Clearly state when live conditions must be verified externally.`,
          userPrompt: stripEmailsAndSecrets(
            `User question:\n${wrapUntrustedUserData("USER_QUESTION", cleanQuestion)}\n\nTRIP_SNAPSHOT:\n${wrapUntrustedUserData(
              "TRIP_SNAPSHOT",
              groundedTripJson
            )}`
          ),
          onDelta: (chunk) => params.onDelta?.(chunk),
          maxTokens: 2048,
          deadlineAt,
        });

        if (streamRes.ok) {
          return {
            answer: streamRes.fullText.trim(),
            providerUsed: streamRes.providerUsed,
            modelUsed: streamRes.modelUsed,
            fallbackUsed: false,
            reasonCode: null,
            fallbackReason: null,
            proposal: null,
            verifiedFactsReferenced,
            estimatesOrSuggestions: [],
            uncertainties,
          };
        }
        failureReasonCode = streamRes.reasonCode;
        failureDetail = streamRes.attemptsSummary;
      }
    }
  }

  // Deterministic grounded fallback (always succeeds cleanly with zero API keys or when quota exhausted)
  let answer = "";
  let proposal: AiAdvisorProposalPayload | null = null;

  if (mutationRequested) {
    const det = buildDeterministicProposal({ questionLower, trip });
    answer = det.answer;
    proposal = validateProposalIntegrity(det.proposal, trip);
  } else if (/(cost|budget|expense|spend|money|save)/i.test(questionLower)) {
    const drivers = budgetSummary.highestCostDrivers
      .map((d) => `${d.label} (${formatCurrency(d.amount, budgetSummary.currency)}, ${d.sharePercent}%)`)
      .join(", ");
    answer = budgetSummary.isOverBudget
      ? `Your estimated total (${formatCurrency(budgetSummary.estimatedTotalCost, budgetSummary.currency)}) exceeds your target budget by ${formatCurrency(budgetSummary.overBudgetAmount, budgetSummary.currency)}. Largest drivers: ${drivers || "Accommodation & Food"}. Ask me "make day 2 cheaper" to preview instant savings.`
      : `Your trip is within budget (${formatCurrency(budgetSummary.estimatedTotalCost, budgetSummary.currency)} vs ${formatCurrency(budgetSummary.totalBudget, budgetSummary.currency)}, leaving ${formatCurrency(budgetSummary.remainingBudget, budgetSummary.currency)} buffer). Top categories: ${drivers || "Accommodation & Food"}.`;
  } else if (/(busy|pace|relax|heavy|schedule|first|start|order)/i.test(questionLower)) {
    const firstSight =
      trip.days[0]?.activities.find((a) => a.category !== "RESTAURANT") ??
      trip.days[0]?.activities[0];
    answer = firstSight
      ? `Day 1 begins with "${firstSight.title}" (${firstSight.startTime}–${firstSight.endTime}). Across ${trip.durationDays} day(s) you have ${totalStops} total stops (~${(totalStops / Math.max(1, trip.days.length)).toFixed(1)}/day). You can ask me "add a relaxed evening" or "swap an activity" to preview edits.`
      : `Your trip currently has 0 stops scheduled—use Add Activity to start planning.`;
  } else if (/(carry|pack|weather|wear|tip)/i.test(questionLower)) {
    answer = `For ${trip.destinationName} (${trip.durationDays} days, ${trip.travellersCount} travellers), pack comfortable walking shoes, modest attire if visiting temples/shrines, refillable water, and verify local weather and monument entry timings via Google Maps before leaving.`;
  } else {
    answer = `Grounded summary for ${trip.destinationName}: ${trip.durationDays} day(s), ${totalStops} planned stops, target budget ${formatCurrency(budgetSummary.totalBudget, budgetSummary.currency)} (est. ${formatCurrency(budgetSummary.estimatedTotalCost, budgetSummary.currency)}). Ask me to "make day 2 cheaper", "swap this activity", or "add a relaxed evening" to preview safe changes.`;
  }

  if (params.onDelta) {
    for (const part of answer.split(/(\s+)/)) {
      if (part) params.onDelta(part);
    }
  }

  const fallbackReason = failureDetail
    ? `${describeAiReasonCode(failureReasonCode)} [${failureDetail}]`
    : describeAiReasonCode(failureReasonCode);

  return {
    answer,
    providerUsed: "rule-based",
    modelUsed: "TravelMate-GroundedFallback-v1",
    fallbackUsed: true,
    reasonCode: failureReasonCode,
    fallbackReason,
    proposal,
    verifiedFactsReferenced,
    estimatesOrSuggestions: proposal ? [proposal.summary] : [],
    uncertainties,
  };
}

export async function applyAdvisorProposalToTrip(params: {
  tripId: string;
  userId: string;
  proposal: AiAdvisorProposalPayload;
}): Promise<{ appliedCount: number } | null> {
  const snapshot = await loadGroundedTripSnapshot({
    tripId: params.tripId,
    userId: params.userId,
  });
  if (!snapshot) return null;

  const { trip } = snapshot;
  const validated = validateProposalIntegrity(params.proposal, trip);
  if (!validated) return null;

  let appliedCount = 0;

  await prisma.$transaction(async (tx) => {
    for (const op of validated.operations) {
      if (op.op === "UPDATE_ACTIVITY") {
        await tx.itineraryActivity.updateMany({
          where: { id: op.activityId, day: { tripId: trip.id } },
          data: {
            title: op.newTitle,
            description: op.newDescription,
            estimatedCost: op.newEstimatedCost,
            ...(op.newStartTime ? { startTime: op.newStartTime } : {}),
            ...(op.newEndTime ? { endTime: op.newEndTime } : {}),
            sourceType: "USER_CUSTOM",
          },
        });
        appliedCount += 1;
      } else if (op.op === "ADD_ACTIVITY") {
        const day = trip.days.find((d) => d.id === op.dayId);
        if (!day) continue;
        await tx.itineraryActivity.create({
          data: {
            dayId: day.id,
            orderIndex: day.activities.length,
            period: op.period,
            category: op.category,
            title: op.title,
            description: op.description,
            startTime: op.startTime,
            endTime: op.endTime,
            durationMinutes: op.durationMinutes,
            estimatedCost: op.estimatedCost,
            costBasis: "Advisor suggestion confirmed by traveller",
            sourceType: "USER_CUSTOM",
            isVerifiedPlace: false,
            cuisineType: op.cuisineType ?? null,
          },
        });
        appliedCount += 1;
      } else if (op.op === "UPDATE_EXPENSE") {
        await tx.tripExpense.updateMany({
          where: { tripId: trip.id, category: op.category },
          data: {
            userEditedAmount: op.newEstimatedAmount,
            isUserOverride: true,
            notes: op.newNotes,
          },
        });
        appliedCount += 1;
      }
    }

    await tx.travelAssistantMessage.create({
      data: {
        tripId: trip.id,
        role: "ASSISTANT",
        content: `Applied confirmed update: ${validated.summary}.`,
      },
    });
  });

  return { appliedCount };
}
