import { prisma } from "@/lib/prisma";
import { getIntegrationStatus } from "@/lib/env";
import { requirePageUser } from "@/lib/auth/guards";
import { CreateTripForm } from "@/components/trips/create-trip-form";
import type { TravelStyle } from "@/lib/validation/trip";

export const dynamic = "force-dynamic";

export default async function CreateTripPage() {
  const user = await requirePageUser("/trips/new");
  const pref = await prisma.userPreference.findUnique({
    where: { userId: user.id },
  });

  const integrations = getIntegrationStatus();
  const missingServices: string[] = [];
  if (!integrations.googlePlacesConfigured) {
    missingServices.push("GOOGLE_MAPS_SERVER_API_KEY or LOCATION_PROVIDER=osm");
  }
  if (!integrations.openAiConfigured) {
    missingServices.push(
      "an AI API key (get a 100% free no-card GEMINI_API_KEY at aistudio.google.com, free GROQ_API_KEY at console.groq.com, or OPENAI_API_KEY)"
    );
  }

  const integrationNotice =
    missingServices.length > 0
      ? `The server environment is currently missing: ${missingServices.join(" and ")}. Add it to .env and restart npm run dev.`
      : null;

  const defaultStyle: TravelStyle = pref?.favouriteStyles[0] ?? "MODERATE";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Create a New Trip
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter your destination, dates, budget, and interests to generate a grounded itinerary.
        </p>
      </div>

      <CreateTripForm
        defaults={{
          currency: pref?.defaultCurrency ?? "INR",
          travelStyle: defaultStyle,
          interests: pref?.activityInterests ?? [],
          additionalNotes: pref?.additionalNotes ?? "",
          loginDateIso: user.sessionCreatedAt?.toISOString(),
        }}
        integrationNotice={integrationNotice}
      />
    </div>
  );
}
