export type DiningTier = "BUDGET" | "MODERATE" | "LUXURY";
export type MealFit = "LUNCH" | "DINNER" | "EITHER";
export type DiningEntryScope = "venue" | "area";

export const CURATED_VENUE_DISCLAIMER_TEXT =
  "Place and restaurant names are curated suggestions, not live listings. Please verify opening hours, prices and availability on Google Maps before you go.";

const MEAL_TITLE_PREFIX_REGEX =
  /^(Budget Lunch|Budget Dinner|Signature Lunch|Fine Dining Dinner|Midday Lunch|Evening Dinner|Reasonable Lunch|Reasonable Dinner|Lunch|Dinner):\s*/i;

/**
 * Strips synthetic itinerary meal prefixes ("Fine Dining Dinner: ...", "Budget Lunch: ...")
 * so Google Maps searches look up the clean venue or dining area name.
 */
export function stripMealTitlePrefix(title: string): string {
  return title.replace(MEAL_TITLE_PREFIX_REGEX, "").trim();
}

export interface DiningArchetypeTemplate {
  id: string;
  tier: DiningTier;
  mealFit: MealFit;
  titleTemplate: string; // Supports {city} placeholder
  cuisineType: string;
  descriptionTemplate: string; // Supports {city} and {area}
  vegetarianFriendly: boolean;
  costPerPersonInr: number;
  mapSearchTemplate: string; // Supports {city}
}

/**
 * Fallback dining pool used when a destination is outside CURATED_DESTINATIONS
 * or when a long itinerary exhausts a city's curated dining items within the tier.
 */
export const GENERIC_DINING_ARCHETYPES: DiningArchetypeTemplate[] = [
  // BUDGET (6 entries: mix of lunch, dinner, veg/non-veg)
  {
    id: "arch-budget-lunch-tiffin",
    tier: "BUDGET",
    mealFit: "LUNCH",
    titleTemplate: "Local Tiffin & Homestyle Meals Centre ({city})",
    cuisineType: "Local Homestyle & Tiffins",
    descriptionTemplate:
      "Area-level suggestion in {area} for freshly cooked daily plate meals, local tiffins, and pocket-friendly lunch staples.",
    vegetarianFriendly: true,
    costPerPersonInr: 160,
    mapSearchTemplate: "popular budget vegetarian tiffin meals near centre {city}",
  },
  {
    id: "arch-budget-lunch-market",
    tier: "BUDGET",
    mealFit: "LUNCH",
    titleTemplate: "Central Market Street Food & Thali Corner ({city})",
    cuisineType: "Market Street Specialties",
    descriptionTemplate:
      "Bustling daytime market stalls and casual lunch counters in {area} favored by local commuters.",
    vegetarianFriendly: true,
    costPerPersonInr: 180,
    mapSearchTemplate: "busy central market street food local eatery {city}",
  },
  {
    id: "arch-budget-lunch-canteen",
    tier: "BUDGET",
    mealFit: "LUNCH",
    titleTemplate: "Station Road Family Mess & Noodle House ({city})",
    cuisineType: "Everyday Regional & Casual",
    descriptionTemplate:
      "No-frills lunch kitchen near main transit hubs serving quick single-dish bowls and wholesome daily specials.",
    vegetarianFriendly: false,
    costPerPersonInr: 200,
    mapSearchTemplate: "family mess budget lunch eatery railway station {city}",
  },
  {
    id: "arch-budget-dinner-bazaar",
    tier: "BUDGET",
    mealFit: "DINNER",
    titleTemplate: "Evening Food Street & Grill Stalls ({city})",
    cuisineType: "Evening Street & Skewers",
    descriptionTemplate:
      "Area-level night-market lane around {area} for hot flat-breads, skewered bites, and budget-friendly dinners.",
    vegetarianFriendly: false,
    costPerPersonInr: 210,
    mapSearchTemplate: "night food street evening eateries {city}",
  },
  {
    id: "arch-budget-dinner-veg",
    tier: "BUDGET",
    mealFit: "DINNER",
    titleTemplate: "Old Quarter Vegetarian Diner & Chai Stall ({city})",
    cuisineType: "Pure Vegetarian & Comfort Food",
    descriptionTemplate:
      "Clean, bright neighborhood vegetarian diner in {area} for relaxed evening meals, soups, and regional platters.",
    vegetarianFriendly: true,
    costPerPersonInr: 190,
    mapSearchTemplate: "clean budget pure vegetarian dinner restaurant {city}",
  },
  {
    id: "arch-budget-either-bakery",
    tier: "BUDGET",
    mealFit: "EITHER",
    titleTemplate: "Neighborhood Bakery Café & Savory Deli ({city})",
    cuisineType: "Bakery, Tea & Light Meals",
    descriptionTemplate:
      "Locally patronized tea house and bakery counter offering warm savories, sandwiches, and affordable sit-down platters.",
    vegetarianFriendly: true,
    costPerPersonInr: 175,
    mapSearchTemplate: "local bakery cafe affordable meals {city}",
  },
  {
    id: "arch-budget-lunch-temple",
    tier: "BUDGET",
    mealFit: "LUNCH",
    titleTemplate: "Old Quarter Vegetarian Meal Hall & Chaat Counter ({city})",
    cuisineType: "Homestyle Pure Vegetarian",
    descriptionTemplate:
      "Traditional daytime dining hall in {area} serving wholesome rice platters, lentils, and spiced chaats.",
    vegetarianFriendly: true,
    costPerPersonInr: 165,
    mapSearchTemplate: "pure vegetarian meal hall old town {city}",
  },
  {
    id: "arch-budget-dinner-dhaba",
    tier: "BUDGET",
    mealFit: "DINNER",
    titleTemplate: "Station Quarter Dhaba & Hearth Breads Kitchen ({city})",
    cuisineType: "Casual Evening Hearth & Curries",
    descriptionTemplate:
      "Lively casual diner near {city} transit corridors known for fresh oven flatbreads and rich evening curries.",
    vegetarianFriendly: true,
    costPerPersonInr: 205,
    mapSearchTemplate: "casual budget dinner restaurant tandoor {city}",
  },

  // MODERATE (6 entries)
  {
    id: "arch-moderate-lunch-bistro",
    tier: "MODERATE",
    mealFit: "LUNCH",
    titleTemplate: "Heritage Quarter Sit-Down Bistro ({city})",
    cuisineType: "Regional Contemporary Bistro",
    descriptionTemplate:
      "Well-reviewed air-conditioned mid-range dining room in {area} blending regional recipes with comfortable lunchtime service.",
    vegetarianFriendly: true,
    costPerPersonInr: 520,
    mapSearchTemplate: "best rated mid range regional restaurant old town {city}",
  },
  {
    id: "arch-moderate-lunch-cafe",
    tier: "MODERATE",
    mealFit: "LUNCH",
    titleTemplate: "Garden Courtyard Café & Craft Kitchen ({city})",
    cuisineType: "Café & Fresh Bowls",
    descriptionTemplate:
      "Daylit garden café zone in {area} suited for unhurried lunches, craft coffee, and fresh seasonal plates.",
    vegetarianFriendly: true,
    costPerPersonInr: 480,
    mapSearchTemplate: "courtyard cafe lunch brunch top rated {city}",
  },
  {
    id: "arch-moderate-lunch-kitchen",
    tier: "MODERATE",
    mealFit: "LUNCH",
    titleTemplate: "Spice & Coastal Regional Kitchen ({city})",
    cuisineType: "Regional Classic & Seafood/Grills",
    descriptionTemplate:
      "Established family-friendly mid-range restaurant district in {area} highlighting slow-simmered traditional curries and rice dishes.",
    vegetarianFriendly: false,
    costPerPersonInr: 580,
    mapSearchTemplate: "top rated regional restaurant lunch family {city}",
  },
  {
    id: "arch-moderate-dinner-rooftop",
    tier: "MODERATE",
    mealFit: "DINNER",
    titleTemplate: "Rooftop Terrace & Scenic Evening Grill ({city})",
    cuisineType: "Regional & Continental Grill",
    descriptionTemplate:
      "Atmospheric evening terrace dining area overlooking {city} with balanced vegetarian and non-vegetarian mains.",
    vegetarianFriendly: true,
    costPerPersonInr: 680,
    mapSearchTemplate: "rooftop dinner restaurant scenic view {city}",
  },
  {
    id: "arch-moderate-dinner-trattoria",
    tier: "MODERATE",
    mealFit: "DINNER",
    titleTemplate: "Artisan Boulevard Brasserie & Tandoor ({city})",
    cuisineType: "Artisan Kitchen & Evening Mains",
    descriptionTemplate:
      "Bustling evening dining corridor in {area} offering plated regional specialties and wood-fired specialties.",
    vegetarianFriendly: false,
    costPerPersonInr: 650,
    mapSearchTemplate: "popular dinner restaurant boulevard {city}",
  },
  {
    id: "arch-moderate-either-heritage",
    tier: "MODERATE",
    mealFit: "EITHER",
    titleTemplate: "Botanical Verandah Culinary House ({city})",
    cuisineType: "Plant-Forward & Regional Platter",
    descriptionTemplate:
      "Calm mid-tier dining hall emphasizing fresh local produce, vegetarian tasting plates, and regional desserts.",
    vegetarianFriendly: true,
    costPerPersonInr: 550,
    mapSearchTemplate: "highly rated vegetarian friendly restaurant {city}",
  },
  {
    id: "arch-moderate-lunch-bakery",
    tier: "MODERATE",
    mealFit: "LUNCH",
    titleTemplate: "Riverside Artisan Roastery & Bistro Terrace ({city})",
    cuisineType: "Contemporary Café & Savory Tartines",
    descriptionTemplate:
      "Relaxed afternoon roastery in {area} combining specialty brews with plated regional sandwiches and warm soups.",
    vegetarianFriendly: true,
    costPerPersonInr: 510,
    mapSearchTemplate: "specialty coffee bistro terrace {city}",
  },
  {
    id: "arch-moderate-dinner-courtyard",
    tier: "MODERATE",
    mealFit: "DINNER",
    titleTemplate: "Lantern Courtyard Cultural Kitchen ({city})",
    cuisineType: "Heritage Courtyard Regional",
    descriptionTemplate:
      "Evening courtyard restaurant near central {city} highlighting slow-cooked regional recipes and tranquil ambiance.",
    vegetarianFriendly: true,
    costPerPersonInr: 640,
    mapSearchTemplate: "courtyard dinner restaurant cultural {city}",
  },

  // LUXURY (6 entries)
  {
    id: "arch-luxury-lunch-conservatory",
    tier: "LUXURY",
    mealFit: "LUNCH",
    titleTemplate: "Heritage Conservatory & Tasting Lounge ({city})",
    cuisineType: "Fine Regional Haute Cuisine",
    descriptionTemplate:
      "Refined daytime fine-dining room in {city} featuring curated seasonal tasting menus and tranquil table service.",
    vegetarianFriendly: true,
    costPerPersonInr: 1650,
    mapSearchTemplate: "luxury hotel fine dining lunch {city}",
  },
  {
    id: "arch-luxury-lunch-pavilion",
    tier: "LUXURY",
    mealFit: "LUNCH",
    titleTemplate: "Boutique Manor Pavilion Dining Room ({city})",
    cuisineType: "Modern Heirloom Cuisine",
    descriptionTemplate:
      "Upscale heritage-property dining pavilion serving elevated heirloom recipes, bespoke pairings, and attentive hospitality.",
    vegetarianFriendly: false,
    costPerPersonInr: 1850,
    mapSearchTemplate: "boutique heritage hotel restaurant {city}",
  },
  {
    id: "arch-luxury-dinner-signature",
    tier: "LUXURY",
    mealFit: "DINNER",
    titleTemplate: "Signature Fine-Dining Tasting Room ({city})",
    cuisineType: "Chef Tasting Menu & Regional Fine Dining",
    descriptionTemplate:
      "Premier evening restaurant in {city} presenting multi-course chef-led menus inspired by historical regional banquets.",
    vegetarianFriendly: true,
    costPerPersonInr: 2200,
    mapSearchTemplate: "best fine dining restaurant tasting menu {city}",
  },
  {
    id: "arch-luxury-dinner-panoramic",
    tier: "LUXURY",
    mealFit: "DINNER",
    titleTemplate: "Panoramic Skyline & Courtyard Fine Dining ({city})",
    cuisineType: "Upscale Contemporary & Grill",
    descriptionTemplate:
      "Candlelit luxury evening dining venue known for white-tablecloth ambiance, gourmet courses, and curated regional plates.",
    vegetarianFriendly: false,
    costPerPersonInr: 2400,
    mapSearchTemplate: "luxury rooftop fine dining restaurant {city}",
  },
  {
    id: "arch-luxury-dinner-plant",
    tier: "LUXURY",
    mealFit: "DINNER",
    titleTemplate: "Royal Vegetarian Thali & Artisanal Degustation ({city})",
    cuisineType: "Gourmet Vegetarian & Heritage Thali",
    descriptionTemplate:
      "Luxury vegetarian dining experience in {city} highlighting heirloom grains, saffron-infused gravies, and traditional hospitality.",
    vegetarianFriendly: true,
    costPerPersonInr: 1950,
    mapSearchTemplate: "upscale luxury vegetarian dining {city}",
  },
  {
    id: "arch-luxury-either-grand",
    tier: "LUXURY",
    mealFit: "EITHER",
    titleTemplate: "Five-Star Grand Hotel Verandah Dining ({city})",
    cuisineType: "Luxury Multi-Cuisine & Classic Regional",
    descriptionTemplate:
      "Flagship luxury hotel dining room offering polished all-day à-la-carte service, gourmet pastries, and regional chef specials.",
    vegetarianFriendly: true,
    costPerPersonInr: 1750,
    mapSearchTemplate: "five star hotel flagship restaurant {city}",
  },
  {
    id: "arch-luxury-lunch-colonial",
    tier: "LUXURY",
    mealFit: "LUNCH",
    titleTemplate: "Historic Club Lounge & Sunlit Salon ({city})",
    cuisineType: "Refined Heritage & Botanical Tasting",
    descriptionTemplate:
      "Quiet heritage-quarter fine-dining salon featuring curated midday platters, artisan teas, and polished service.",
    vegetarianFriendly: true,
    costPerPersonInr: 1680,
    mapSearchTemplate: "heritage luxury club salon dining {city}",
  },
  {
    id: "arch-luxury-dinner-private",
    tier: "LUXURY",
    mealFit: "DINNER",
    titleTemplate: "Curated Chef Table & Fine Regional Wine Room ({city})",
    cuisineType: "Contemporary Degustation & Fine Dining",
    descriptionTemplate:
      "Intimate upscale dining space crafting multi-course evening tastings drawn from seasonal local ingredients.",
    vegetarianFriendly: true,
    costPerPersonInr: 2350,
    mapSearchTemplate: "chef tasting table fine dining dinner {city}",
  },
];
