import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePrismaForTests, prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth/password";
import { estimateBudgetByStyle } from "@/lib/budget/style-estimates";
import { generateAndSaveTrip, INTERNAL_PLANNER_VERSION } from "@/lib/planner/generator";

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)("Free Trip Generation PostgreSQL persistence & idempotency", () => {
  const testEmail = `trip-gen-${Date.now()}@example.com`;
  let userId = "";
  const savedEnv = { ...process.env };

  beforeAll(async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.CLOUDFLARE_API_TOKEN;
    const user = await prisma.user.create({
      data: {
        name: "Trip Generator Test User",
        email: testEmail,
        passwordHash: await hashPassword("Password123!"),
        emailVerifiedAt: new Date(),
      },
    });
    userId = user.id;
  });

  afterAll(async () => {
    process.env = { ...savedEnv };
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => { });
    }
    await closePrismaForTests();
  });

  it("generates and persists a 2-day curated trip with 7 expense categories and deduplicates idempotencyKey", async () => {
    const input = {
      destinationName: "Jaipur, Rajasthan, India",
      destinationPlaceId: "curated:jaipur-india",
      originName: "Hyderabad, India",
      originPlaceId: "",
      departureDate: "2026-09-10",
      returnDate: "2026-09-11",
      travellersCount: 2,
      totalBudget: 30000,
      currency: "INR" as const,
      travelStyle: "MODERATE" as const,
      interests: ["History" as const, "Architecture" as const, "Food" as const],
      additionalPreferences: "Prefer vegetarian restaurants",
      idempotencyKey: `idem-${Date.now()}`,
    };

    const first = await generateAndSaveTrip({ userId, input });
    expect(first.deduplicated).toBe(false);

    const savedTrip = await prisma.trip.findUnique({
      where: { id: first.tripId },
      include: {
        days: {
          orderBy: { dayNumber: "asc" },
          include: { activities: { orderBy: { orderIndex: "asc" } } },
        },
        expenses: true,
        generationMetadata: true,
      },
    });

    expect(savedTrip).not.toBeNull();
    expect(savedTrip?.days).toHaveLength(2);
    expect(savedTrip?.expenses).toHaveLength(7);
    expect(savedTrip?.generationMetadata[0]?.model).toBe(INTERNAL_PLANNER_VERSION);
    expect(savedTrip?.generationMetadata[0]?.providerUsed).toBe("rule-based");
    expect(savedTrip?.generationMetadata[0]?.fallbackUsed).toBe(true);
    expect(savedTrip?.generationMetadata[0]?.errorCode).toBe("missing_key");

    const allAttractionRefs = savedTrip!.days
      .flatMap((d) => d.activities)
      .filter((a) => a.category !== "RESTAURANT" && a.googlePlaceId)
      .map((a) => a.googlePlaceId);
    expect(new Set(allAttractionRefs).size).toBe(allAttractionRefs.length);

    // Repeating with same idempotencyKey returns existing trip cleanly and preserves generation telemetry
    const second = await generateAndSaveTrip({ userId, input });
    expect(second.deduplicated).toBe(true);
    expect(second.tripId).toBe(first.tripId);
    expect(second.providerUsed).toBe("rule-based");
    expect(second.modelUsed).toBe(INTERNAL_PLANNER_VERSION);
    expect(second.fallbackUsed).toBe(true);
    expect(second.reasonCode).toBe("missing_key");

    // Repeating with a DIFFERENT idempotencyKey within 2 minutes OR concurrently still deduplicates
    const [concurrentA, concurrentB] = await Promise.all([
      generateAndSaveTrip({
        userId,
        input: { ...input, idempotencyKey: `idem-concurrent-a-${Date.now()}` },
      }),
      generateAndSaveTrip({
        userId,
        input: { ...input, idempotencyKey: `idem-concurrent-b-${Date.now()}` },
      }),
    ]);
    expect(concurrentA.tripId).toBe(first.tripId);
    expect(concurrentB.tripId).toBe(first.tripId);
    expect(concurrentA.deduplicated).toBe(true);
    expect(concurrentB.deduplicated).toBe(true);

    const matchingCount = await prisma.trip.count({
      where: {
        userId,
        destinationPlaceId: "curated:jaipur-india",
      },
    });
    expect(matchingCount).toBe(1);
  });

  it("keeps tight ₹5,000 Guntur 3-day trip within budget, resolves plain city name, and records inter-stop distances", async () => {
    const tightInput = {
      destinationName: "Guntur",
      destinationPlaceId: "",
      originName: "Vijayawada",
      originPlaceId: "",
      departureDate: "2026-11-29",
      returnDate: "2026-12-01",
      travellersCount: 2,
      totalBudget: 5000,
      currency: "INR" as const,
      travelStyle: "MODERATE" as const,
      interests: [
        "Religious or heritage sites" as const,
        "History" as const,
        "Food" as const,
      ],
      additionalPreferences: "Clean low cost lodges, temples, and famous Guntur food",
      idempotencyKey: `idem-guntur-tight-${Date.now()}`,
    };

    const result = await generateAndSaveTrip({ userId, input: tightInput });
    const gunturTrip = await prisma.trip.findUnique({
      where: { id: result.tripId },
      include: {
        days: {
          orderBy: { dayNumber: "asc" },
          include: { activities: { orderBy: { orderIndex: "asc" } } },
        },
        expenses: true,
      },
    });

    expect(gunturTrip).not.toBeNull();
    expect(gunturTrip?.destinationPlaceId).toBe("curated:guntur-india");
    expect(gunturTrip?.days).toHaveLength(3);
    expect(gunturTrip?.expenses).toHaveLength(7);

    const totalEstimatedCost = gunturTrip!.expenses.reduce(
      (sum, item) => sum + Number(item.estimatedAmount),
      0
    );
    expect(totalEstimatedCost).toBeLessThanOrEqual(5000);

    const allActivities = gunturTrip!.days.flatMap((d) => d.activities);
    const hasTempleOrHeritage = allActivities.some(
      (a) =>
        /temple|stupa|fort|amaravati|kotappakonda|undavalli|mangalagiri/i.test(a.title)
    );
    expect(hasTempleOrHeritage).toBe(true);

    const hasStopDistance = allActivities.some(
      (a) => typeof a.travelDistanceMeters === "number" && a.travelDistanceMeters > 0
    );
    expect(hasStopDistance).toBe(true);

    const transportExp = gunturTrip!.expenses.find((e) => e.category === "LOCAL_TRANSPORT");
    expect(transportExp?.notes).toMatch(/Bus\/Train|APSRTC|MEMU|local/i);
  });

  it("assigns zero overnight hotel nights for same-day 1-day trip while keeping transit & food estimates", async () => {
    const oneDayInput = {
      destinationName: "Guntur",
      destinationPlaceId: "curated:guntur-india",
      originName: "Vijayawada",
      originPlaceId: "",
      departureDate: "2026-12-05",
      returnDate: "2026-12-05",
      travellersCount: 2,
      totalBudget: 2500,
      currency: "INR" as const,
      travelStyle: "BUDGET" as const,
      interests: ["Religious or heritage sites" as const, "Food" as const],
      additionalPreferences: "",
      idempotencyKey: `idem-guntur-1day-${Date.now()}`,
    };

    const res = await generateAndSaveTrip({ userId, input: oneDayInput });
    const trip1d = await prisma.trip.findUnique({
      where: { id: res.tripId },
      include: { expenses: true, days: true },
    });

    expect(trip1d?.days).toHaveLength(1);
    const accom = trip1d?.expenses.find((e) => e.category === "ACCOMMODATION");
    expect(Number(accom?.estimatedAmount)).toBe(0);
    expect(accom?.notes).toMatch(/0 .*night/i);

    const transport = trip1d?.expenses.find((e) => e.category === "LOCAL_TRANSPORT");
    expect(Number(transport?.estimatedAmount)).toBeGreaterThan(0);
    expect(transport?.notes).toMatch(/Train|Bus|Vijayawada/i);
  });

  it("fits Sattenapalli -> Vijayawada journey & preferred temple/heritage stops strictly within 2 days and saves point-to-point hop minutes", async () => {
    const sapInput = {
      destinationName: "Vijayawada, Andhra Pradesh, India",
      destinationPlaceId: "curated:vijayawada-india",
      originName: "Sattenapalli, Andhra Pradesh, India",
      originPlaceId: "hub:sattenapalli",
      departureDate: "2026-12-10",
      returnDate: "2026-12-11",
      travellersCount: 2,
      totalBudget: 6000,
      currency: "INR" as const,
      travelStyle: "BUDGET" as const,
      interests: ["Religious or heritage sites" as const, "History" as const],
      additionalPreferences: "Only temples and historic sites, avoid shopping",
      idempotencyKey: `idem-sap-vja-${Date.now()}`,
    };

    const res = await generateAndSaveTrip({ userId, input: sapInput });
    const trip = await prisma.trip.findUnique({
      where: { id: res.tripId },
      include: {
        days: {
          orderBy: { dayNumber: "asc" },
          include: { activities: { orderBy: { orderIndex: "asc" } } },
        },
        expenses: true,
      },
    });

    expect(trip?.days).toHaveLength(2);
    // Day 2 ends early enough to return from Vijayawada to Sattenapalli inside Day 2 (no 19:30 late dinner)
    const day2Acts = trip!.days[1]!.activities;
    const latestEndHour = Math.max(
      ...day2Acts.map((a) => Number(a.endTime.split(":")[0] ?? 0))
    );
    expect(latestEndHour).toBeLessThanOrEqual(19);

    // Only preferred heritage/temple/food stops, no shopping filler
    const allTitles = trip!.days.flatMap((d) => d.activities.map((a) => a.title));
    expect(allTitles.some((t) => /temple|caves|fort|stupa/i.test(t))).toBe(true);
    expect(allTitles.some((t) => /shopping|besant road|bazaar/i.test(t))).toBe(false);

    // Persisted stop-to-stop distance + transit minutes
    const withMinutes = trip!.days
      .flatMap((d) => d.activities)
      .some(
        (a) =>
          typeof a.travelDistanceMeters === "number" &&
          a.travelDistanceMeters > 0 &&
          typeof a.travelMinutesFromPrev === "number" &&
          a.travelMinutesFromPrev > 0
      );
    expect(withMinutes).toBe(true);
  });

  it("persists FLIGHT intercityTransportMode and reflects round-trip flight estimate + over-budget alert without hiding costs", async () => {
    const flightInput = {
      destinationName: "Goa, India",
      destinationPlaceId: "curated:goa-india",
      originName: "Hyderabad, India",
      originPlaceId: "hub:hyderabad",
      departureDate: "2026-12-10",
      returnDate: "2026-12-13",
      travellersCount: 2,
      totalBudget: 45000,
      currency: "INR" as const,
      travelStyle: "MODERATE" as const,
      intercityTransportMode: "FLIGHT" as const,
      interests: ["Beaches" as const, "Food" as const],
      additionalPreferences: "",
      idempotencyKey: `idem-hyd-goa-flight-${Date.now()}`,
    };

    const flightRes = await generateAndSaveTrip({ userId, input: flightInput });
    const flightTrip = await prisma.trip.findUnique({
      where: { id: flightRes.tripId },
      include: {
        expenses: true,
        days: {
          orderBy: { dayNumber: "asc" },
          include: { activities: { orderBy: { orderIndex: "asc" } } },
        },
      },
    });

    expect(flightTrip?.intercityTransportMode).toBe("FLIGHT");
    const flightTransport = flightTrip!.expenses.find((e) => e.category === "LOCAL_TRANSPORT");
    expect(Number(flightTransport?.estimatedAmount)).toBeGreaterThanOrEqual(15000);
    expect(flightTransport?.notes).toMatch(/Flight|HYD|GOI|GOX|not live/i);

    // Day 1 arrival window starts earlier by air than long overland travel (Hyderabad -> Goa road is ~13h)
    const day1First = flightTrip!.days[0]?.activities[0];
    expect(day1First).toBeDefined();
    expect(Number(day1First!.startTime.split(":")[0])).toBeLessThanOrEqual(13);

    // Tight budget (INR 8000 for 2 pax flights) must NOT shrink flight cost silently -> explicit overrun warning
    const tightFlightRes = await generateAndSaveTrip({
      userId,
      input: {
        ...flightInput,
        totalBudget: 8000,
        idempotencyKey: `idem-hyd-goa-flight-over-${Date.now()}`,
      },
    });
    const tightTrip = await prisma.trip.findUnique({
      where: { id: tightFlightRes.tripId },
      include: { expenses: true },
    });

    const tightTransport = tightTrip!.expenses.find((e) => e.category === "LOCAL_TRANSPORT");
    expect(Number(tightTransport?.estimatedAmount)).toBeGreaterThan(8000);
    expect(tightFlightRes.warnings.some((w) => /exceeds|over budget|flight/i.test(w))).toBe(true);
  });

  it("keeps generated trip expense totals consistent with estimateBudgetByStyle within documented tolerance", async () => {
    const styleEstResult = estimateBudgetByStyle({
      destinationId: "curated:goa-india",
      destinationName: "Goa, India",
      durationDays: 4,
      travellersCount: 2,
      currency: "INR",
      originName: "Hyderabad, India",
      intercityTransportMode: "TRAIN",
    });
    const modEst = styleEstResult.estimates.MODERATE;

    // Generate with a budget above moderate estimatedTotal (unconstrained baseline allocation)
    const genRes = await generateAndSaveTrip({
      userId,
      input: {
        destinationName: "Goa, India",
        destinationPlaceId: "curated:goa-india",
        originName: "Hyderabad, India",
        originPlaceId: "hub:hyderabad",
        departureDate: "2026-12-20",
        returnDate: "2026-12-23",
        travellersCount: 2,
        totalBudget: Math.round(modEst.highTotal + 5000),
        currency: "INR" as const,
        travelStyle: "MODERATE" as const,
        intercityTransportMode: "TRAIN" as const,
        interests: ["Beaches" as const, "Food" as const],
        additionalPreferences: "",
        idempotencyKey: `idem-consistency-goa-${Date.now()}`,
      },
    });

    const saved = await prisma.trip.findUnique({
      where: { id: genRes.tripId },
      include: { expenses: true },
    });
    const savedTotal = saved!.expenses.reduce((sum, e) => sum + Number(e.estimatedAmount), 0);

    // Tolerance: within -15% to +15% of estimator midpoint (actual attraction gates & city transit hub table can vary slightly from flat baseline)
    expect(savedTotal).toBeGreaterThanOrEqual(modEst.estimatedTotal * 0.85);
    expect(savedTotal).toBeLessThanOrEqual(modEst.highTotal);
  });
});
