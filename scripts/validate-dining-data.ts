import { CURATED_DESTINATIONS } from "../src/lib/planner/destinations";
import { GENERIC_DINING_ARCHETYPES } from "../src/lib/planner/dining-archetypes";

const failures: string[] = [];
const seenIds = new Set<string>();

let totalCuratedEntries = 0;
let venueEntries = 0;
let areaEntries = 0;

for (const dest of CURATED_DESTINATIONS) {
  if (dest.foodGuides.length < 6) {
    failures.push(`${dest.id}: expected >= 6 foodGuides, found ${dest.foodGuides.length}`);
  }

  let budgetCount = 0;
  let moderateCount = 0;
  let luxuryCount = 0;
  let vegCount = 0;
  let lunchCapable = 0;
  let dinnerCapable = 0;
  const fits = new Set<string>();

  for (const item of dest.foodGuides) {
    totalCuratedEntries += 1;
    if (seenIds.has(item.id)) {
      failures.push(`${dest.id}: duplicate foodGuide id "${item.id}"`);
    }
    seenIds.add(item.id);

    if (item.tier === "BUDGET") budgetCount += 1;
    else if (item.tier === "MODERATE") moderateCount += 1;
    else if (item.tier === "LUXURY") luxuryCount += 1;
    else failures.push(`${dest.id}/${item.id}: invalid tier "${String(item.tier)}"`);

    if (item.mealFit === "LUNCH") lunchCapable += 1;
    else if (item.mealFit === "DINNER") dinnerCapable += 1;
    else if (item.mealFit === "EITHER") {
      lunchCapable += 1;
      dinnerCapable += 1;
    } else {
      failures.push(`${dest.id}/${item.id}: invalid mealFit "${String(item.mealFit)}"`);
    }
    fits.add(item.mealFit);

    if (item.vegetarianFriendly) vegCount += 1;

    if (item.entryScope === "venue") venueEntries += 1;
    else areaEntries += 1;
  }

  if (budgetCount < 2) {
    failures.push(`${dest.id}: expected >= 2 BUDGET dining options, found ${budgetCount}`);
  }
  if (moderateCount < 2) {
    failures.push(`${dest.id}: expected >= 2 MODERATE dining options, found ${moderateCount}`);
  }
  if (luxuryCount < 1) {
    failures.push(`${dest.id}: expected >= 1 LUXURY dining option, found ${luxuryCount}`);
  }
  if (vegCount < 2) {
    failures.push(`${dest.id}: expected >= 2 vegetarianFriendly options, found ${vegCount}`);
  }
  if (lunchCapable < 2 || dinnerCapable < 2 || fits.size < 2) {
    failures.push(
      `${dest.id}: expected mix of LUNCH/DINNER/EITHER fits (lunchCapable=${lunchCapable}, dinnerCapable=${dinnerCapable})`
    );
  }
}

for (const arch of GENERIC_DINING_ARCHETYPES) {
  if (seenIds.has(arch.id)) {
    failures.push(`archetype ${arch.id}: collides with curated foodGuide id`);
  }
  seenIds.add(arch.id);
}

console.log(
  `Dining dataset summary: ${CURATED_DESTINATIONS.length} cities, ${totalCuratedEntries} curated entries (${venueEntries} verified venues, ${areaEntries} area/district guides), ${GENERIC_DINING_ARCHETYPES.length} generic archetypes.`
);

if (failures.length > 0) {
  console.error("Validation failures:");
  for (const err of failures) {
    console.error(` - ${err}`);
  }
  process.exit(1);
}

console.log("All dining data validation checks passed.");
