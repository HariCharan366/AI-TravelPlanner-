import { NextResponse } from "next/server";
import { getIntegrationStatus } from "@/lib/env";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const integrations = getIntegrationStatus();
  let databaseReachable = false;

  if (integrations.databaseConfigured) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      databaseReachable = true;
    } catch {
      databaseReachable = false;
    }
  }

  return NextResponse.json(
    {
      ok: databaseReachable || !integrations.databaseConfigured,
      service: "TravelMate AI",
      databaseReachable,
      integrations,
    },
    { status: databaseReachable || !integrations.databaseConfigured ? 200 : 503 }
  );
}
