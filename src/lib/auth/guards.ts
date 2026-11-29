import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { getCurrentUser, type AuthenticatedUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";

export async function requirePageUser(redirectPath: string = "/dashboard"): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(redirectPath)}`);
  }
  return user;
}

export async function requireApiUser(): Promise<
  { user: AuthenticatedUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { error: "Authentication required. Please sign in to continue." },
        { status: 401 }
      ),
    };
  }
  return { user };
}

export async function requireVerifiedApiUser(): Promise<
  { user: AuthenticatedUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }
> {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth;

  if (!auth.user.emailVerifiedAt) {
    return {
      errorResponse: NextResponse.json(
        {
          error: "Please verify your email address before creating or generating trips.",
          code: "EMAIL_NOT_VERIFIED",
        },
        { status: 403 }
      ),
    };
  }
  return auth;
}

export async function assertTripOwnership(tripId: string, userId: string) {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: { id: true, userId: true },
  });

  if (!trip || trip.userId !== userId) {
    return null;
  }
  return trip;
}
