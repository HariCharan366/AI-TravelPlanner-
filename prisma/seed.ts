import "dotenv/config";
import { hash } from "@node-rs/argon2";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run development seed script in production.");
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL must be set before running seed.");
  }

  const pool = new Pool({ connectionString });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    const demoEmail = "demo.planner@travelmate.local";
    const passwordHash = await hash("DemoPlanner!2026", {
      algorithm: 2,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });

    const user = await prisma.user.upsert({
      where: { email: demoEmail },
      update: {
        name: "Alex Morgan (Sample Dev Account)",
        emailVerifiedAt: new Date(),
      },
      create: {
        name: "Alex Morgan (Sample Dev Account)",
        email: demoEmail,
        passwordHash,
        emailVerifiedAt: new Date(),
      },
    });

    await prisma.userPreference.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        defaultCurrency: "INR",
        favouriteStyles: ["MODERATE"],
        preferredCuisines: ["Japanese", "Mediterranean", "Vegetarian-friendly"],
        activityInterests: ["Culture", "Food", "History", "Architecture"],
        accessibilityNeeds: [],
        additionalNotes: "[Sample Development Preference] Prefer walkable neighborhoods.",
      },
    });

    const existingTrip = await prisma.trip.findFirst({
      where: { userId: user.id, idempotencyKey: "seed-sample-kyoto-trip" },
    });

    if (!existingTrip) {
      await prisma.trip.create({
        data: {
          userId: user.id,
          idempotencyKey: "seed-sample-kyoto-trip",
          title: "[Sample Development Data] Kyoto Cultural Escape",
          destinationName: "Kyoto, Japan",
          destinationPlaceId: "curated:kyoto-japan",
          originName: "Bengaluru, India",
          originPlaceId: null,
          departureDate: new Date("2026-10-12T00:00:00.000Z"),
          returnDate: new Date("2026-10-13T00:00:00.000Z"),
          durationDays: 2,
          travellersCount: 2,
          totalBudget: 120000,
          currency: "INR",
          travelStyle: "MODERATE",
          interests: ["Culture", "Food", "History", "Architecture"],
          additionalPreferences: "Sample development trip for local preview.",
          overviewDescription:
            "Sample 2-day development itinerary illustrating Kyoto curated heritage districts, food categories, and 7-category budget estimates.",
          status: "SAVED",
          practicalTips: [
            "Reserve popular temple early-morning slots when seasonal crowds peak.",
            "Keep an IC transit card topped up for local Kyoto buses and subways.",
          ],
          excludedExpenses: [
            "International airfare to Osaka/Kansai or Tokyo",
            "Travel insurance and Shinkansen rail pass",
          ],
          days: {
            create: [
              {
                dayNumber: 1,
                date: new Date("2026-10-12T00:00:00.000Z"),
                title: "Higashiyama Heritage & Traditional Gion",
                summary: "Sample day focusing on historic eastern Kyoto on foot.",
                practicalTip: "Start before 8:30 AM for quieter stone-paved lanes.",
                activities: {
                  create: [
                    {
                      orderIndex: 0,
                      period: "MORNING",
                      category: "ATTRACTION",
                      title: "Kiyomizu-dera & Sannenzaka Stone Lanes",
                      description:
                        "Curated temple terrace walk and wooden stage overview (verify hours externally).",
                      startTime: "08:30",
                      endTime: "10:30",
                      durationMinutes: 120,
                      estimatedCost: 700,
                      costBasis: "Estimated entry fee for 2 travellers",
                      googlePlaceId: "curated:kyoto-kiyomizu",
                      sourceType: "CURATED_GUIDE",
                      isVerifiedPlace: true,
                    },
                    {
                      orderIndex: 1,
                      period: "AFTERNOON",
                      category: "RESTAURANT",
                      title: "Midday Lunch: Kansai Soba & Tofu Dining Category",
                      description: "Sample midday meal category in the historic district.",
                      startTime: "12:15",
                      endTime: "13:30",
                      durationMinutes: 75,
                      estimatedCost: 4400,
                      costBasis: "Estimated casual sit-down lunch for 2",
                      sourceType: "UNVERIFIED_SUGGESTION",
                      isVerifiedPlace: false,
                      cuisineType: "Japanese",
                    },
                    {
                      orderIndex: 2,
                      period: "EVENING",
                      category: "ATTRACTION",
                      title: "Gion & Shirakawa Canal Evening Stroll",
                      description: "Calm evening lantern walk along Shirakawa Canal.",
                      startTime: "17:30",
                      endTime: "19:00",
                      durationMinutes: 90,
                      estimatedCost: 0,
                      costBasis: "Free public walking area",
                      googlePlaceId: "curated:kyoto-gion-canal",
                      sourceType: "CURATED_GUIDE",
                      isVerifiedPlace: true,
                    },
                  ],
                },
              },
              {
                dayNumber: 2,
                date: new Date("2026-10-13T00:00:00.000Z"),
                title: "Arashiyama Bamboo & Riverfront",
                summary: "Sample western Kyoto nature and riverside walk.",
                practicalTip: "Take the morning JR Sagano Line from Kyoto Station.",
                activities: {
                  create: [
                    {
                      orderIndex: 0,
                      period: "MORNING",
                      category: "ATTRACTION",
                      title: "Arashiyama Bamboo Grove & Katsura Riverfront",
                      description: "Scenic morning nature walk.",
                      startTime: "08:00",
                      endTime: "10:15",
                      durationMinutes: 135,
                      estimatedCost: 0,
                      costBasis: "Free public trail",
                      googlePlaceId: "curated:kyoto-arashiyama",
                      sourceType: "CURATED_GUIDE",
                      isVerifiedPlace: true,
                    },
                    {
                      orderIndex: 1,
                      period: "AFTERNOON",
                      category: "RESTAURANT",
                      title: "Midday Lunch: Riverside Soba & Matcha Sweets Category",
                      description: "Afternoon meal category near Togetsukyo Bridge.",
                      startTime: "12:30",
                      endTime: "13:45",
                      durationMinutes: 75,
                      estimatedCost: 4000,
                      costBasis: "Estimated lunch for 2",
                      sourceType: "UNVERIFIED_SUGGESTION",
                      isVerifiedPlace: false,
                      cuisineType: "Japanese",
                    },
                  ],
                },
              },
            ],
          },
          expenses: {
            create: [
              { category: "ACCOMMODATION", estimatedAmount: 19000, currency: "INR", notes: "1 night moderate estimate" },
              { category: "LOCAL_TRANSPORT", estimatedAmount: 5200, currency: "INR", notes: "Local transit estimate" },
              { category: "FOOD", estimatedAmount: 20800, currency: "INR", notes: "Estimated daily meals for 2" },
              { category: "ATTRACTIONS", estimatedAmount: 6800, currency: "INR", notes: "Temple & shrine entry allowances" },
              { category: "ACTIVITIES", estimatedAmount: 7200, currency: "INR", notes: "Cultural activities allowance" },
              { category: "SHOPPING", estimatedAmount: 8800, currency: "INR", notes: "Optional souvenir estimate" },
              { category: "MISCELLANEOUS", estimatedAmount: 4800, currency: "INR", notes: "Buffer estimate" },
            ],
          },
        },
      });
    }

    console.log("Development seed completed successfully.");
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
