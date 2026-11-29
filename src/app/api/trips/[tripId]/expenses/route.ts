import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { assertTripOwnership, requireApiUser } from "@/lib/auth/guards";
import { calculateBudgetSummary } from "@/lib/budget/calculator";
import { updateExpensesSchema } from "@/lib/validation/trip";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ tripId: string }> }
) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { tripId } = await context.params;
  const owned = await assertTripOwnership(tripId, auth.user.id);
  if (!owned) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = updateExpensesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid expense values." },
      { status: 400 }
    );
  }

  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: {
      totalBudget: true,
      travellersCount: true,
      currency: true,
      excludedExpenses: true,
    },
  });
  if (!trip) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }

  await prisma.$transaction(
    parsed.data.expenses.map((item) =>
      prisma.tripExpense.upsert({
        where: {
          tripId_category: {
            tripId,
            category: item.category,
          },
        },
        update: {
          userEditedAmount: item.userEditedAmount,
          isUserOverride: true,
          ...(item.notes !== undefined ? { notes: item.notes || null } : {}),
        },
        create: {
          tripId,
          category: item.category,
          estimatedAmount: item.userEditedAmount,
          userEditedAmount: item.userEditedAmount,
          isUserOverride: true,
          currency: trip.currency,
          notes: item.notes || null,
        },
      })
    )
  );

  const expenses = await prisma.tripExpense.findMany({ where: { tripId } });
  const budgetSummary = calculateBudgetSummary({
    totalBudget: Number(trip.totalBudget),
    travellersCount: trip.travellersCount,
    currency: trip.currency,
    expenses: expenses.map((e) => ({
      category: e.category,
      estimatedAmount: Number(e.estimatedAmount),
      userEditedAmount: e.userEditedAmount !== null ? Number(e.userEditedAmount) : null,
      isUserOverride: e.isUserOverride,
      notes: e.notes,
    })),
    excludedExpenses: trip.excludedExpenses,
  });

  return NextResponse.json({ ok: true, budgetSummary });
}
