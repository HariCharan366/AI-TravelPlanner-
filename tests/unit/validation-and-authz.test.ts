import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { registerSchema } from "@/lib/validation/auth";
import { createTripSchema } from "@/lib/validation/trip";
import { checkRateLimit, clearRateLimits } from "@/lib/auth/rate-limit";

describe("Validation schemas and security controls", () => {
  it("enforces strong password and matching confirmation on registration", () => {
    const weak = registerSchema.safeParse({
      name: "Sam",
      email: "sam@example.com",
      password: "weak",
      confirmPassword: "weak",
      acceptTerms: true,
    });
    expect(weak.success).toBe(false);

    const mismatch = registerSchema.safeParse({
      name: "Sam",
      email: "sam@example.com",
      password: "StrongPassword1",
      confirmPassword: "DifferentPassword1",
      acceptTerms: true,
    });
    expect(mismatch.success).toBe(false);
  });

  it("validates trip destination names, inverted dates, and accepts custom free-text destinations", () => {
    const emptyDestination = createTripSchema.safeParse({
      destinationName: "",
      destinationPlaceId: "",
      departureDate: "2026-07-10",
      returnDate: "2026-07-14",
      travellersCount: 2,
      totalBudget: 1500,
      currency: "INR",
      travelStyle: "MODERATE",
      interests: ["Culture"],
    });
    expect(emptyDestination.success).toBe(false);

    const badDates = createTripSchema.safeParse({
      destinationName: "Jaipur, India",
      destinationPlaceId: "curated:jaipur-india",
      departureDate: "2026-07-14",
      returnDate: "2026-07-10",
      travellersCount: 2,
      totalBudget: 15000,
      currency: "INR",
      travelStyle: "MODERATE",
      interests: ["Culture"],
    });
    expect(badDates.success).toBe(false);

    const customFreeDestination = createTripSchema.safeParse({
      destinationName: "Ooty, Tamil Nadu",
      destinationPlaceId: "",
      departureDate: "2026-07-10",
      returnDate: "2026-07-12",
      travellersCount: 2,
      totalBudget: 15000,
      currency: "INR",
      travelStyle: "BUDGET",
      interests: ["Nature"],
    });
    expect(customFreeDestination.success).toBe(true);
  });

  it("blocks cross-origin mutating requests in proxy CSRF guard", () => {
    const crossSiteReq = new NextRequest("http://localhost:3000/api/trips", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil-attacker.example",
      },
    });
    const res = proxy(crossSiteReq);
    expect(res.status).toBe(403);

    const sameOriginReq = new NextRequest("http://localhost:3000/api/trips", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
    });
    const allowed = proxy(sameOriginReq);
    expect(allowed.status).toBe(200);
  });

  it("enforces sliding-window rate limits", () => {
    clearRateLimits();
    for (let i = 0; i < 3; i++) {
      expect(checkRateLimit({ key: "test-bucket", limit: 3, windowMs: 60000 }).allowed).toBe(true);
    }
    const blocked = checkRateLimit({ key: "test-bucket", limit: 3, windowMs: 60000 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });
});
