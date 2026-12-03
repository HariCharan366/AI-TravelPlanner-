import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { hash } from "@node-rs/argon2";
import { closePrismaForTests, prisma } from "../src/lib/prisma";
import { getConfiguredAiProviders } from "../src/lib/ai/providers/adapters";
import { generateAndSaveTrip } from "../src/lib/planner/generator";
import type { CreateTripInput, TravelStyle } from "../src/lib/validation/trip";

type CurrencyCode = CreateTripInput["currency"];
type TravelInterest = CreateTripInput["interests"][number];

interface LiveBenchmarkSpec {
  id: string;
  destinationName: string;
  destinationPlaceId?: string;
  originName?: string;
  departureDate: string;
  returnDate: string;
  travellersCount: number;
  totalBudget: number;
  currency: CurrencyCode;
  travelStyle: TravelStyle;
  interests: TravelInterest[];
  additionalPreferences?: string;
}

export interface LiveCaseResult {
  index: number;
  id: string;
  destinationName: string;
  durationDays: number;
  totalBudget: number;
  currency: CurrencyCode;
  latencyMs: number;
  providerUsed: string;
  model: string;
  retriesCount: number;
  criticPassed: boolean;
  fallbackUsed: boolean;
  cacheHit: boolean;
  firstPassValid: boolean;
  validAfterRetryOrReplan: boolean;
  errorCode: string | null;
  criticIssues: string[];
  errorMessage?: string;
}

export interface LiveMetricsReport {
  runDate: string;
  mode: "live";
  configuredProviders: Array<{ id: string; model: string; fallbackModels?: string[] }>;
  totalRequests: number;
  firstPassValidCount: number;
  firstPassValidityRatePercent: number;
  validAfterRetryOrReplanCount: number;
  validityAfterRetryReplanPercent: number;
  recoveredViaRetryOrReplanCount: number;
  averageLatencyMs: number;
  p95LatencyMs: number;
  minLatencyMs: number;
  maxLatencyMs: number;
  providerDistribution: Record<string, number>;
  fallbackCount: number;
  fallbackRatePercent: number;
  failureCount: number;
  failures: Array<{
    index: number;
    id: string;
    destinationName: string;
    errorCode: string | null;
    criticIssues: string[];
    message: string;
  }>;
  cases: LiveCaseResult[];
}

const LIVE_CASES: LiveBenchmarkSpec[] = [
  {
    id: "jaipur-culture-2d",
    destinationName: "Jaipur, Rajasthan, India",
    destinationPlaceId: "curated:jaipur-india",
    originName: "Delhi, India",
    departureDate: "2027-02-05",
    returnDate: "2027-02-06",
    travellersCount: 2,
    totalBudget: 25000,
    currency: "INR",
    travelStyle: "MODERATE",
    interests: ["History", "Culture", "Architecture"],
    additionalPreferences: "Prefer morning fort visits",
  },
  {
    id: "goa-culture-3d",
    destinationName: "Goa, India",
    destinationPlaceId: "curated:goa-india",
    originName: "Pune, India",
    departureDate: "2027-02-12",
    returnDate: "2027-02-14",
    travellersCount: 2,
    totalBudget: 48000,
    currency: "INR",
    travelStyle: "MODERATE",
    interests: ["Culture", "Food", "Relaxation"],
    additionalPreferences: "Include Latin Quarter heritage walk",
  },
  {
    id: "guntur-tight-3d",
    destinationName: "Guntur, Andhra Pradesh, India",
    destinationPlaceId: "curated:guntur-india",
    originName: "Vijayawada, India",
    departureDate: "2027-02-19",
    returnDate: "2027-02-21",
    travellersCount: 2,
    totalBudget: 5000,
    currency: "INR",
    travelStyle: "BUDGET",
    interests: ["Religious or heritage sites", "History", "Food"],
    additionalPreferences: "Clean low cost lodges and vegetarian tiffins",
  },
  {
    id: "vijayawada-heritage-2d",
    destinationName: "Vijayawada, Andhra Pradesh, India",
    destinationPlaceId: "curated:vijayawada-india",
    originName: "Sattenapalli, India",
    departureDate: "2027-02-26",
    returnDate: "2027-02-27",
    travellersCount: 2,
    totalBudget: 6500,
    currency: "INR",
    travelStyle: "BUDGET",
    interests: ["Religious or heritage sites", "History"],
    additionalPreferences: "Avoid shopping stops",
  },
  {
    id: "kochi-coastal-3d",
    destinationName: "Kochi, Kerala, India",
    destinationPlaceId: "curated:kochi-india",
    originName: "Bengaluru, India",
    departureDate: "2027-03-04",
    returnDate: "2027-03-06",
    travellersCount: 2,
    totalBudget: 32000,
    currency: "INR",
    travelStyle: "MODERATE",
    interests: ["Culture", "Nature", "Food"],
  },
  {
    id: "varanasi-ghats-3d",
    destinationName: "Varanasi, Uttar Pradesh, India",
    destinationPlaceId: "curated:varanasi-india",
    originName: "Lucknow, India",
    departureDate: "2027-03-11",
    returnDate: "2027-03-13",
    travellersCount: 2,
    totalBudget: 19000,
    currency: "INR",
    travelStyle: "BUDGET",
    interests: ["Religious or heritage sites", "History", "Culture"],
  },
  {
    id: "udaipur-lakes-3d",
    destinationName: "Udaipur, Rajasthan, India",
    destinationPlaceId: "curated:udaipur-india",
    departureDate: "2027-03-18",
    returnDate: "2027-03-20",
    travellersCount: 2,
    totalBudget: 42000,
    currency: "INR",
    travelStyle: "MODERATE",
    interests: ["Architecture", "Relaxation", "Culture"],
  },
  {
    id: "mysuru-family-2d",
    destinationName: "Mysuru, Karnataka, India",
    destinationPlaceId: "curated:mysuru-india",
    originName: "Bengaluru, India",
    departureDate: "2027-03-25",
    returnDate: "2027-03-26",
    travellersCount: 4,
    totalBudget: 24000,
    currency: "INR",
    travelStyle: "BUDGET",
    interests: ["History", "Architecture", "Food"],
    additionalPreferences: "Family-friendly pacing",
  },
  {
    id: "kyoto-heritage-3d",
    destinationName: "Kyoto, Japan",
    destinationPlaceId: "curated:kyoto-japan",
    departureDate: "2027-04-02",
    returnDate: "2027-04-04",
    travellersCount: 2,
    totalBudget: 110000,
    currency: "INR",
    travelStyle: "MODERATE",
    interests: ["Culture", "History", "Food"],
  },
  {
    id: "bangkok-budget-4d",
    destinationName: "Bangkok, Thailand",
    destinationPlaceId: "curated:bangkok-thailand",
    departureDate: "2027-04-09",
    returnDate: "2027-04-12",
    travellersCount: 2,
    totalBudget: 950,
    currency: "USD",
    travelStyle: "BUDGET",
    interests: ["Food", "Culture", "Architecture"],
  },
  {
    id: "bali-nature-4d",
    destinationName: "Ubud, Bali, Indonesia",
    destinationPlaceId: "curated:bali-indonesia",
    departureDate: "2027-04-16",
    returnDate: "2027-04-19",
    travellersCount: 2,
    totalBudget: 1200,
    currency: "USD",
    travelStyle: "MODERATE",
    interests: ["Nature", "Relaxation", "Culture"],
  },
  {
    id: "singapore-urban-3d",
    destinationName: "Singapore",
    destinationPlaceId: "curated:singapore",
    departureDate: "2027-04-23",
    returnDate: "2027-04-25",
    travellersCount: 2,
    totalBudget: 1800,
    currency: "SGD",
    travelStyle: "MODERATE",
    interests: ["Architecture", "Food", "Nature"],
  },
  {
    id: "dubai-luxury-4d",
    destinationName: "Dubai, UAE",
    destinationPlaceId: "curated:dubai-uae",
    departureDate: "2027-05-01",
    returnDate: "2027-05-04",
    travellersCount: 2,
    totalBudget: 2600,
    currency: "USD",
    travelStyle: "LUXURY",
    interests: ["Architecture", "Shopping", "Adventure"],
  },
  {
    id: "paris-art-4d",
    destinationName: "Paris, France",
    destinationPlaceId: "curated:paris-france",
    departureDate: "2027-05-08",
    returnDate: "2027-05-11",
    travellersCount: 2,
    totalBudget: 2200,
    currency: "EUR",
    travelStyle: "MODERATE",
    interests: ["Architecture", "History", "Food"],
  },
  {
    id: "rome-ancient-3d",
    destinationName: "Rome, Italy",
    destinationPlaceId: "curated:rome-italy",
    departureDate: "2027-05-15",
    returnDate: "2027-05-17",
    travellersCount: 2,
    totalBudget: 1650,
    currency: "EUR",
    travelStyle: "MODERATE",
    interests: ["History", "Architecture", "Food"],
  },
  {
    id: "london-solo-3d",
    destinationName: "London, United Kingdom",
    destinationPlaceId: "curated:london-uk",
    departureDate: "2027-05-22",
    returnDate: "2027-05-24",
    travellersCount: 1,
    totalBudget: 1100,
    currency: "GBP",
    travelStyle: "MODERATE",
    interests: ["History", "Culture"],
  },
  {
    id: "lisbon-osm-3d",
    destinationName: "Lisbon, Portugal",
    departureDate: "2027-06-03",
    returnDate: "2027-06-05",
    travellersCount: 2,
    totalBudget: 1300,
    currency: "EUR",
    travelStyle: "BUDGET",
    interests: ["History", "Food", "Culture"],
    additionalPreferences: "Prefer scenic tram corridors",
  },
  {
    id: "manali-mountains-4d",
    destinationName: "Manali, Himachal Pradesh, India",
    destinationPlaceId: "curated:manali-india",
    originName: "Chandigarh, India",
    departureDate: "2027-06-11",
    returnDate: "2027-06-14",
    travellersCount: 4,
    totalBudget: 40000,
    currency: "INR",
    travelStyle: "BUDGET",
    interests: ["Nature", "Adventure"],
  },
  {
    id: "rishikesh-river-2d",
    destinationName: "Rishikesh, Uttarakhand, India",
    destinationPlaceId: "curated:rishikesh-india",
    originName: "Delhi, India",
    departureDate: "2027-06-19",
    returnDate: "2027-06-20",
    travellersCount: 2,
    totalBudget: 12000,
    currency: "INR",
    travelStyle: "BUDGET",
    interests: ["Nature", "Adventure", "Relaxation"],
  },
  {
    id: "hanoi-osm-3d",
    destinationName: "Hanoi, Vietnam",
    departureDate: "2027-06-26",
    returnDate: "2027-06-28",
    travellersCount: 2,
    totalBudget: 750,
    currency: "USD",
    travelStyle: "BUDGET",
    interests: ["Food", "History", "Culture"],
    additionalPreferences: "Walkable Old Quarter focus",
  },
];

function computeDurationDays(dep: string, ret: string): number {
  const start = new Date(`${dep}T00:00:00.000Z`).getTime();
  const end = new Date(`${ret}T00:00:00.000Z`).getTime();
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

function computeP95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.95 * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

export function assertLocalDatabaseUrl(): void {
  const dbUrl = process.env.DATABASE_URL?.trim() ?? "";
  if (!dbUrl) {
    console.error("REFUSED: DATABASE_URL is not set. Benchmarks only run against local Postgres.");
    process.exit(1);
  }
  let host = "";
  try {
    host = new URL(dbUrl).hostname.toLowerCase();
  } catch {
    console.error("REFUSED: DATABASE_URL is malformed. Refusing to run benchmark.");
    process.exit(1);
  }
  if (/neon\.tech|vercel|supabase/i.test(host)) {
    console.error(
      `REFUSED: DATABASE_URL points to a production/cloud host (${host}). Refusing to write benchmark data outside local Postgres.`
    );
    process.exit(1);
  }
  if (host !== "localhost" && host !== "127.0.0.1" && host !== "::1") {
    console.error(
      `REFUSED: DATABASE_URL host (${host}) is not localhost/127.0.0.1. Refusing non-local database run.`
    );
    process.exit(1);
  }
}

export async function runLiveAiBenchmark(): Promise<LiveMetricsReport> {
  assertLocalDatabaseUrl();
  const configured = getConfiguredAiProviders();
  if (configured.length === 0) {
    console.error(
      [
        "ERROR: Cannot run live AI benchmark because zero free AI provider keys are set in .env.",
        "Configure at least one free provider in .env (GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, or CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN) and re-run.",
        "Exiting without writing docs/metrics-live.json or generating fake metrics.",
      ].join("\n")
    );
    await closePrismaForTests();
    process.exit(1);
  }

  console.log(
    `Starting LIVE AI benchmark (${LIVE_CASES.length} varied trips) with configured providers: ${configured
      .map((p) => `${p.id}(${p.model})`)
      .join(", ")}`
  );

  // Clear existing response cache entries created prior to benchmark so every request tests live inference cleanly.
  await prisma.aiResponseCache.deleteMany({}).catch(() => {});

  const pwHash = await hash("LiveBenchPass#2026");
  const createdUserIds: string[] = [];
  const results: LiveCaseResult[] = [];
  const providerDistribution: Record<string, number> = {};

  try {
    // Spread across 4 ephemeral users so the per-user anti-spam limit (8 trips / 10 min) never artificially forces fallback.
    for (let group = 0; group < 4; group++) {
      const user = await prisma.user.create({
        data: {
          name: `Live Benchmark Runner ${group + 1}`,
          email: `live-bench-${Date.now()}-${group}@example.com`,
          passwordHash: pwHash,
          emailVerifiedAt: new Date(),
        },
        select: { id: true },
      });
      createdUserIds.push(user.id);
    }

    for (let i = 0; i < LIVE_CASES.length; i++) {
      const spec = LIVE_CASES[i]!;
      const durationDays = computeDurationDays(spec.departureDate, spec.returnDate);
      const userId = createdUserIds[i % createdUserIds.length]!;
      const started = performance.now();

      try {
        const saved = await generateAndSaveTrip({
          userId,
          input: {
            destinationName: spec.destinationName,
            destinationPlaceId: spec.destinationPlaceId ?? "",
            originName: spec.originName ?? "",
            originPlaceId: "",
            departureDate: spec.departureDate,
            returnDate: spec.returnDate,
            travellersCount: spec.travellersCount,
            totalBudget: spec.totalBudget,
            currency: spec.currency,
            travelStyle: spec.travelStyle,
            interests: spec.interests,
            additionalPreferences: spec.additionalPreferences ?? "",
            idempotencyKey: `live-bench-${Date.now()}-${i}`,
          },
        });

        const latencyMs = Math.round(performance.now() - started);
        const meta = await prisma.tripGenerationMetadata.findFirst({
          where: { tripId: saved.tripId, generationType: "FULL_TRIP" },
          orderBy: { createdAt: "desc" },
        });

        const providerUsed = meta?.providerUsed ?? "rule-based";
        const model = meta?.model ?? "unknown";
        const retriesCount = meta?.retriesCount ?? 0;
        const criticPassed = meta?.criticPassed ?? false;
        const fallbackUsed = meta?.fallbackUsed ?? true;
        const cacheHit = meta?.cacheHit ?? false;
        const errorCode = meta?.errorCode ?? null;
        const criticIssues = meta?.criticIssues ?? [];

        const firstPassValid = !fallbackUsed && criticPassed && retriesCount === 0;
        const validAfterRetryOrReplan = !fallbackUsed && criticPassed;

        providerDistribution[providerUsed] = (providerDistribution[providerUsed] ?? 0) + 1;

        const row: LiveCaseResult = {
          index: i + 1,
          id: spec.id,
          destinationName: spec.destinationName,
          durationDays,
          totalBudget: spec.totalBudget,
          currency: spec.currency,
          latencyMs,
          providerUsed,
          model,
          retriesCount,
          criticPassed,
          fallbackUsed,
          cacheHit,
          firstPassValid,
          validAfterRetryOrReplan,
          errorCode,
          criticIssues,
        };
        results.push(row);
        console.log(
          `[${i + 1}/${LIVE_CASES.length}] ${spec.id} -> provider=${providerUsed} retries=${retriesCount} fallback=${fallbackUsed} ${latencyMs}ms`
        );
      } catch (err) {
        const latencyMs = Math.round(performance.now() - started);
        const message = err instanceof Error ? err.message : String(err);
        providerDistribution["error"] = (providerDistribution["error"] ?? 0) + 1;
        results.push({
          index: i + 1,
          id: spec.id,
          destinationName: spec.destinationName,
          durationDays,
          totalBudget: spec.totalBudget,
          currency: spec.currency,
          latencyMs,
          providerUsed: "error",
          model: "none",
          retriesCount: 0,
          criticPassed: false,
          fallbackUsed: true,
          cacheHit: false,
          firstPassValid: false,
          validAfterRetryOrReplan: false,
          errorCode: "UNHANDLED_EXCEPTION",
          criticIssues: [],
          errorMessage: message,
        });
        console.error(`[${i + 1}/${LIVE_CASES.length}] ${spec.id} FAILED: ${message}`);
      }
    }
  } finally {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    }
    await prisma.aiResponseCache.deleteMany({}).catch(() => {});
    await closePrismaForTests();
  }

  const totalRequests = results.length;
  const firstPassValidCount = results.filter((r) => r.firstPassValid).length;
  const validAfterRetryOrReplanCount = results.filter((r) => r.validAfterRetryOrReplan).length;
  const recoveredViaRetryOrReplanCount = Math.max(
    0,
    validAfterRetryOrReplanCount - firstPassValidCount
  );
  const fallbackCount = results.filter((r) => r.fallbackUsed).length;
  const latencies = results.map((r) => r.latencyMs);
  const averageLatencyMs =
    totalRequests > 0
      ? Math.round(latencies.reduce((sum, n) => sum + n, 0) / totalRequests)
      : 0;

  const failures = results
    .filter((r) => r.providerUsed === "error" || r.fallbackUsed || !r.criticPassed)
    .map((r) => ({
      index: r.index,
      id: r.id,
      destinationName: r.destinationName,
      errorCode: r.errorCode,
      criticIssues: r.criticIssues,
      message:
        r.errorMessage ??
        (r.criticIssues.length > 0
          ? `Fallback after critic issues: ${r.criticIssues.join("; ")}`
          : `Fell back to built-in planner (${r.errorCode ?? "PROVIDER_UNAVAILABLE"})`),
    }));

  const report: LiveMetricsReport = {
    runDate: new Date().toISOString(),
    mode: "live",
    configuredProviders: configured.map((p) => ({
      id: p.id,
      model: p.model,
      fallbackModels: p.fallbackModels ?? [],
    })),
    totalRequests,
    firstPassValidCount,
    firstPassValidityRatePercent:
      totalRequests > 0 ? Number(((firstPassValidCount / totalRequests) * 100).toFixed(1)) : 0,
    validAfterRetryOrReplanCount,
    validityAfterRetryReplanPercent:
      totalRequests > 0
        ? Number(((validAfterRetryOrReplanCount / totalRequests) * 100).toFixed(1))
        : 0,
    recoveredViaRetryOrReplanCount,
    averageLatencyMs,
    p95LatencyMs: computeP95(latencies),
    minLatencyMs: latencies.length > 0 ? Math.min(...latencies) : 0,
    maxLatencyMs: latencies.length > 0 ? Math.max(...latencies) : 0,
    providerDistribution,
    fallbackCount,
    fallbackRatePercent:
      totalRequests > 0 ? Number(((fallbackCount / totalRequests) * 100).toFixed(1)) : 0,
    failureCount: failures.length,
    failures,
    cases: results,
  };

  const outPath = path.join(process.cwd(), "docs", "metrics-live.json");
  await fs.writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`Saved live AI metrics to ${outPath}`);
  console.log(
    JSON.stringify(
      {
        runDate: report.runDate,
        totalRequests: report.totalRequests,
        firstPassValidityRatePercent: report.firstPassValidityRatePercent,
        validityAfterRetryReplanPercent: report.validityAfterRetryReplanPercent,
        averageLatencyMs: report.averageLatencyMs,
        p95LatencyMs: report.p95LatencyMs,
        providerDistribution: report.providerDistribution,
        fallbackRatePercent: report.fallbackRatePercent,
        failureCount: report.failureCount,
      },
      null,
      2
    )
  );

  return report;
}

const isDirectEntry =
  typeof process.argv[1] === "string" &&
  path.basename(process.argv[1]).toLowerCase() === "measure-live-ai.ts";

if (isDirectEntry) {
  runLiveAiBenchmark().catch((err) => {
    console.error("Live AI benchmark failed:", err);
    process.exit(1);
  });
}
