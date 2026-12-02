import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { assistantQuestionSchema } from "@/lib/validation/trip";
import { answerTripAssistantQuestion } from "@/lib/planner/assistant";

export const maxDuration = 45;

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
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const rate = checkRateLimit({
    key: `assistant:${auth.user.id}`,
    limit: 40,
    windowMs: 10 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many advisor requests briefly. Please wait a minute." },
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

  const wantsStream =
    parsed.data.stream === true ||
    request.headers.get("accept")?.includes("text/event-stream");

  if (wantsStream) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const sendEvent = (payload: unknown) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        };

        try {
          const result = await answerTripAssistantQuestion({
            tripId,
            userId: auth.user.id,
            question: parsed.data.question,
            onDelta: (text) => sendEvent({ type: "delta", text }),
          });

          if (!result) {
            sendEvent({ type: "error", error: "Trip not found." });
            controller.close();
            return;
          }

          const nowIso = new Date().toISOString();
          sendEvent({
            type: "done",
            ok: true,
            userMessage: {
              id: result.userMessageId,
              role: "USER" as const,
              content: parsed.data.question,
              createdAt: nowIso,
            },
            assistantMessage: {
              id: result.assistantMessageId,
              role: "ASSISTANT" as const,
              content: result.formattedMessage,
              createdAt: nowIso,
            },
            structured: result.response,
            proposal: result.proposal,
            providerUsed: result.providerUsed,
            modelUsed: result.modelUsed,
            fallbackUsed: result.fallbackUsed,
            reasonCode: result.reasonCode,
            fallbackReason: result.fallbackReason,
          });
        } catch {
          sendEvent({
            type: "error",
            error: "Unable to process your question right now.",
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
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
      proposal: result.proposal,
      providerUsed: result.providerUsed,
      modelUsed: result.modelUsed,
      fallbackUsed: result.fallbackUsed,
      reasonCode: result.reasonCode,
      fallbackReason: result.fallbackReason,
    });
  } catch (err) {
    console.error("Trip advisor error:", err);
    return NextResponse.json(
      { error: "Trip Advisor could not answer right now. Please retry shortly." },
      { status: 500 }
    );
  }
}
