import "dotenv/config";
import { hash } from "@node-rs/argon2";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

/**
 * Seeds optional development sample data (`demo.planner@travelmate.local` + 3 demo trips).
 * Gated strictly so demo credentials ONLY seed when `NODE_ENV !== "production"` or
 * `SEED_DEMO=true` is explicitly set.
 */
async function main() {
  const isProduction = process.env.NODE_ENV === "production";
  const explicitDemoSeed = process.env.SEED_DEMO === "true";

  if (isProduction && !explicitDemoSeed) {
    console.log(
      'Skipping demo account seed (demo.planner@travelmate.local): set NODE_ENV !== "production" or SEED_DEMO=true to seed demo data.'
    );
    return;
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

    const existingGuntur = await prisma.trip.findFirst({
      where: { userId: user.id, idempotencyKey: "seed-sample-guntur-trip" },
    });

    if (!existingGuntur) {
      await prisma.trip.create({
        data: {
          userId: user.id,
          idempotencyKey: "seed-sample-guntur-trip",
          title: "Guntur 3-Day Budget Temple & Food Plan",
          destinationName: "Guntur, Andhra Pradesh, India",
          destinationPlaceId: "curated:guntur-india",
          originName: "Vijayawada, Andhra Pradesh, India",
          departureDate: new Date("2026-12-18T00:00:00.000Z"),
          returnDate: new Date("2026-12-20T00:00:00.000Z"),
          durationDays: 3,
          travellersCount: 2,
          totalBudget: 5000,
          currency: "INR",
          travelStyle: "BUDGET",
          interests: ["Religious or heritage sites", "History", "Food"],
          additionalPreferences: "Clean low-cost family lodges near Brodipet and regional Andhra meals.",
          overviewDescription:
            "Realistic 3-day budget trip under ₹5,000 covering Undavalli Caves, Amaravati Buddhist Stupa, Mangalagiri Temple, and signature Guntur spice/tiffin dining.",
          status: "SAVED",
          shareToken: "demo-guntur-share-preview",
          shareEnabled: true,
          shareCreatedAt: new Date(),
          practicalTips: [
            "APSRTC intercity buses and MEMU trains between Vijayawada and Guntur run every 20–30 minutes.",
            "Midday vegetarian meals around Arundelpet and Brodipet stay ₹90–₹200 per person.",
          ],
          excludedExpenses: ["Private AC cabs and impulse shopping splurges"],
          days: {
            create: [
              {
                dayNumber: 1,
                date: new Date("2026-12-18T00:00:00.000Z"),
                title: "Undavalli Caves & Mangalagiri Temple Circuit",
                summary: "Early train/bus arrival followed by rock-cut caves and hillside shrine visit.",
                practicalTip: "Carry light cotton wear and water when climbing Mangalagiri steps.",
                activities: {
                  create: [
                    {
                      orderIndex: 0,
                      period: "MORNING",
                      category: "ATTRACTION",
                      title: "Undavalli Rock-Cut Caves",
                      description: "4th-century four-story monolithic caves near Prakasam Barrage approach.",
                      startTime: "09:30",
                      endTime: "11:30",
                      durationMinutes: 120,
                      estimatedCost: 50,
                      googlePlaceId: "curated:guntur-undavalli-caves",
                      sourceType: "CURATED_GUIDE",
                      isVerifiedPlace: true,
                    },
                    {
                      orderIndex: 1,
                      period: "AFTERNOON",
                      category: "RESTAURANT",
                      title: "Reasonable Lunch: Brodipet Andhra Vegetarian Meals",
                      description: "Traditional banana-leaf vegetarian thali with Gongura pachadi.",
                      startTime: "12:30",
                      endTime: "13:30",
                      durationMinutes: 60,
                      estimatedCost: 350,
                      sourceType: "UNVERIFIED_SUGGESTION",
                      isVerifiedPlace: false,
                      cuisineType: "Andhra Vegetarian",
                    },
                    {
                      orderIndex: 2,
                      period: "EVENING",
                      category: "ATTRACTION",
                      title: "Lakshmi Narasimha Swamy Temple, Mangalagiri",
                      description: "Historic hilltop shrine known for Panakala ritual.",
                      startTime: "16:30",
                      endTime: "18:30",
                      durationMinutes: 120,
                      estimatedCost: 0,
                      googlePlaceId: "curated:guntur-mangalagiri-temple",
                      sourceType: "CURATED_GUIDE",
                      isVerifiedPlace: true,
                    },
                  ],
                },
              },
              {
                dayNumber: 2,
                date: new Date("2026-12-19T00:00:00.000Z"),
                title: "Amaravati Maha Stupa & Museum Trail",
                summary: "Buddhist heritage complex along the Krishna riverfront.",
                practicalTip: "Verify Archaeological Museum weekly closing days in Google Maps.",
                activities: {
                  create: [
                    {
                      orderIndex: 0,
                      period: "MORNING",
                      category: "ATTRACTION",
                      title: "Amaravati Maha Chaitya Stupa & Museum",
                      description: "Ancient Satavahana Buddhist monument and limestone carvings museum.",
                      startTime: "09:00",
                      endTime: "11:45",
                      durationMinutes: 165,
                      estimatedCost: 100,
                      googlePlaceId: "curated:guntur-amaravati-stupa",
                      sourceType: "CURATED_GUIDE",
                      isVerifiedPlace: true,
                    },
                    {
                      orderIndex: 1,
                      period: "EVENING",
                      category: "RESTAURANT",
                      title: "Evening Tiffins: Guntur Mirchi Bajji & Punugulu",
                      description: "Affordable regional evening street snacks around Lakshmipuram.",
                      startTime: "18:00",
                      endTime: "19:15",
                      durationMinutes: 75,
                      estimatedCost: 280,
                      sourceType: "UNVERIFIED_SUGGESTION",
                      isVerifiedPlace: false,
                      cuisineType: "Andhra Tiffins",
                    },
                  ],
                },
              },
              {
                dayNumber: 3,
                date: new Date("2026-12-20T00:00:00.000Z"),
                title: "Uppalapadu Nature Reserve & Evening Departure",
                summary: "Calm early bird sanctuary walk before return transit to Vijayawada.",
                practicalTip: "Board late afternoon MEMU/RTC back to finish inside Day 3.",
                activities: {
                  create: [
                    {
                      orderIndex: 0,
                      period: "MORNING",
                      category: "ATTRACTION",
                      title: "Uppalapadu Bird Sanctuary",
                      description: "Short wetland trail near Guntur south.",
                      startTime: "08:00",
                      endTime: "10:00",
                      durationMinutes: 120,
                      estimatedCost: 40,
                      googlePlaceId: "curated:guntur-uppalapadu",
                      sourceType: "CURATED_GUIDE",
                      isVerifiedPlace: true,
                    },
                  ],
                },
              },
            ],
          },
          expenses: {
            create: [
              { category: "ACCOMMODATION", estimatedAmount: 1800, currency: "INR", notes: "2 nights budget lodge near Brodipet" },
              { category: "LOCAL_TRANSPORT", estimatedAmount: 1050, currency: "INR", notes: "Vijayawada MEMU/RTC + Amaravati buses" },
              { category: "FOOD", estimatedAmount: 1250, currency: "INR", notes: "Local Andhra tiffins & thalis for 2" },
              { category: "ATTRACTIONS", estimatedAmount: 190, currency: "INR", notes: "Museum/cave gates" },
              { category: "ACTIVITIES", estimatedAmount: 210, currency: "INR", notes: "Guided temple walks" },
              { category: "SHOPPING", estimatedAmount: 250, currency: "INR", notes: "Local prasad / Guntur spice packs" },
              { category: "MISCELLANEOUS", estimatedAmount: 250, currency: "INR", notes: "Water & lockers" },
            ],
          },
        },
      });
    }

    const existingJaipur = await prisma.trip.findFirst({
      where: { userId: user.id, idempotencyKey: "seed-sample-jaipur-trip" },
    });

    if (!existingJaipur) {
      await prisma.trip.create({
        data: {
          userId: user.id,
          idempotencyKey: "seed-sample-jaipur-trip",
          title: "Jaipur 2-Day Pink City Architecture Escape",
          destinationName: "Jaipur, Rajasthan, India",
          destinationPlaceId: "curated:jaipur-india",
          originName: "Delhi, India",
          departureDate: new Date("2027-01-15T00:00:00.000Z"),
          returnDate: new Date("2027-01-16T00:00:00.000Z"),
          durationDays: 2,
          travellersCount: 2,
          totalBudget: 24000,
          currency: "INR",
          travelStyle: "MODERATE",
          interests: ["History", "Architecture", "Food"],
          additionalPreferences: "Prefer morning fort visits before afternoon heat.",
          overviewDescription:
            "Curated 2-day Pink City circuit covering Amber Fort, Hawa Mahal, Jantar Mantar Observatory, and traditional Rajasthani dining.",
          status: "SAVED",
          practicalTips: [
            "Buy composite ticket at Amber Fort if visiting multiple state monuments.",
            "Jaipur Metro connects Badi Chaupar Old City cleanly to Sindhi Camp.",
          ],
          excludedExpenses: ["Private chauffeur cars & luxury palace dinners"],
          days: {
            create: [
              {
                dayNumber: 1,
                date: new Date("2027-01-15T00:00:00.000Z"),
                title: "Amber Hilltop Citadel & Jal Mahal",
                summary: "Classic northern fortress circuit followed by Old City snacks.",
                activities: {
                  create: [
                    {
                      orderIndex: 0,
                      period: "MORNING",
                      category: "ATTRACTION",
                      title: "Amber Fort (Amer Fort)",
                      description: "Sandstone ramparts, Sheesh Mahal, and views across Maota Lake.",
                      startTime: "09:00",
                      endTime: "11:45",
                      durationMinutes: 165,
                      estimatedCost: 1100,
                      googlePlaceId: "curated:jaipur-amber-fort",
                      sourceType: "CURATED_GUIDE",
                      isVerifiedPlace: true,
                    },
                    {
                      orderIndex: 1,
                      period: "AFTERNOON",
                      category: "RESTAURANT",
                      title: "Old City Dal Baati Churma Lunch",
                      description: "Authentic Rajasthani thali category near Badi Chaupar.",
                      startTime: "12:45",
                      endTime: "14:00",
                      durationMinutes: 75,
                      estimatedCost: 900,
                      sourceType: "UNVERIFIED_SUGGESTION",
                      isVerifiedPlace: false,
                      cuisineType: "Rajasthani",
                    },
                  ],
                },
              },
              {
                dayNumber: 2,
                date: new Date("2027-01-16T00:00:00.000Z"),
                title: "Jantar Mantar & Hawa Mahal Walled City",
                summary: "Walkable Pink City monuments before evening train departure.",
                activities: {
                  create: [
                    {
                      orderIndex: 0,
                      period: "MORNING",
                      category: "ATTRACTION",
                      title: "Hawa Mahal & Jantar Mantar Promenade",
                      description: "Iconic facade viewpoint and astronomical instruments courtyard.",
                      startTime: "08:45",
                      endTime: "11:30",
                      durationMinutes: 165,
                      estimatedCost: 800,
                      googlePlaceId: "curated:jaipur-hawa-mahal",
                      sourceType: "CURATED_GUIDE",
                      isVerifiedPlace: true,
                    },
                  ],
                },
              },
            ],
          },
          expenses: {
            create: [
              { category: "ACCOMMODATION", estimatedAmount: 5200, currency: "INR", notes: "1 night central Bani Park hotel" },
              { category: "LOCAL_TRANSPORT", estimatedAmount: 4200, currency: "INR", notes: "Delhi Shatabdi/Intercity train + Jaipur autos" },
              { category: "FOOD", estimatedAmount: 3600, currency: "INR", notes: "Traditional thalis & kachoris" },
              { category: "ATTRACTIONS", estimatedAmount: 1900, currency: "INR", notes: "Amber + Jantar Mantar entries" },
              { category: "ACTIVITIES", estimatedAmount: 1200, currency: "INR", notes: "Heritage audio guide" },
              { category: "SHOPPING", estimatedAmount: 2400, currency: "INR", notes: "Block-print textile allowance" },
              { category: "MISCELLANEOUS", estimatedAmount: 1000, currency: "INR", notes: "Buffer & water" },
            ],
          },
        },
      });
    }

    console.log("Development seed completed successfully (3 realistic demo trips).");
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
