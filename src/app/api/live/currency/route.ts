import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { getCurrencyRates } from "@/lib/live/currency";
import { SUPPORTED_CURRENCIES } from "@/lib/utils";

const currencyCodes = SUPPORTED_CURRENCIES.map((c) => c.code) as [string, ...string[]];

const querySchema = z.object({
  base: z.enum(currencyCodes).default("INR"),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rate = checkRateLimit({
    key: `live-currency:${auth.user.id}`,
    limit: 60,
    windowMs: 10 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "FX rate rate-limit reached briefly." },
      { status: 429 }
    );
  }

  const rawBase = (request.nextUrl.searchParams.get("base") ?? "INR").toUpperCase();
  const parsed = querySchema.safeParse({ base: rawBase });
  if (!parsed.success) {
    return NextResponse.json({ error: "Unsupported base currency." }, { status: 400 });
  }

  const fx = await getCurrencyRates(parsed.data.base);
  return NextResponse.json({ ok: true, fx });
}
