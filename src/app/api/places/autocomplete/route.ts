import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth/guards";
import { checkRateLimit, getClientIpFromHeaders } from "@/lib/auth/rate-limit";
import { autocompleteDestinations, GoogleIntegrationError } from "@/lib/google/places";

const autocompleteRequestSchema = z.object({
  input: z.string().trim().min(2, "Enter at least 2 characters.").max(120),
  regionOnly: z.boolean().optional().default(true),
});

export async function POST(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const ip = getClientIpFromHeaders(request.headers);
  const rate = checkRateLimit({
    key: `places-ac:${auth.user.id}:${ip}`,
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Location search rate limit exceeded. Please pause briefly." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = autocompleteRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid search input." },
      { status: 400 }
    );
  }

  try {
    const suggestions = await autocompleteDestinations(parsed.data.input, {
      regionTypesOnly: parsed.data.regionOnly,
    });
    return NextResponse.json({
      suggestions,
      attribution: "Powered by Google",
    });
  } catch (err) {
    if (err instanceof GoogleIntegrationError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: "Failed to search places right now." },
      { status: 502 }
    );
  }
}
