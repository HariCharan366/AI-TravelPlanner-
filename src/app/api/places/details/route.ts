import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/guards";
import { getPlaceDetails, GoogleIntegrationError } from "@/lib/google/places";

export async function GET(request: NextRequest) {
  const auth = await requireApiUser();
  if (auth.errorResponse) return auth.errorResponse;

  const placeId = request.nextUrl.searchParams.get("placeId")?.trim() ?? "";
  if (!placeId || placeId.length > 255) {
    return NextResponse.json({ error: "A valid Google placeId is required." }, { status: 400 });
  }

  try {
    const place = await getPlaceDetails(placeId);
    return NextResponse.json({
      place,
      attribution: "Powered by Google",
    });
  } catch (err) {
    if (err instanceof GoogleIntegrationError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: "Unable to load Google Place details right now." },
      { status: 502 }
    );
  }
}
