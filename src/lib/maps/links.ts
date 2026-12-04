/**
 * Standard Google Maps search & directions link builders.
 * Zero API keys, zero paid SDKs, and zero fabricated live traffic or routes.
 */

export function buildGoogleMapsSearchUrl(query: string): string {
  const params = new URLSearchParams({
    api: "1",
    query: query.trim() || "Travel destination",
  });
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

export function buildGoogleMapsDirectionsUrl(params: {
  destination: string;
  origin?: string | null;
}): string {
  const search = new URLSearchParams({
    api: "1",
    destination: params.destination.trim() || "Destination",
  });
  if (params.origin && params.origin.trim().length > 0) {
    search.set("origin", params.origin.trim());
  }
  return `https://www.google.com/maps/dir/?${search.toString()}`;
}

export function buildGoogleFlightsSearchUrl(params: {
  originIata: string;
  destinationIata: string;
  departureDate?: string | null;
  returnDate?: string | null;
}): string {
  const origin = params.originIata.trim().toUpperCase();
  const dest = params.destinationIata.trim().toUpperCase();
  const parts = [`Flights from ${origin} to ${dest}`];
  if (params.departureDate && params.returnDate) {
    parts.push(`on ${params.departureDate} through ${params.returnDate}`);
  } else if (params.departureDate) {
    parts.push(`on ${params.departureDate}`);
  }
  const query = new URLSearchParams({ q: parts.join(" ") });
  return `https://www.google.com/travel/flights?${query.toString()}`;
}
