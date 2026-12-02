import { prisma } from "@/lib/prisma";
import { runGroundedAdvisor } from "@/lib/ai/advisor";
import type { AiAdvisorProposalPayload } from "@/lib/ai/schemas";

export interface TripAdvisorResponse {
  answer: string;
  verifiedFactsReferenced: string[];
  estimatesOrSuggestions: string[];
  uncertainties: string[];
}

export async function answerTripAssistantQuestion(params: {
  tripId: string;
  userId: string;
  question: string;
  onDelta?: (chunk: string) => void;
}): Promise<{
  response: TripAdvisorResponse;
  formattedMessage: string;
  userMessageId: string;
  assistantMessageId: string;
  proposal: AiAdvisorProposalPayload | null;
  providerUsed: string;
  modelUsed: string;
  fallbackUsed: boolean;
  reasonCode: string | null;
  fallbackReason: string | null;
} | null> {
  const result = await runGroundedAdvisor({
    tripId: params.tripId,
    userId: params.userId,
    question: params.question,
    onDelta: params.onDelta,
  });

  if (!result) {
    return null;
  }

  const estimates =
    result.estimatesOrSuggestions.length > 0
      ? result.estimatesOrSuggestions
      : [
          result.proposal
            ? result.proposal.summary
            : "Ask 'make day 2 cheaper', 'swap this activity', or 'add a relaxed evening' to preview grounded changes before applying.",
        ];

  const structured: TripAdvisorResponse = {
    answer: result.answer,
    verifiedFactsReferenced: result.verifiedFactsReferenced,
    estimatesOrSuggestions: estimates,
    uncertainties: result.uncertainties,
  };

  const formattedMessage = [
    structured.answer,
    `Saved Trip Facts:\n${structured.verifiedFactsReferenced.map((f) => `- ${f}`).join("\n")}`,
    `Estimates & Suggestions:\n${structured.estimatesOrSuggestions.map((s) => `- ${s}`).join("\n")}`,
    `Verify Externally:\n${structured.uncertainties.map((u) => `- ${u}`).join("\n")}`,
  ].join("\n\n");

  const [userMsg, assistantMsg] = await prisma.$transaction([
    prisma.travelAssistantMessage.create({
      data: {
        tripId: params.tripId,
        role: "USER",
        content: params.question.trim(),
      },
      select: { id: true },
    }),
    prisma.travelAssistantMessage.create({
      data: {
        tripId: params.tripId,
        role: "ASSISTANT",
        content: formattedMessage,
      },
      select: { id: true },
    }),
  ]);

  return {
    response: structured,
    formattedMessage,
    userMessageId: userMsg.id,
    assistantMessageId: assistantMsg.id,
    proposal: result.proposal,
    providerUsed: result.providerUsed,
    modelUsed: result.modelUsed,
    fallbackUsed: result.fallbackUsed,
    reasonCode: result.reasonCode,
    fallbackReason: result.fallbackReason,
  };
}
