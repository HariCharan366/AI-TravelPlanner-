import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { applyAdvisorProposalToTrip } from "@/lib/ai/advisor";
import { aiAdvisorProposalPayloadSchema } from "@/lib/ai/schemas";

const applyAdvisorSchema = z.object({
  proposal: aiAdvisorProposalPayloadSchema,
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tripId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rate = checkRateLimit({
    key: `assistant-apply:${auth.user.id}`,
    limit: 30,
    windowMs: 10 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many change requests. Please pause briefly and try again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const { tripId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = applyAdvisorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid advisor proposal payload." },
      { status: 400 }
    );
  }

  const applied = await applyAdvisorProposalToTrip({
    tripId,
    userId: auth.user.id,
    proposal: parsed.data.proposal,
  });

  if (!applied) {
    return NextResponse.json(
      { error: "Proposal references invalid or outdated trip items. Please ask again." },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    appliedCount: applied.appliedCount,
    summary: parsed.data.proposal.summary,
  });
}
