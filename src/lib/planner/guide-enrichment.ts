export interface StayZoneGuide {
  zoneName: string;
  priceRangeLabel: string;
  livingQualityNote: string;
  transitAccess: string;
  mapSearchQuery: string;
}

export interface DestinationLifestyleGuide {
  famousDishes: string[];
  reasonableFoodNote: string;
  reasonableFoodArea: string;
  reasonableFoodMapQuery: string;
  stayZones: StayZoneGuide[];
  localTransitSummary: string;
}

export interface ActivityExtraProperties {
  lat?: number;
  lng?: number;
  subCategory: string;
  bestTime: string;
  walkingLevel: "Easy / Flat" | "Moderate Walks" | "Hills / Steps";
  etiquetteOrTip: string;
}

const CITY_LIFESTYLE_GUIDES: Record<string, DestinationLifestyleGuide> = {
  "guntur-india": {
    famousDishes: [
      "Guntur Mirchi Bajji",
      "Gongura Pachadi & Andhra Vegetarian Meals",
      "Punugulu & Pesarattu Upma",
      "Karam Dosa & Natu Kodi specialties",
    ],
    reasonableFoodNote:
      "Clean Andhra tiffins and unlimited midday vegetarian meals are widely affordable around Brodipet and Arundelpet (~₹90–₹220 per meal per person).",
    reasonableFoodArea: "Brodipet, Lakshmipuram & Arundelpet, Guntur",
    reasonableFoodMapQuery: "clean budget Andhra vegetarian meals restaurants Brodipet Guntur",
    localTransitSummary:
      "Frequent city buses and shared autos connect Guntur Junction, Brodipet, Amaravati, and Vijayawada; verify APSRTC timings before early starts.",
    stayZones: [
      {
        zoneName: "Arundelpet & Brodipet Central Zone",
        priceRangeLabel: "Budget (~₹800–₹1,500/night room est.)",
        livingQualityNote:
          "Quiet commercial-residential grid known for clean family-friendly lodges, pharmacies, and budget tiffin centers.",
        transitAccess: "10 min auto/bus from Guntur Railway Station & NTR Bus Stand.",
        mapSearchQuery: "clean low cost budget lodges Arundelpet Brodipet Guntur",
      },
      {
        zoneName: "Guntur Junction & Collector Office Road Belt",
        priceRangeLabel: "Budget (~₹700–₹1,300/night room est.)",
        livingQualityNote:
          "Convenient stay corridor for quick morning rail/bus departures toward Amaravati or Vijayawada.",
        transitAccess: "Walkable to Guntur Junction & major city bus stops.",
        mapSearchQuery: "affordable family lodges near Guntur Railway Station",
      },
    ],
  },
  "vijayawada-india": {
    famousDishes: [
      "Vijayawada Punugulu & Chutney",
      "Pesarattu & Idli Breakfasts",
      "Andhra Bamboo Biryani & Spicy Curries",
      "Bandaru Ladoo sweets",
    ],
    reasonableFoodNote:
      "Budget tiffin houses and full vegetarian Andhra thalis around Besant Road and Governorpet average ~₹100–₹240 per person.",
    reasonableFoodArea: "Governorpet, Besant Road & MG Road, Vijayawada",
    reasonableFoodMapQuery: "clean budget vegetarian Andhra tiffins Besant Road Vijayawada",
    localTransitSummary:
      "Pandit Nehru Bus Station (PNBS) and Vijayawada Junction link smoothly to Guntur, Indrakeeladri, and Undavalli.",
    stayZones: [
      {
        zoneName: "Governorpet & Besant Road Lodge Zone",
        priceRangeLabel: "Budget (~₹850–₹1,600/night room est.)",
        livingQualityNote:
          "Clean central neighborhood with ample family lodges, walking access to vegetarian dining, and easy Indrakeeladri auto rides.",
        transitAccess: "5–10 min from Vijayawada Junction & PNBS Bus Stand.",
        mapSearchQuery: "clean budget family lodges Governorpet Vijayawada",
      },
      {
        zoneName: "Benz Circle & MG Road Transit Corridor",
        priceRangeLabel: "Budget–Moderate (~₹1,100–₹2,400/night room est.)",
        livingQualityNote:
          "Modern wide avenues with cleaner street lighting and calmer evening neighborhood environment.",
        transitAccess: "Direct highway and bus access across East & South Vijayawada.",
        mapSearchQuery: "affordable clean hotels near Benz Circle Vijayawada",
      },
    ],
  },
  "visakhapatnam-india": {
    famousDishes: [
      "Bamboo Chicken (Bongulo Chicken)",
      "Vizag Coastal Seafood & Andhra Curry Meals",
      "Araku Valley Arabica Filter Coffee",
      "Pootharekulu sweets & Muri Mixture",
    ],
    reasonableFoodNote:
      "MVP Colony, Jagadamba Junction, and Dwaraka Nagar offer hygienic vegetarian meals and south coastal snacks around ~₹120–₹260 per person.",
    reasonableFoodArea: "Jagadamba Junction, Dwaraka Nagar & MVP Colony",
    reasonableFoodMapQuery: "clean budget Andhra vegetarian restaurants Dwaraka Nagar Visakhapatnam",
    localTransitSummary:
      "City buses and Beach Road autos keep transfers between RK Beach, Kailasagiri, and Rushikonda simple.",
    stayZones: [
      {
        zoneName: "Dwaraka Nagar & Dabagardens Zone",
        priceRangeLabel: "Budget (~₹900–₹1,700/night room est.)",
        livingQualityNote:
          "Central, clean residential-business pocket near bus/train terminals avoiding higher beachfront premiums.",
        transitAccess: "Walking distance to Dwaraka Bus Complex; 10 min to Railway Station.",
        mapSearchQuery: "clean budget lodges Dwaraka Nagar Visakhapatnam",
      },
      {
        zoneName: "MVP Colony Quiet Family Sector",
        priceRangeLabel: "Budget–Moderate (~₹1,200–₹2,500/night room est.)",
        livingQualityNote:
          "Tree-lined residential neighborhood close to Kailasagiri and calmer coastal avenues.",
        transitAccess: "Easy local auto access to Beach Road & Rushikonda.",
        mapSearchQuery: "affordable clean guesthouses MVP Colony Visakhapatnam",
      },
    ],
  },
  "tirupati-india": {
    famousDishes: [
      "Tirupati Srivari Laddu & Temple Prasadam",
      "Pure Vegetarian Idli, Pongal & Filter Coffee",
      "Pulihora (Tamarind Rice) & South Indian Banana-Leaf Meals",
    ],
    reasonableFoodNote:
      "Pure vegetarian Andhra/Tamil meals and tiffin halls near Alipiri, TK Street, and TTD cottages typically run ~₹80–₹200 per person.",
    reasonableFoodArea: "Alipiri Road, KT Road & Tilak Road, Tirupati",
    reasonableFoodMapQuery: "clean pure vegetarian budget meals Tirupati",
    localTransitSummary:
      "Official APSRTC buses climb Tirumala ghat continuously; verify return shuttle tickets and Tiruchanoor local autos.",
    stayZones: [
      {
        zoneName: "Alipiri Link Road & TTD Pilgrim Guest Zones",
        priceRangeLabel: "Budget (~₹600–₹1,400/night room est.)",
        livingQualityNote:
          "Hygienic, alcohol-free family pilgrimage environment with early morning access to Tirumala buses.",
        transitAccess: "Direct access to Alipiri Toll Gate & APSRTC ghat shuttles.",
        mapSearchQuery: "clean budget family lodges Alipiri Road Tirupati",
      },
      {
        zoneName: "Tirupati Railway Station / Srinivasam Belt",
        priceRangeLabel: "Budget (~₹750–₹1,500/night room est.)",
        livingQualityNote:
          "Well-lit transit hub with pure vegetarian eateries and walkable access to train platforms.",
        transitAccess: "Steps from Tirupati Main Railway Station and Central Bus Stand.",
        mapSearchQuery: "clean affordable family lodges near Tirupati Railway Station",
      },
    ],
  },
  "hyderabad-india": {
    famousDishes: [
      "Hyderabadi Veg/Non-Veg Dum Biryani & Mirchi Ka Salan",
      "Irani Chai & Osmania Biscuits",
      "Sarvapindi & Telangana Meals",
      "Double Ka Meetha",
    ],
    reasonableFoodNote:
      "Abids, Kachiguda, Lakdikapul, and Ameerpet have busy clean Udipi tiffins, Irani tea bakeries, and thali joints (~₹120–₹280 per person).",
    reasonableFoodArea: "Abids, Lakdikapul, Kachiguda & Himayatnagar",
    reasonableFoodMapQuery: "clean budget vegetarian meals Irani cafe Abids Hyderabad",
    localTransitSummary:
      "Hyderabad Metro connects Secunderabad, Ameerpet, MGBS (Old City gate), and Hi-Tech rapidly at low fares.",
    stayZones: [
      {
        zoneName: "Abids / Kachiguda / Lakdikapul Central Metro Belt",
        priceRangeLabel: "Budget (~₹900–₹1,800/night room est.)",
        livingQualityNote:
          "Safe heritage-central neighborhoods with family lodges, metro stations, and plenty of vegetarian tiffins.",
        transitAccess: "Direct Red/Green Metro access to Charminar, Tank Bund & rail stations.",
        mapSearchQuery: "clean budget lodges Abids Kachiguda Metro Hyderabad",
      },
      {
        zoneName: "Ameerpet / SR Nagar Residential Zone",
        priceRangeLabel: "Budget (~₹850–₹1,700/night room est.)",
        livingQualityNote:
          "Student and family hub offering affordable hostels/guesthouses and modest dining prices.",
        transitAccess: "Major Metro interchange connecting East, West & Old City lines.",
        mapSearchQuery: "affordable clean guesthouses near Ameerpet Metro Hyderabad",
      },
    ],
  },
  "jaipur-india": {
    famousDishes: [
      "Dal Baati Churma & Gatte Ki Sabzi",
      "Pyaaz Kachori & Mirchi Bada",
      "Kulhad Lassi & Ghevar sweets",
      "Rajasthani Vegetarian Thali",
    ],
    reasonableFoodNote:
      "Bapu Bazaar, Sindhi Camp, and Bani Park offer clean thalis and street snacks around ~₹120–₹280 per person.",
    reasonableFoodArea: "MI Road, Sindhi Camp & Bani Park, Jaipur",
    reasonableFoodMapQuery: "budget clean Rajasthani vegetarian thali Bani Park MI Road Jaipur",
    localTransitSummary:
      "Jaipur Metro links Old City (Badi Choupad) with Railway Station; city buses & autos cover Amber Road.",
    stayZones: [
      {
        zoneName: "Bani Park Heritage Residential Zone",
        priceRangeLabel: "Budget (~₹950–₹1,800/night room est.)",
        livingQualityNote:
          "Tree-shaded peaceful neighborhood known for clean family homestays and safe residential atmosphere.",
        transitAccess: "5–10 min from Jaipur Junction Railway Station and Sindhi Camp Bus Stand.",
        mapSearchQuery: "clean budget homestays guesthouses Bani Park Jaipur",
      },
      {
        zoneName: "C-Scheme / Near Badi Choupad Metro Edge",
        priceRangeLabel: "Budget–Moderate (~₹1,300–₹2,600/night room est.)",
        livingQualityNote:
          "Clean urban blocks close to parks and walkable metro transit into Old City forts.",
        transitAccess: "Direct Metro / auto link to Hawa Mahal & City Palace.",
        mapSearchQuery: "affordable clean hotels near Jaipur Railway Station C-Scheme",
      },
    ],
  },
  "goa-india": {
    famousDishes: [
      "Goan Fish/Vegetarian Curry Rice & Sol Kadhi",
      "Bebinca & Poi Bakery Bread",
      "Vindaloo & Xacuti coastal specialties",
    ],
    reasonableFoodNote:
      "Local Panaji and Mapusa khanavals/thali houses offer filling Konkani meals (~₹150–₹300/person), far less costly than tourist beachfront shacks.",
    reasonableFoodArea: "Panaji Market, Mapusa & Margao Center",
    reasonableFoodMapQuery: "authentic budget Goan thali restaurants Panaji Margao",
    localTransitSummary:
      "Kadamba public buses link Panaji, Mapusa, and Margao economically; rent scooters only with valid license/helmet.",
    stayZones: [
      {
        zoneName: "Panaji / Altinho Clean Inland Quarter",
        priceRangeLabel: "Budget (~₹1,000–₹1,900/night room est.)",
        livingQualityNote:
          "Clean riverside capital area with calm streets, bakery breakfasts, and lower rates than Calangute strip.",
        transitAccess: "Central Kadamba Bus Stand links North & South Goa cheaply.",
        mapSearchQuery: "clean budget guesthouses homestays Panaji Goa",
      },
      {
        zoneName: "Canacona / Palolem Quiet Back-Lane Cottages",
        priceRangeLabel: "Budget (~₹1,100–₹2,000/night room est.)",
        livingQualityNote:
          "Peaceful green back-lanes steps behind South Goa bay without noisy party crowds.",
        transitAccess: "Near Canacona Railway Station.",
        mapSearchQuery: "clean budget cottages homestays near Palolem Canacona Goa",
      },
    ],
  },
  "varanasi-india": {
    famousDishes: [
      "Banarasi Kachori Sabzi & Tamatar Chaat",
      "Kulhad Thandai & Malaiyyo (seasonal winter)",
      "Pure Vegetarian Banarasi Thali",
    ],
    reasonableFoodNote:
      "Assi Ghat, Lanka, and Godowlia lanes serve wholesome vegetarian meals and famous snacks at ~₹80–₹220 per person.",
    reasonableFoodArea: "Assi Ghat, Lanka & Sigra, Varanasi",
    reasonableFoodMapQuery: "clean pure vegetarian Banarasi food Lanka Assi Ghat Varanasi",
    localTransitSummary:
      "Walk along linked stone river ghats; use battery e-rickshaws outside narrow pedestrian alleys.",
    stayZones: [
      {
        zoneName: "Assi Ghat / Lanka Peaceful Residential Belt",
        priceRangeLabel: "Budget (~₹850–₹1,700/night room est.)",
        livingQualityNote:
          "Calmer south ghat district favored by families and solo travellers for cleanliness and easy river access.",
        transitAccess: "20 min e-rickshaw from Varanasi Junction; walkable ghat start.",
        mapSearchQuery: "clean budget guesthouses homestays near Assi Ghat Varanasi",
      },
      {
        zoneName: "Sigra / Cantt Transit Zone",
        priceRangeLabel: "Budget (~₹900–₹1,800/night room est.)",
        livingQualityNote:
          "Spacious modern streets avoiding dense old alleys, handy for families with luggage.",
        transitAccess: "5–10 min from Varanasi Cantt Railway Station.",
        mapSearchQuery: "affordable clean family hotels Sigra Varanasi",
      },
    ],
  },
};

const STOP_METADATA_BY_ID: Record<string, ActivityExtraProperties> = {
  // Guntur
  "guntur-amaravati": {
    lat: 16.5734,
    lng: 80.3575,
    subCategory: "Historical Monument & Buddhist Heritage",
    bestTime: "08:00–11:00 AM (cooler riverside breeze)",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Quiet monument precinct; remove footwear near shrine sanctuaries.",
  },
  "guntur-kondaveedu": {
    lat: 16.2597,
    lng: 80.2644,
    subCategory: "Historical Fort & Scenic Ridge",
    bestTime: "07:30–10:30 AM or 04:00–05:30 PM",
    walkingLevel: "Moderate Walks",
    etiquetteOrTip: "Carry water bottles & sun cap on hilltop ramparts.",
  },
  "guntur-uppalapadu": {
    lat: 16.2611,
    lng: 80.4914,
    subCategory: "Nature & Wildlife Wetlands",
    bestTime: "07:00–09:30 AM or 04:00–05:30 PM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Best bird sightings Oct–Mar; keep noise low along tank walkways.",
  },
  "guntur-manasa-sarovaram": {
    lat: 16.2997,
    lng: 80.4365,
    subCategory: "Parks & Evening Walk",
    bestTime: "05:00–07:30 PM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Flat paved loop ideal for families.",
  },
  "guntur-kotappakonda": {
    lat: 16.1667,
    lng: 80.0258,
    subCategory: "Temple & Hilltop Sacred Site",
    bestTime: "07:00–10:30 AM",
    walkingLevel: "Moderate Walks",
    etiquetteOrTip: "Modest temple attire recommended; avoid Mahashivratri rush unless planned.",
  },
  // Vijayawada
  "vja-kanaka-durga": {
    lat: 16.5153,
    lng: 80.6061,
    subCategory: "Famous Temple & Hill Shrine",
    bestTime: "06:30–09:30 AM",
    walkingLevel: "Moderate Walks",
    etiquetteOrTip: "Traditional attire recommended; lockers available for phones/bags.",
  },
  "vja-undavalli": {
    lat: 16.4969,
    lng: 80.5819,
    subCategory: "Historical Rock-Cut Caves",
    bestTime: "09:00–11:30 AM",
    walkingLevel: "Moderate Walks",
    etiquetteOrTip: "Stone steps inside levels; ASI conservation ticket counter at gate.",
  },
  "vja-prakasam-bhavani": {
    lat: 16.5059,
    lng: 80.6048,
    subCategory: "Riverfront Landmark",
    bestTime: "05:30–07:30 PM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Cool evening river promenade.",
  },
  "vja-kondapalli": {
    lat: 16.6197,
    lng: 80.5269,
    subCategory: "Historical Fort & Craft Village",
    bestTime: "08:30–11:30 AM",
    walkingLevel: "Hills / Steps",
    etiquetteOrTip: "Wear grippy walking shoes for hilltop steps.",
  },
  // Visakhapatnam
  "vizag-kailasagiri": {
    lat: 17.7492,
    lng: 83.3422,
    subCategory: "Hilltop Sea View Park",
    bestTime: "04:30–07:00 PM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Paved hilltop pathways overlooking bay.",
  },
  "vizag-rk-beach": {
    lat: 17.7143,
    lng: 83.3237,
    subCategory: "Coastal Beach Promenade & Museums",
    bestTime: "06:00–09:00 AM or 05:00–07:30 PM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Do not enter deep surf—strong coastal undertow along RK Beach.",
  },
  "vizag-rushikonda": {
    lat: 17.7825,
    lng: 83.3851,
    subCategory: "Coastal Bay Beach",
    bestTime: "07:00–10:30 AM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Blue Flag shoreline facilities; carry sun protection.",
  },
  "vizag-simhachalam": {
    lat: 17.7664,
    lng: 83.2506,
    subCategory: "Historic Temple Precinct",
    bestTime: "07:30–10:30 AM",
    walkingLevel: "Moderate Walks",
    etiquetteOrTip: "Modest temple clothing; follow sanctum photography rules.",
  },
  // Tirupati
  "tpt-tirumala": {
    lat: 13.6833,
    lng: 79.3472,
    subCategory: "Sacred Hill Shrine",
    bestTime: "Booked Official TTD Slot",
    walkingLevel: "Moderate Walks",
    etiquetteOrTip: "Traditional dress mandatory inside sanctum; pre-book official TTD slot.",
  },
  "tpt-tiruchanoor": {
    lat: 13.6085,
    lng: 79.4508,
    subCategory: "Historic Temple Precinct",
    bestTime: "Morning or Late Afternoon",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Modest attire recommended.",
  },
  "tpt-chandragiri": {
    lat: 13.5835,
    lng: 79.3132,
    subCategory: "Historical Vijayanagara Fort",
    bestTime: "04:00–05:30 PM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Calm open monument lawns.",
  },
  // Hyderabad
  "hyd-charminar-laad": {
    lat: 17.3616,
    lng: 78.4747,
    subCategory: "Historical Monument & Bazaar",
    bestTime: "08:30–11:00 AM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Watch belongings in lively Old City market streets.",
  },
  "hyd-golconda": {
    lat: 17.3833,
    lng: 78.4011,
    subCategory: "Historical Hill Fortress",
    bestTime: "08:30–11:30 AM or 03:30–05:30 PM",
    walkingLevel: "Hills / Steps",
    etiquetteOrTip: "Sturdy shoes & drinking water helpful for citadel climb.",
  },
  "hyd-hussain-sagar": {
    lat: 17.4239,
    lng: 78.4738,
    subCategory: "Lakeside Park & Promenade",
    bestTime: "05:30–08:00 PM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Level paved lakeside path.",
  },
  "hyd-qutb-shahi": {
    lat: 17.3949,
    lng: 78.3968,
    subCategory: "Historical Heritage Tombs Park",
    bestTime: "08:30–11:00 AM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Quiet restored stone garden complex.",
  },
  // Jaipur
  "jaipur-amber-fort": {
    lat: 26.9855,
    lng: 75.8513,
    subCategory: "Historical Hilltop Fort",
    bestTime: "08:00–10:30 AM",
    walkingLevel: "Hills / Steps",
    etiquetteOrTip: "Arrive at opening to beat sun & bus groups.",
  },
  "jaipur-hawa-mahal": {
    lat: 26.9239,
    lng: 75.8267,
    subCategory: "Historical Architecture",
    bestTime: "08:30–10:30 AM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Morning sunlight hits eastern facade cleanly.",
  },
  "jaipur-city-palace": {
    lat: 26.9258,
    lng: 75.8237,
    subCategory: "Royal Palace & Observatory",
    bestTime: "10:30 AM–02:00 PM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Steps away from Hawa Mahal & Jantar Mantar.",
  },
  "jaipur-nahargarh": {
    lat: 26.9373,
    lng: 75.8155,
    subCategory: "Hilltop Sunset Fort",
    bestTime: "04:30–06:30 PM",
    walkingLevel: "Moderate Walks",
    etiquetteOrTip: "Confirm return transport before dark.",
  },
  "jaipur-johari-bazaar": {
    lat: 26.9195,
    lng: 75.8262,
    subCategory: "Traditional Old City Bazaar",
    bestTime: "05:30–08:00 PM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Keep small cash & compare crafts patiently.",
  },
  "jaipur-patrika-gate": {
    lat: 26.8421,
    lng: 75.8021,
    subCategory: "Architectural Gate & Gardens",
    bestTime: "07:00–09:00 AM",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Flat circular park setting.",
  },
};

export function getDestinationLifestyleGuide(params: {
  destinationId?: string | null;
  destinationName: string;
}): DestinationLifestyleGuide {
  const cleanId = params.destinationId?.startsWith("curated:")
    ? params.destinationId.slice("curated:".length)
    : params.destinationId;

  if (cleanId && CITY_LIFESTYLE_GUIDES[cleanId]) {
    return CITY_LIFESTYLE_GUIDES[cleanId];
  }

  const cityShort = params.destinationName.split(",")[0]?.trim() || params.destinationName;

  return {
    famousDishes: [
      `${cityShort} Regional Thali & Local Vegetarian Meals`,
      `${cityShort} Popular Breakfast Tiffins & Tea Stalls`,
      `Traditional Regional Sweets & Street Classics in ${cityShort}`,
    ],
    reasonableFoodNote: `Look for busy local messes, tiffin centers, and family vegetarian eateries near central market areas of ${cityShort} using Google Maps ratings for clean, affordable meals.`,
    reasonableFoodArea: `Main Bazaar / Station & Central Market Area, ${cityShort}`,
    reasonableFoodMapQuery: `clean budget vegetarian restaurants famous local food ${cityShort}`,
    localTransitSummary: `Check local municipal buses, metro rail (if available), and verified local auto stands near central ${cityShort} before planning cross-town transfers.`,
    stayZones: [
      {
        zoneName: `Central Market / Town Residential Zone (${cityShort})`,
        priceRangeLabel: "Budget (~₹800–₹1,600/night room est.)",
        livingQualityNote:
          "Safer populated neighborhood with clean budget lodges, family guesthouses, pharmacies, and affordable local tiffin access.",
        transitAccess: `Easy shared auto or local bus connectivity across ${cityShort}.`,
        mapSearchQuery: `clean budget family lodges guesthouses central ${cityShort}`,
      },
      {
        zoneName: `Railway Station / Main Bus Stand Transit Zone (${cityShort})`,
        priceRangeLabel: "Budget (~₹700–₹1,400/night room est.)",
        livingQualityNote:
          "Ideal for saving local taxi fares on early morning arrivals/departures—compare live traveler cleanliness reviews in Google Maps before booking.",
        transitAccess: "Walkable to main intercity transit terminals.",
        mapSearchQuery: `affordable clean lodges near railway station bus stand ${cityShort}`,
      },
    ],
  };
}

export function getActivityProperties(params: {
  googlePlaceId: string | null;
  category: string;
  title: string;
}): ActivityExtraProperties {
  const cleanId = params.googlePlaceId?.startsWith("curated:")
    ? params.googlePlaceId.slice("curated:".length)
    : params.googlePlaceId;

  if (cleanId && STOP_METADATA_BY_ID[cleanId]) {
    return STOP_METADATA_BY_ID[cleanId];
  }

  const t = params.title.toLowerCase();
  if (params.category === "RESTAURANT") {
    return {
      subCategory: "Regional Food Category",
      bestTime: "Peak lunch (12:30–14:00) or early dinner (19:30–20:30)",
      walkingLevel: "Easy / Flat",
      etiquetteOrTip: "Open Maps link to compare live hygiene ratings & menus nearby.",
    };
  }
  if (t.includes("temple") || t.includes("shrine") || t.includes("church") || t.includes("stupa")) {
    return {
      subCategory: "Temple / Sacred Heritage",
      bestTime: "Early morning or dusk for calmer darshan",
      walkingLevel: "Moderate Walks",
      etiquetteOrTip: "Wear modest clothing and check footwear/phone storage rules.",
    };
  }
  if (t.includes("fort") || t.includes("palace") || t.includes("museum") || t.includes("cave")) {
    return {
      subCategory: "Historical Monument",
      bestTime: "08:30–11:00 AM before midday warmth",
      walkingLevel: "Moderate Walks",
      etiquetteOrTip: "Confirm entry ticket counters and closed weekdays externally.",
    };
  }
  return {
    subCategory: "Sightseeing & Local Culture",
    bestTime: "Morning or late afternoon light",
    walkingLevel: "Easy / Flat",
    etiquetteOrTip: "Confirm live hours & access directly in Google Maps before going.",
  };
}

export function calculateHaversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371e3;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function formatApproxDistanceLabel(meters: number | null | undefined): string | null {
  if (typeof meters !== "number" || !Number.isFinite(meters) || meters <= 0) {
    return null;
  }
  if (meters < 1000) {
    return `~${Math.max(100, Math.round(meters / 50) * 50)} m straight-line`;
  }
  return `~${(meters / 1000).toFixed(1)} km straight-line`;
}
