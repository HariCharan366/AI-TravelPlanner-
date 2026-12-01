import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/auth/guards";
import { MyTripsList } from "@/components/trips/my-trips-list";

export const dynamic = "force-dynamic";

export default async function MyTripsPage() {
  const user = await requirePageUser("/trips");

  const trips = await prisma.trip.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
    include: {
      expenses: {
        select: {
          estimatedAmount: true,
          userEditedAmount: true,
          isUserOverride: true,
        },
      },
    },
  });

  const serialized = trips.map((trip) => ({
    id: trip.id,
    title: trip.title,
    destinationName: trip.destinationName,
    departureDate: trip.departureDate.toISOString(),
    returnDate: trip.returnDate.toISOString(),
    durationDays: trip.durationDays,
    travellersCount: trip.travellersCount,
    totalBudget: Number(trip.totalBudget),
    estimatedTotalCost: trip.expenses.reduce((sum, exp) => {
      return (
        sum +
        (exp.isUserOverride && exp.userEditedAmount !== null
          ? Number(exp.userEditedAmount)
          : Number(exp.estimatedAmount))
      );
    }, 0),
    currency: trip.currency,
    travelStyle: trip.travelStyle,
    status: trip.status,
    updatedAt: trip.updatedAt.toISOString(),
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">My Trips</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          All trips saved in your TravelMate AI account remain accessible across sessions and
          devices.
        </p>
      </div>

      <MyTripsList initialTrips={serialized} />
    </div>
  );
}
