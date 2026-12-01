import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/auth/guards";
import { CreateTripForm } from "@/components/trips/create-trip-form";
import type { TravelStyle } from "@/lib/validation/trip";

export const dynamic = "force-dynamic";

export default async function CreateTripPage() {
  const user = await requirePageUser("/trips/new");
  const pref = await prisma.userPreference.findUnique({
    where: { userId: user.id },
  });

  const defaultStyle: TravelStyle | null = pref?.favouriteStyles[0] ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Create a New Trip
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter your destination—or get free tailored destination recommendations based on your
          budget, dates, and interests—to build an editable day-by-day itinerary.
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
      />
    </div>
  );
}
