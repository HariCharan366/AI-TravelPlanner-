import {
  getCachedExternalApi,
  setCachedExternalApi,
  shouldAllowExternalFetch,
} from "@/lib/live/cache";

export interface PlacePhotoItem {
  title: string;
  caption: string;
  dataUrl: string;
  imageFormat: "JPEG" | "PNG";
  attribution: string;
}

const WIKI_UA = "TravelMateAI/2.0 (https://github.com/HariCharan366/AI-TravelPlanner-)";

function normalizePlaceQuery(rawTitle: string, destinationShort: string): string[] {
  const cleanPart = (text: string) =>
    text
      .replace(/\([^)]*\)/g, " ")
      .replace(/\b(Promenade|Circuit|Zone|Category|Neighborhood Walk|Heritage Walk|Walk|Highlights|Overview|Trail|Complex|District|Stop)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();

  const splitParts = rawTitle
    .split(/\s*(?:&|\/|\u2014|\u2013)\s*/)
    .map((p) => cleanPart(p))
    .filter((p) => p.length >= 3);

  const combined = cleanPart(rawTitle.replace(/&/g, " "));
  const queries = new Set<string>();

  if (splitParts.length > 1 && splitParts[0]) {
    queries.add(`${splitParts[0]} ${destinationShort}`.trim());
    queries.add(splitParts[0]);
  }
  if (combined.length >= 3) {
    queries.add(`${combined} ${destinationShort}`.trim());
    queries.add(combined);
  }
  return Array.from(queries).slice(0, 3);
}

const JFIF_APP0_MARKER = Buffer.from([
  0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01,
  0x00, 0x00,
]);

/**
 * Ensures JPEGs from Wikimedia (some start with APP2 ICC_PROFILE 0xFF 0xE2 instead of APP0/Exif)
 * include a standard JFIF APP0 segment right after SOI so jsPDF recognizes them reliably.
 */
function normalizeJpegBufferForPdf(buf: Buffer): Buffer {
  if (buf.length < 6 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    return buf;
  }
  const marker = buf[3];
  if (marker === 0xe0 || marker === 0xe1 || marker === 0xdb || marker === 0xee) {
    return buf;
  }
  return Buffer.concat([buf.subarray(0, 2), JFIF_APP0_MARKER, buf.subarray(2)]);
}

async function fetchSingleWikipediaPhoto(
  searchQueries: string[],
  displayTitle: string
): Promise<PlacePhotoItem | null> {
  if (!shouldAllowExternalFetch()) return null;

  const cacheKey = `photo:wiki:v2:${displayTitle.toLowerCase().slice(0, 80)}`;
  const cached = await getCachedExternalApi<PlacePhotoItem | { missing: true }>(cacheKey);
  if (cached) {
    return "missing" in cached ? null : cached;
  }

  for (const q of searchQueries) {
    try {
      const searchUrl = new URL("https://en.wikipedia.org/w/api.php");
      searchUrl.searchParams.set("action", "query");
      searchUrl.searchParams.set("generator", "search");
      searchUrl.searchParams.set("gsrsearch", q);
      searchUrl.searchParams.set("gsrlimit", "2");
      searchUrl.searchParams.set("prop", "pageimages|extracts");
      searchUrl.searchParams.set("piprop", "thumbnail");
      searchUrl.searchParams.set("pithumbsize", "480");
      searchUrl.searchParams.set("exintro", "1");
      searchUrl.searchParams.set("explaintext", "1");
      searchUrl.searchParams.set("exsentences", "1");
      searchUrl.searchParams.set("format", "json");

      const metaRes = await fetch(searchUrl.toString(), {
        headers: { "User-Agent": WIKI_UA, Accept: "application/json" },
        signal: AbortSignal.timeout(2500),
      });
      if (!metaRes.ok) continue;

      const metaJson = (await metaRes.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              thumbnail?: { source?: string };
              extract?: string;
            }
          >;
        };
      };

      const pages = Object.values(metaJson.query?.pages ?? {});
      const withThumb = pages.find(
        (p) =>
          p.thumbnail?.source &&
          /\.(jpg|jpeg|png)(\?.*)?$/i.test(p.thumbnail.source)
      );
      if (!withThumb?.thumbnail?.source) continue;

      const imgRes = await fetch(withThumb.thumbnail.source, {
        headers: { "User-Agent": WIKI_UA },
        signal: AbortSignal.timeout(2500),
      });
      if (!imgRes.ok) continue;

      const contentType = (imgRes.headers.get("content-type") ?? "").toLowerCase();
      const isPng = contentType.includes("png");
      const isJpeg = contentType.includes("jpeg") || contentType.includes("jpg");
      if (!isPng && !isJpeg) continue;

      const arrayBuf = await imgRes.arrayBuffer();
      if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > 450_000) continue;

      const rawBuf = Buffer.from(arrayBuf);
      const finalBuf = isPng ? rawBuf : normalizeJpegBufferForPdf(rawBuf);
      const base64 = finalBuf.toString("base64");
      const imageFormat: "JPEG" | "PNG" = isPng ? "PNG" : "JPEG";
      const dataUrl = `data:${isPng ? "image/png" : "image/jpeg"};base64,${base64}`;

      const item: PlacePhotoItem = {
        title: displayTitle,
        caption: withThumb.title ? `${withThumb.title} (Wikipedia)` : displayTitle,
        dataUrl,
        imageFormat,
        attribution: "Photo via Wikimedia / Wikipedia",
      };

      await setCachedExternalApi({
        cacheKey,
        provider: "wikipedia-media",
        payload: item,
        ttlSeconds: 14 * 24 * 3600,
      });

      return item;
    } catch {
      // try next query candidate silently
    }
  }

  await setCachedExternalApi({
    cacheKey,
    provider: "wikipedia-media",
    payload: { missing: true },
    ttlSeconds: 24 * 3600,
  });
  return null;
}

/**
 * Resolves free CC/public thumbnails from Wikipedia / Wikimedia Commons for the
 * main sightseeing places mentioned in an itinerary, returning base64 data URLs
 * for offline-safe jsPDF rendering. Returns empty array gracefully on failure.
 */
export async function getPlacePhotosForTrip(params: {
  destinationName: string;
  placeTitles: string[];
  maxPhotos?: number;
}): Promise<PlacePhotoItem[]> {
  if (!shouldAllowExternalFetch()) return [];

  const destShort = params.destinationName.split(",")[0]?.trim() || params.destinationName.trim();
  const limit = Math.min(6, Math.max(1, params.maxPhotos ?? 4));

  const candidateQueue: Array<{ title: string; queries: string[] }> = [];
  const seen = new Set<string>();

  for (const raw of params.placeTitles) {
    const clean = raw.trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    const queries = normalizePlaceQuery(clean, destShort);
    if (queries.length > 0) {
      candidateQueue.push({ title: clean, queries });
    }
  }

  if (destShort && !seen.has(destShort.toLowerCase())) {
    candidateQueue.push({ title: destShort, queries: [params.destinationName, destShort] });
  }

  const results: PlacePhotoItem[] = [];
  const startedAt = Date.now();
  const queue = candidateQueue.slice(0, 8);

  // Fetch in gentle pairs to cut wall-clock latency in half while respecting Wikimedia limits
  for (let i = 0; i < queue.length; i += 2) {
    if (results.length >= limit) break;
    if (Date.now() - startedAt > 3900) break;

    const batch = queue.slice(i, i + 2);
    const settled = await Promise.all(
      batch.map((c) => fetchSingleWikipediaPhoto(c.queries, c.title))
    );
    for (const item of settled) {
      if (item && results.length < limit) {
        results.push(item);
      }
    }
  }

  return results;
}
