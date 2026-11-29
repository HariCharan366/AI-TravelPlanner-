import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertTripOwnership, requireApiUser, requireVerifiedApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { assistantQuestionSchema } from "@/lib/validation/trip";
import { answerTripAssistantQuestion } from "@/lib/ai/assistant";
import { OpenAiIntegrationError } from "@/lib/ai/openai";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ tripId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const messages = await prisma.travelAssistantMessage.findMany({
    where: { tripId },
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json({
    messages: messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      createdAt: m.createdAt.toISOString(),
    })),
  });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tripId: string }> }
) {
  const auth = await requireVerifiedApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const rate = checkRateLimit({
    key: `assistant:${auth.user.id}`,
    limit: 30,
    windowMs: 10 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Assistant message limit reached temporarily. Please wait a few minutes." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = assistantQuestionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Please enter a valid question." },
      { status: 400 }
    );
  }

  try {
    const result = await answerTripAssistantQuestion({
      tripId,
      userId: auth.user.id,
      question: parsed.data.question,
    });
    if (!result) {
      return NextResponse.json({ error: "Trip not found." }, { status: 404 });
    }

    return NextResponse.json({
      ok: true,
      userMessage: {
        id: result.userMessageId,
        role: "USER" as const,
        content: parsed.data.question,
        createdAt: new Date().toISOString(),
      },
      assistantMessage: {
        id: result.assistantMessageId,
        role: "ASSISTANT" as const,
        content: result.formattedMessage,
        createdAt: new Date().toISOString(),
      },
      structured: result.response,
    });
  } catch (err) {
    if (err instanceof OpenAiIntegrationError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }
    console.error("Travel assistant error:", err);
    return NextResponse.json(
      { error: "Travel assistant could not answer right now. Please retry shortly." },
      { status: 500 }
    );
  }
}
