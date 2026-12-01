import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/auth/guards";
import { PreferencesForm } from "@/components/settings/preferences-form";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requirePageUser("/settings");
  const pref = await prisma.userPreference.findUnique({
    where: { userId: user.id },
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Account &amp; Travel Preferences
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Update your profile and customize default preferences used when creating new trips.
        </p>
      </div>

      <PreferencesForm
        initialName={user.name}
        email={user.email}
        initialPreferences={{
          defaultCurrency: pref?.defaultCurrency ?? "INR",
          favouriteStyles: pref?.favouriteStyles ?? [],
          preferredCuisines: pref?.preferredCuisines ?? [],
          activityInterests: pref?.activityInterests ?? [],
          accessibilityNeeds: pref?.accessibilityNeeds ?? [],
          additionalNotes: pref?.additionalNotes ?? "",
        }}
      />
    </div>
  );
}
