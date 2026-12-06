import { convertFromInrEstimate, convertToInrEstimate, roundMoney } from "@/lib/budget/calculator";
import { buildGoogleFlightsSearchUrl } from "@/lib/maps/links";
import { resolveFlightRoute, type AirportRecord } from "@/lib/planner/airports";
import { calculateHaversineDistanceMeters } from "@/lib/planner/guide-enrichment";
import { normalizeText } from "@/lib/planner/destinations";
import type { IntercityTransportMode, TravelStyle } from "@/lib/validation/trip";

/** Average commercial jet cruise speed (km/h) for point-to-point flight estimates. */
export const FLIGHT_CRUISE_SPEED_KMH = 750;
/** Taxi, climb, approach, and landing turnaround buffer (minutes) added to flight time. */
export const FLIGHT_TAXI_AND_CLIMB_MINUTES = 30;
/** Pre-departure check-in and security screening buffer (minutes) at the origin airport. */
export const AIRPORT_CHECKIN_BUFFER_MINUTES = 120;
/** Post-landing baggage claim and terminal exit buffer (minutes) at the destination airport. */
export const AIRPORT_BAGGAGE_EXIT_MINUTES = 45;
/** Average road transfer speed (km/h) between city centers and nearby commercial airports. */
export const AIRPORT_TRANSFER_SPEED_KMH = 38;
/** Fixed pickup/congestion buffer (minutes) per city-to-airport ground transfer leg. */
export const AIRPORT_TRANSFER_FIXED_MINUTES = 10;

/** Average express rail speed (km/h) used when estimating overland train durations. */
export const TRAIN_CRUISE_SPEED_KMH = 56;
/** Origin/destination station buffer (minutes) for door-to-door rail estimates. */
export const TRAIN_STATION_BUFFER_MINUTES = 45;
/** Average intercity coach speed (km/h) used when estimating highway bus durations. */
export const BUS_CRUISE_SPEED_KMH = 44;
/** Terminal boarding/exit buffer (minutes) for door-to-door bus estimates. */
export const BUS_TERMINAL_BUFFER_MINUTES = 35;

/** One-way road distance threshold (km) above which AUTO recommends considering FLIGHT. */
export const LONG_DISTANCE_FLIGHT_THRESHOLD_KM = 700;

/**
 * One-way per-person economy base airfare distance bands in INR (before style multipliers).
 * These are offline planning estimates only, never live airline pricing.
 */
export const FLIGHT_FARE_BANDS_INR: ReadonlyArray<{
  maxGreatCircleKm: number;
  oneWayPerPersonBaseInr: number;
}> = [
  { maxGreatCircleKm: 500, oneWayPerPersonBaseInr: 3200 },
  { maxGreatCircleKm: 1000, oneWayPerPersonBaseInr: 4600 },
  { maxGreatCircleKm: 2000, oneWayPerPersonBaseInr: 6400 },
  { maxGreatCircleKm: 4000, oneWayPerPersonBaseInr: 14500 },
  { maxGreatCircleKm: 7500, oneWayPerPersonBaseInr: 28000 },
  { maxGreatCircleKm: Number.POSITIVE_INFINITY, oneWayPerPersonBaseInr: 46000 },
];

/** Multiplier scaling economy flight estimates by selected travel style. */
export const FLIGHT_STYLE_MULTIPLIERS: Record<TravelStyle, number> = {
  BUDGET: 0.85,
  MODERATE: 1.0,
  LUXURY: 2.1,
};

/**
 * One-way taxi/cab transfer fare bands per vehicle (up to 4 pax) in INR by airport road km.
 */
export const AIRPORT_TRANSFER_COST_BANDS_INR: ReadonlyArray<{
  maxRoadKm: number;
  perCabInr: number;
}> = [
  { maxRoadKm: 15, perCabInr: 450 },
  { maxRoadKm: 35, perCabInr: 850 },
  { maxRoadKm: 75, perCabInr: 1550 },
  { maxRoadKm: Number.POSITIVE_INFINITY, perCabInr: 2600 },
];

export const FLIGHT_AIRPORT_OVER_BAND_PER_KM_INR = 24;

export type ResolvedIntercityMode =
  | "TRAIN"
  | "BUS"
  | "FLIGHT"
  | "FLIGHT_OR_LONG_RAIL"
  | "LOCAL_ONLY";

export interface LocalTransitModeOption {
  mode: string;
  typicalFareInr: string;
  availabilityNote: string;
}

export interface CityTransitInfrastructure {
  hubName: string;
  lat: number;
  lng: number;
  hasRail: boolean;
  railHubName: string | null;
  hasIntercityBus: boolean;
  busHubName: string | null;
  hasMetro: boolean;
  metroLabel: string | null;
  hasBoatOrFerry: boolean;
  boatLabel: string | null;
  airportCode: string | null;
  dailyLocalPerPersonInr: Record<TravelStyle, number>;
  localModes: LocalTransitModeOption[];
}

export interface JourneyScheduleWindow {
  hasIntercityTravel: boolean;
  oneWayTravelMinutes: number;
  roundTripTravelMinutes: number;
  day1ArrivalStartTime: string;
  lastDayReturnCutoffTime: string;
  feasibilityStatus: "COMFORTABLE" | "TIGHT_TRANSIT" | "NEEDS_FLIGHT_OR_MORE_DAYS";
  summaryLine: string;
}

export interface StopToStopHopCalculation {
  dayNumber: number;
  fromTitle: string;
  toTitle: string;
  straightMeters: number;
  roadKm: number;
  travelMinutes: number;
  recommendedMode: string;
  estimatedFareInCurrency: number;
}

export interface FlightEstimateDetails {
  available: boolean;
  label: string;
  originAirport: AirportRecord | null;
  destinationAirport: AirportRecord | null;
  greatCircleKm: number | null;
  originTransferRoadKm: number | null;
  destinationTransferRoadKm: number | null;
  originTransferMinutes: number | null;
  destinationTransferMinutes: number | null;
  estimatedFlightMinutes: number | null;
  doorToDoorMinutes: number | null;
  estimatedTransferRoundTripCost: number | null;
  estimatedRoundTripCost: number | null;
  rangeLabel: string;
  note: string;
  googleFlightsUrl: string | null;
  unavailableReason: string | null;
}

export interface ExpectedTravelCalculation {
  originLabel: string | null;
  destinationLabel: string;
  approxRoadKmOneWay: number | null;
  distanceBasisLabel: string;
  requestedIntercityMode: IntercityTransportMode;
  resolvedIntercityMode: ResolvedIntercityMode;
  modeFallbackWarning: string | null;
  flightAdvisoryNote: string | null;
  estimatedFlightSavingsMinutes: number | null;
  trainEstimate: {
    available: boolean;
    label: string;
    estimatedDoorToDoorMinutes: number | null;
    estimatedRoundTripCost: number | null;
    rangeLabel: string;
    note: string;
  };
  busEstimate: {
    available: boolean;
    label: string;
    estimatedDoorToDoorMinutes: number | null;
    estimatedRoundTripCost: number | null;
    rangeLabel: string;
    note: string;
  };
  flightEstimate: FlightEstimateDetails;
  recommendedIntercityMode: ResolvedIntercityMode;
  intercityAllocatedCost: number;
  localTransitAllocatedCost: number;
  dailyLocalRateInCurrency: number;
  existingLocalModes: LocalTransitModeOption[];
  unavailableModesNote: string;
  transportSummaryLine: string;
  journeyWindow: JourneyScheduleWindow;
  stopTransfers: StopToStopHopCalculation[];
  totalStopTransfersCost: number;
}

const CITY_TRANSIT_PROFILES: Record<string, CityTransitInfrastructure> = {
  "guntur-india": {
    hubName: "Guntur, Andhra Pradesh",
    lat: 16.3067,
    lng: 80.4365,
    hasRail: true,
    railHubName: "Guntur Junction (GNT)",
    hasIntercityBus: true,
    busHubName: "NTR Bus Station (APSRTC)",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "VGA (~52 km via Vijayawada)",
    dailyLocalPerPersonInr: { BUDGET: 180, MODERATE: 380, LUXURY: 950 },
    localModes: [
      {
        mode: "APSRTC City & Rural Buses",
        typicalFareInr: "₹15–₹55/ride",
        availabilityNote: "Connects NTR Bus Stand, Brodipet, Amaravati & Kotappakonda.",
      },
      {
        mode: "Shared Autos",
        typicalFareInr: "₹20–₹50/hop",
        availabilityNote: "Frequent along Brodipet, Arundelpet & Guntur Station belt.",
      },
      {
        mode: "Private Auto-Rickshaws",
        typicalFareInr: "₹90–₹260/trip",
        availabilityNote: "Direct rides for forts/temples (agree fare or use app upfront).",
      },
      {
        mode: "MEMU / Passenger Rail",
        typicalFareInr: "₹20–₹50/one-way",
        availabilityNote: "Fast rail hops connecting Guntur–Mangalagiri–Vijayawada.",
      },
    ],
  },
  "vijayawada-india": {
    hubName: "Vijayawada, Andhra Pradesh",
    lat: 16.5062,
    lng: 80.648,
    hasRail: true,
    railHubName: "Vijayawada Junction (BZA)",
    hasIntercityBus: true,
    busHubName: "Pandit Nehru Bus Station (PNBS)",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "VGA (Gannavaram)",
    dailyLocalPerPersonInr: { BUDGET: 200, MODERATE: 420, LUXURY: 1100 },
    localModes: [
      {
        mode: "APSRTC City Buses & Ghat Shuttles",
        typicalFareInr: "₹15–₹45/ride",
        availabilityNote: "Major city network plus special Indrakeeladri hill shuttle buses.",
      },
      {
        mode: "Shared & Metered Auto-Rickshaws",
        typicalFareInr: "₹20–₹220/ride",
        availabilityNote: "Everywhere between PNBS, Railway Station, Benz Circle & Undavalli.",
      },
      {
        mode: "MEMU / Local Trains",
        typicalFareInr: "₹20–₹45/one-way",
        availabilityNote: "Frequent BZA–Guntur–Tenali commuter rail corridor.",
      },
    ],
  },
  "visakhapatnam-india": {
    hubName: "Visakhapatnam, Andhra Pradesh",
    lat: 17.6868,
    lng: 83.2185,
    hasRail: true,
    railHubName: "Visakhapatnam Junction (VSKP)",
    hasIntercityBus: true,
    busHubName: "Dwaraka Bus Station (RTC Complex)",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "VTZ",
    dailyLocalPerPersonInr: { BUDGET: 240, MODERATE: 520, LUXURY: 1400 },
    localModes: [
      {
        mode: "APSRTC City Buses",
        typicalFareInr: "₹15–₹60/ride",
        availabilityNote: "Connects RTC Complex, RK Beach, Simhachalam & Bheemili road.",
      },
      {
        mode: "Auto-Rickshaws & Shared Autos",
        typicalFareInr: "₹25–₹250/ride",
        availabilityNote: "Widely available along Beach Road and MVP Colony.",
      },
      {
        mode: "Araku Valley Vistadome / Passenger Train",
        typicalFareInr: "₹70–₹650/one-way",
        availabilityNote: "Scenic morning rail route if extending to Araku.",
      },
      {
        mode: "Kailasagiri Ropeway / Road",
        typicalFareInr: "₹100–₹200/approx",
        availabilityNote: "Cable car or hilltop road shuttle up to Kailasagiri viewpoint.",
      },
    ],
  },
  "tirupati-india": {
    hubName: "Tirupati, Andhra Pradesh",
    lat: 13.6288,
    lng: 79.4192,
    hasRail: true,
    railHubName: "Tirupati Main (TPTY) & Renigunta (RU)",
    hasIntercityBus: true,
    busHubName: "Tirupati Central Bus Stand (APSRTC)",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "TIR",
    dailyLocalPerPersonInr: { BUDGET: 220, MODERATE: 450, LUXURY: 1200 },
    localModes: [
      {
        mode: "APSRTC Sapthagiri Tirumala Buses",
        typicalFareInr: "₹60–₹95/one-way",
        availabilityNote: "Frequent official ghat buses running up to Tirumala hill.",
      },
      {
        mode: "TTD Free Dharma Rathams (Hill Shuttles)",
        typicalFareInr: "Free",
        availabilityNote: "Circulate across shrines inside Tirumala complex.",
      },
      {
        mode: "Shared Autos & Footpaths (Alipiri)",
        typicalFareInr: "₹20–₹180/trip",
        availabilityNote: "Local town autos plus sacred Alipiri & Srivari Mettu stone stair paths.",
      },
    ],
  },
  "hyderabad-india": {
    hubName: "Hyderabad, Telangana",
    lat: 17.385,
    lng: 78.4867,
    hasRail: true,
    railHubName: "Secunderabad (SC), Hyderabad (HYB) & Kacheguda (KCG)",
    hasIntercityBus: true,
    busHubName: "MGBS Imlibun & JBS (TSRTC)",
    hasMetro: true,
    metroLabel: "Hyderabad Metro Rail (Red, Blue & Green Lines)",
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "HYD",
    dailyLocalPerPersonInr: { BUDGET: 250, MODERATE: 550, LUXURY: 1500 },
    localModes: [
      {
        mode: "Hyderabad Metro Rail",
        typicalFareInr: "₹15–₹60/trip",
        availabilityNote: "Clean AC rail linking Miyapur, Ameerpet, MGBS, Parade Ground & Hitec.",
      },
      {
        mode: "TSRTC City Buses & MMTS Trains",
        typicalFareInr: "₹15–₹45/ride",
        availabilityNote: "Budget transit covering Old City, Charminar, Golconda & Lingampally.",
      },
      {
        mode: "Auto-Rickshaws & App Cabs",
        typicalFareInr: "₹70–₹280/ride",
        availabilityNote: "Last-mile reach to Golconda Fort & Hussain Sagar promenade.",
      },
    ],
  },
  "jaipur-india": {
    hubName: "Jaipur, Rajasthan",
    lat: 26.9124,
    lng: 75.7873,
    hasRail: true,
    railHubName: "Jaipur Junction (JP)",
    hasIntercityBus: true,
    busHubName: "Sindhi Camp Bus Terminal (RSRTC)",
    hasMetro: true,
    metroLabel: "Jaipur Metro (Pink Line)",
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "JAI",
    dailyLocalPerPersonInr: { BUDGET: 280, MODERATE: 600, LUXURY: 1600 },
    localModes: [
      {
        mode: "Jaipur Metro (Pink Line)",
        typicalFareInr: "₹12–₹35/ride",
        availabilityNote: "Directly serves Badi Chaupar & Choti Chaupar in Pink City.",
      },
      {
        mode: "JCTSL Low-Floor Buses",
        typicalFareInr: "₹15–₹40/ride",
        availabilityNote: "AC & standard buses connecting Ajmeri Gate to Amber road corridor.",
      },
      {
        mode: "E-Rickshaws & Auto-Rickshaws",
        typicalFareInr: "₹30–₹220/hop",
        availabilityNote: "Handy inside Walled City bazaars and Amber Fort hill ascent.",
      },
    ],
  },
  "goa-india": {
    hubName: "Goa (Panaji / Madgaon)",
    lat: 15.4909,
    lng: 73.8278,
    hasRail: true,
    railHubName: "Madgaon (MAO), Thivim (THVM) & Karmali",
    hasIntercityBus: true,
    busHubName: "Panaji, Mapusa & Margao KTC Bus Stands",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: true,
    boatLabel: "River Mandovi Public Ro-Ro Ferries (Free for pedestrians)",
    airportCode: "GOI / GOX",
    dailyLocalPerPersonInr: { BUDGET: 320, MODERATE: 750, LUXURY: 1900 },
    localModes: [
      {
        mode: "Kadamba (KTC) & Private Coastal Buses",
        typicalFareInr: "₹15–₹60/ride",
        availabilityNote: "Affordable inter-town buses between Panaji, Mapusa, Calangute & Margao.",
      },
      {
        mode: "Government River Ferries",
        typicalFareInr: "Free for foot passengers",
        availabilityNote: "Scenic short crossings across Mandovi/Zuari river corridors.",
      },
      {
        mode: "Two-Wheeler Rentals / App Taxis",
        typicalFareInr: "₹350–₹500/day scooter (excl. fuel)",
        availabilityNote: "Requires valid driving license & mandatory helmets.",
      },
    ],
  },
  "varanasi-india": {
    hubName: "Varanasi, Uttar Pradesh",
    lat: 25.3176,
    lng: 82.9739,
    hasRail: true,
    railHubName: "Varanasi Jn (BSB), Banaras (BSBS) & Pt. DD Upadhyaya (DDU)",
    hasIntercityBus: true,
    busHubName: "Chaudhary Charan Singh Cantt Bus Stand",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: true,
    boatLabel: "Ganga River Shared / Row Boats along Ghats",
    airportCode: "VNS",
    dailyLocalPerPersonInr: { BUDGET: 240, MODERATE: 500, LUXURY: 1400 },
    localModes: [
      {
        mode: "Battery E-Rickshaws & Autos",
        typicalFareInr: "₹20–₹150/hop",
        availabilityNote: "Main transport connecting Cantt, Sigra, Assi, Lanka & Godowlia barrier.",
      },
      {
        mode: "City Buses",
        typicalFareInr: "₹15–₹40/ride",
        availabilityNote: "EV buses connecting Railway Station, Sarnath & BHU gate.",
      },
      {
        mode: "Shared / Private Ghat Boats",
        typicalFareInr: "₹150–₹400/person",
        availabilityNote: "Sunrise/evening Ganga rides between Assi & Dashashwamedh (weather permitting).",
      },
      {
        mode: "Pedestrian Ghat Walkways",
        typicalFareInr: "Free",
        availabilityNote: "80+ stone river ghats linked continuously by foot lanes.",
      },
    ],
  },
  "udaipur-india": {
    hubName: "Udaipur, Rajasthan",
    lat: 24.5854,
    lng: 73.7125,
    hasRail: true,
    railHubName: "Udaipur City (UDZ)",
    hasIntercityBus: true,
    busHubName: "Udiapol RSRTC Bus Stand",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: true,
    boatLabel: "Lake Pichola / Fateh Sagar Boats",
    airportCode: "UDR",
    dailyLocalPerPersonInr: { BUDGET: 260, MODERATE: 580, LUXURY: 1550 },
    localModes: [
      {
        mode: "Shared Tempos & Auto-Rickshaws",
        typicalFareInr: "₹20–₹200/ride",
        availabilityNote: "Primary navigation in narrow Old City lanes near Jagdish Temple.",
      },
      {
        mode: "City Buses",
        typicalFareInr: "₹15–₹35/ride",
        availabilityNote: "Links Railway Station, Udiapol, and outer suburbs.",
      },
      {
        mode: "Lake Pichola Boats & Karni Mata Ropeway",
        typicalFareInr: "₹150–₹450/approx",
        availabilityNote: "Optional scenic lake cruises and ropeway views.",
      },
    ],
  },
  "munnar-india": {
    hubName: "Munnar, Kerala",
    lat: 10.0889,
    lng: 77.0595,
    hasRail: false,
    railHubName: "Nearest Rail: Aluva (AWY ~108 km) or Ernakulam (ERS ~125 km)",
    hasIntercityBus: true,
    busHubName: "Munnar KSRTC Bus Stand",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "COK (~110 km)",
    dailyLocalPerPersonInr: { BUDGET: 350, MODERATE: 850, LUXURY: 2100 },
    localModes: [
      {
        mode: "KSRTC Hill Buses",
        typicalFareInr: "₹20–₹80/ride",
        availabilityNote: "Crucial low-cost mountain buses to Mattupetty, Top Station & Kochi/Aluva.",
      },
      {
        mode: "Local Auto-Rickshaws & Hill Taxis",
        typicalFareInr: "₹150–₹1,200/circuit",
        availabilityNote: "Tea-estate roads are winding hills; no metro or city rail inside Munnar.",
      },
    ],
  },
  "kyoto-japan": {
    hubName: "Kyoto, Japan",
    lat: 35.0116,
    lng: 135.7681,
    hasRail: true,
    railHubName: "Kyoto Station (JR / Shinkansen / Kintetsu)",
    hasIntercityBus: true,
    busHubName: "Kyoto Station Bus Terminal",
    hasMetro: true,
    metroLabel: "Kyoto Municipal Subway (Karasuma & Tozai Lines)",
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "KIX / ITM",
    dailyLocalPerPersonInr: { BUDGET: 700, MODERATE: 1200, LUXURY: 2600 },
    localModes: [
      {
        mode: "Kyoto Subway + JR Local Trains",
        typicalFareInr: "₹120–₹280/ride est.",
        availabilityNote: "Subway + JR lines reach Fushimi Inari, Arashiyama, and Central Kyoto rapidly.",
      },
      {
        mode: "Kyoto City Buses (Subway + Bus Day Pass)",
        typicalFareInr: "₹130/ride or day pass",
        availabilityNote: "Reaches Kinkaku-ji, Gion & eastern temples directly.",
      },
    ],
  },
  "lisbon-portugal": {
    hubName: "Lisbon, Portugal",
    lat: 38.7223,
    lng: -9.1393,
    hasRail: true,
    railHubName: "Santa Apolónia / Oriente / Rossio",
    hasIntercityBus: true,
    busHubName: "Sete Rios & Oriente Bus Terminals",
    hasMetro: true,
    metroLabel: "Metro de Lisboa (4 Lines)",
    hasBoatOrFerry: true,
    boatLabel: "Transtejo Tagus River Ferries (Cais do Sodré ↔ Cacilhas)",
    airportCode: "LIS",
    dailyLocalPerPersonInr: { BUDGET: 650, MODERATE: 1250, LUXURY: 2800 },
    localModes: [
      {
        mode: "Carris Trams, Funiculars & Metro (Navegante Card)",
        typicalFareInr: "₹160–₹250/ride or 24h pass",
        availabilityNote: "Covers Alfama trams, Baixa metro, and Sintra/Cascais suburban CP trains.",
      },
      {
        mode: "Tagus River Ferries",
        typicalFareInr: "₹140–₹300/ride est.",
        availabilityNote: "Connects central Lisbon waterfront across the Tagus.",
      },
    ],
  },
  // Major Indian origin/transit hubs (used cleanly for Origin -> Destination route estimation)
  "chennai": {
    hubName: "Chennai, Tamil Nadu",
    lat: 13.0827,
    lng: 80.2707,
    hasRail: true,
    railHubName: "MGR Chennai Central (MAS) & Egmore (MS)",
    hasIntercityBus: true,
    busHubName: "Koyambedu / Kilambakkam (SETC)",
    hasMetro: true,
    metroLabel: "Chennai Metro & MRTS Suburban Rail",
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "MAA",
    dailyLocalPerPersonInr: { BUDGET: 220, MODERATE: 480, LUXURY: 1350 },
    localModes: [
      { mode: "Chennai Metro & Suburban EMU", typicalFareInr: "₹10–₹50", availabilityNote: "Fast rail backbone across city corridors." },
      { mode: "MTC City Buses & Autos", typicalFareInr: "₹15–₹220", availabilityNote: "Wide coverage along Marina, Mylapore & temples." },
    ],
  },
  "bengaluru": {
    hubName: "Bengaluru, Karnataka",
    lat: 12.9716,
    lng: 77.5946,
    hasRail: true,
    railHubName: "KSR Bengaluru (SBC) & Yesvantpur (YPR)",
    hasIntercityBus: true,
    busHubName: "Kempegowda (Majestic) KSRTC Terminal",
    hasMetro: true,
    metroLabel: "Namma Metro (Purple, Green & Yellow Lines)",
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "BLR",
    dailyLocalPerPersonInr: { BUDGET: 260, MODERATE: 580, LUXURY: 1600 },
    localModes: [
      { mode: "Namma Metro", typicalFareInr: "₹15–₹60", availabilityNote: "Avoids peak traffic across central hubs." },
      { mode: "BMTC Buses & Auto-Rickshaws", typicalFareInr: "₹15–₹250", availabilityNote: "Vayu Vajra airport buses and city AC fleet." },
    ],
  },
  "mumbai": {
    hubName: "Mumbai, Maharashtra",
    lat: 19.076,
    lng: 72.8777,
    hasRail: true,
    railHubName: "CSMT, Mumbai Central (MMCT) & LTT",
    hasIntercityBus: true,
    busHubName: "Dadar / Borivali / MSRTC Hubs",
    hasMetro: true,
    metroLabel: "Mumbai Suburban Local Trains & Metro",
    hasBoatOrFerry: true,
    boatLabel: "Gateway Ferry / Ro-Ro (to Elephanta / Mandwa)",
    airportCode: "BOM",
    dailyLocalPerPersonInr: { BUDGET: 260, MODERATE: 600, LUXURY: 1700 },
    localModes: [
      { mode: "Suburban Local Trains & Mumbai Metro", typicalFareInr: "₹10–₹60", availabilityNote: "Fastest north–south corridor transport." },
      { mode: "BEST Buses & Kaali-Peeli Taxis/Autos", typicalFareInr: "₹10–₹250", availabilityNote: "Metered cabs in South Mumbai, autos in suburbs." },
    ],
  },
  "delhi": {
    hubName: "New Delhi, Delhi NCR",
    lat: 28.6139,
    lng: 77.209,
    hasRail: true,
    railHubName: "New Delhi (NDLS), Old Delhi (DLI) & NZM",
    hasIntercityBus: true,
    busHubName: "Kashmere Gate / Anand Vihar ISBT",
    hasMetro: true,
    metroLabel: "Delhi Metro Rail (10+ Lines)",
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "DEL",
    dailyLocalPerPersonInr: { BUDGET: 260, MODERATE: 580, LUXURY: 1650 },
    localModes: [
      { mode: "Delhi Metro", typicalFareInr: "₹15–₹60", availabilityNote: "Covers Old Delhi, Central monuments & airport express." },
      { mode: "DTC Buses & E-Rickshaws/Autos", typicalFareInr: "₹15–₹220", availabilityNote: "Affordable last-mile hops." },
    ],
  },
  "rajahmundry": {
    hubName: "Rajahmundry, Andhra Pradesh",
    lat: 17.0005,
    lng: 81.804,
    hasRail: true,
    railHubName: "Rajahmundry (RJY)",
    hasIntercityBus: true,
    busHubName: "Rajahmundry Kotipalli / APSRTC Stand",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: true,
    boatLabel: "Godavari River Boats (Papikondalu route seasonal)",
    airportCode: "RJA",
    dailyLocalPerPersonInr: { BUDGET: 200, MODERATE: 420, LUXURY: 1000 },
    localModes: [
      { mode: "APSRTC Buses & Autos", typicalFareInr: "₹15–₹180", availabilityNote: "City & Godavari pushkar ghat access." },
      { mode: "Godavari River Boats", typicalFareInr: "Verify tourism dock", availabilityNote: "Seasonal river cruises when dam levels permit." },
    ],
  },
  "nellore": {
    hubName: "Nellore, Andhra Pradesh",
    lat: 14.4426,
    lng: 79.9865,
    hasRail: true,
    railHubName: "Nellore (NLR)",
    hasIntercityBus: true,
    busHubName: "Atmakur / Nellore APSRTC Terminal",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "TIR (~120 km)",
    dailyLocalPerPersonInr: { BUDGET: 180, MODERATE: 380, LUXURY: 950 },
    localModes: [
      { mode: "APSRTC City/District Buses", typicalFareInr: "₹15–₹60", availabilityNote: "Links Nellore bus stand, Ranganatha Temple & Mypadu coast." },
      { mode: "Shared Autos & Autos", typicalFareInr: "₹20–₹200", availabilityNote: "Standard short-hop local transit (no metro)." },
    ],
  },
  "kakinada": {
    hubName: "Kakinada, Andhra Pradesh",
    lat: 16.9891,
    lng: 82.2475,
    hasRail: true,
    railHubName: "Kakinada Town (CCT) / Port (COA)",
    hasIntercityBus: true,
    busHubName: "Kakinada APSRTC Complex",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "RJA (~60 km)",
    dailyLocalPerPersonInr: { BUDGET: 180, MODERATE: 380, LUXURY: 950 },
    localModes: [
      { mode: "APSRTC Buses & Shared Autos", typicalFareInr: "₹15–₹180", availabilityNote: "Covers Kakinada port, Coringa sanctuary & Annavaram." },
    ],
  },
  "kochi": {
    hubName: "Kochi, Kerala",
    lat: 9.9312,
    lng: 76.2673,
    hasRail: true,
    railHubName: "Ernakulam Junction (ERS) & Town (ERN)",
    hasIntercityBus: true,
    busHubName: "Vyttila Mobility Hub & Ernakulam KSRTC",
    hasMetro: true,
    metroLabel: "Kochi Metro & Water Metro Ferries",
    hasBoatOrFerry: true,
    boatLabel: "SWTD & Kochi Water Metro Ferries",
    airportCode: "COK",
    dailyLocalPerPersonInr: { BUDGET: 220, MODERATE: 500, LUXURY: 1400 },
    localModes: [
      { mode: "Kochi Metro & Water Metro Boats", typicalFareInr: "₹20–₹60/ride", availabilityNote: "Links Ernakulam, Fort Kochi, Vypeen & High Court." },
      { mode: "KSRTC Buses & Auto-Rickshaws", typicalFareInr: "₹15–₹180/ride", availabilityNote: "Frequent feeder connections." },
    ],
  },
  "kolkata": {
    hubName: "Kolkata, West Bengal",
    lat: 22.5726,
    lng: 88.3639,
    hasRail: true,
    railHubName: "Howrah (HWH) & Sealdah (SDAH)",
    hasIntercityBus: true,
    busHubName: "Esplanade / Babughat Bus Terminals",
    hasMetro: true,
    metroLabel: "Kolkata Metro (including East-West Howrah tunnel)",
    hasBoatOrFerry: true,
    boatLabel: "Hooghly River Public Ferries",
    airportCode: "CCU",
    dailyLocalPerPersonInr: { BUDGET: 200, MODERATE: 460, LUXURY: 1350 },
    localModes: [
      { mode: "Kolkata Metro & Trams", typicalFareInr: "₹10–₹35", availabilityNote: "Quick north–south & Howrah–Esplanade travel." },
      { mode: "Hooghly Ferries, Buses & Yellow Taxis", typicalFareInr: "₹6–₹220", availabilityNote: "Iconic low-cost river ferries & street transit." },
    ],
  },
  "pune": {
    hubName: "Pune, Maharashtra",
    lat: 18.5204,
    lng: 73.8567,
    hasRail: true,
    railHubName: "Pune Junction (PUNE)",
    hasIntercityBus: true,
    busHubName: "Swargate & Shivajinagar MSRTC",
    hasMetro: true,
    metroLabel: "Pune Metro (Purple & Aqua Lines)",
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "PNQ",
    dailyLocalPerPersonInr: { BUDGET: 230, MODERATE: 520, LUXURY: 1450 },
    localModes: [
      { mode: "Pune Metro & PMPML Buses", typicalFareInr: "₹15–₹50", availabilityNote: "Links Shivajinagar, Deccan, Station & PCMC." },
      { mode: "Metered Auto-Rickshaws", typicalFareInr: "₹40–₹220", availabilityNote: "Best for Shaniwar Wada, Parvati Hill & fort approaches." },
    ],
  },
  "sattenapalli": {
    hubName: "Sattenapalli, Andhra Pradesh",
    lat: 16.3962,
    lng: 80.1497,
    hasRail: true,
    railHubName: "Sattenapalli Railway Station (SAP)",
    hasIntercityBus: true,
    busHubName: "Sattenapalli APSRTC Bus Stand",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "VGA (~95 km)",
    dailyLocalPerPersonInr: { BUDGET: 150, MODERATE: 320, LUXURY: 800 },
    localModes: [
      { mode: "APSRTC Town & Express Buses", typicalFareInr: "₹15–₹55", availabilityNote: "Frequent Guntur–Sattenapalli–Vijayawada corridor buses." },
      { mode: "Shared & Auto-Rickshaws", typicalFareInr: "₹20–₹150", availabilityNote: "Main local transport (no metro)." },
    ],
  },
  "tenali": {
    hubName: "Tenali, Andhra Pradesh",
    lat: 16.2367,
    lng: 80.6442,
    hasRail: true,
    railHubName: "Tenali Junction (TEL)",
    hasIntercityBus: true,
    busHubName: "Tenali APSRTC Bus Station",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "VGA (~55 km)",
    dailyLocalPerPersonInr: { BUDGET: 160, MODERATE: 340, LUXURY: 850 },
    localModes: [
      { mode: "APSRTC Buses & MEMU Rail", typicalFareInr: "₹15–₹50", availabilityNote: "Direct rail & road links to Vijayawada and Guntur." },
      { mode: "Shared Autos", typicalFareInr: "₹15–₹120", availabilityNote: "Town feeder transport." },
    ],
  },
  "narasaraopet": {
    hubName: "Narasaraopet, Andhra Pradesh",
    lat: 16.236,
    lng: 80.049,
    hasRail: true,
    railHubName: "Narasaraopet (NRT)",
    hasIntercityBus: true,
    busHubName: "Narasaraopet APSRTC Stand",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: null,
    dailyLocalPerPersonInr: { BUDGET: 150, MODERATE: 320, LUXURY: 800 },
    localModes: [
      { mode: "APSRTC Buses (for Kotappakonda) & Autos", typicalFareInr: "₹15–₹150", availabilityNote: "Direct access to Kotappakonda hill & Guntur corridor." },
    ],
  },
  "mangalagiri": {
    hubName: "Mangalagiri, Andhra Pradesh",
    lat: 16.4307,
    lng: 80.568,
    hasRail: true,
    railHubName: "Mangalagiri (MAG)",
    hasIntercityBus: true,
    busHubName: "Mangalagiri APSRTC Stand",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "VGA (~32 km)",
    dailyLocalPerPersonInr: { BUDGET: 160, MODERATE: 350, LUXURY: 850 },
    localModes: [
      { mode: "APSRTC Vijayawada–Guntur Corridor Buses & Autos", typicalFareInr: "₹15–₹140", availabilityNote: "Serves Panakala Narasimha Temple & handloom streets." },
    ],
  },
  "ongole": {
    hubName: "Ongole, Andhra Pradesh",
    lat: 15.5057,
    lng: 80.0499,
    hasRail: true,
    railHubName: "Ongole (OGL)",
    hasIntercityBus: true,
    busHubName: "Ongole APSRTC Stand",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: null,
    dailyLocalPerPersonInr: { BUDGET: 170, MODERATE: 360, LUXURY: 900 },
    localModes: [
      { mode: "APSRTC Buses & Autos", typicalFareInr: "₹15–₹180", availabilityNote: "Covers Kothapatnam beach & NH-16 corridor." },
    ],
  },
  "eluru": {
    hubName: "Eluru, Andhra Pradesh",
    lat: 16.7107,
    lng: 81.0952,
    hasRail: true,
    railHubName: "Eluru (EE)",
    hasIntercityBus: true,
    busHubName: "Eluru New APSRTC Terminal",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "VGA (~45 km)",
    dailyLocalPerPersonInr: { BUDGET: 170, MODERATE: 360, LUXURY: 900 },
    localModes: [
      { mode: "APSRTC Buses & Shared Autos", typicalFareInr: "₹15–₹160", availabilityNote: "Direct gateway toward Kolleru Lake & Vijayawada." },
    ],
  },
  "warangal": {
    hubName: "Warangal, Telangana",
    lat: 17.9689,
    lng: 79.5941,
    hasRail: true,
    railHubName: "Kazipet Jn (KZJ) & Warangal (WL)",
    hasIntercityBus: true,
    busHubName: "Hanamkonda & Warangal TSRTC",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: null,
    dailyLocalPerPersonInr: { BUDGET: 200, MODERATE: 420, LUXURY: 1050 },
    localModes: [
      { mode: "TSRTC City Buses & Auto-Rickshaws", typicalFareInr: "₹15–₹220", availabilityNote: "Connects Thousand Pillar Temple, Fort Warangal & Ramappa route." },
    ],
  },
  "madurai": {
    hubName: "Madurai, Tamil Nadu",
    lat: 9.9252,
    lng: 78.1198,
    hasRail: true,
    railHubName: "Madurai Junction (MDU)",
    hasIntercityBus: true,
    busHubName: "Mattuthavani MGR Bus Terminus",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "IXM",
    dailyLocalPerPersonInr: { BUDGET: 200, MODERATE: 450, LUXURY: 1150 },
    localModes: [
      { mode: "TNSTC Town Buses & Auto-Rickshaws", typicalFareInr: "₹15–₹200", availabilityNote: "Compact heritage center around Meenakshi Amman Temple." },
    ],
  },
  "coimbatore": {
    hubName: "Coimbatore, Tamil Nadu",
    lat: 11.0168,
    lng: 76.9558,
    hasRail: true,
    railHubName: "Coimbatore Junction (CBE)",
    hasIntercityBus: true,
    busHubName: "Gandhipuram & Ukkadam Bus Stands",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "CJB",
    dailyLocalPerPersonInr: { BUDGET: 210, MODERATE: 480, LUXURY: 1200 },
    localModes: [
      { mode: "TNSTC City Buses & Autos", typicalFareInr: "₹15–₹240", availabilityNote: "Frequent buses connecting Marudhamalai, Isha corridor & Mettupalayam." },
    ],
  },
  "mysuru": {
    hubName: "Mysuru, Karnataka",
    lat: 12.2958,
    lng: 76.6394,
    hasRail: true,
    railHubName: "Mysuru Junction (MYS)",
    hasIntercityBus: true,
    busHubName: "KSRTC Suburban Bus Stand",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "MYQ",
    dailyLocalPerPersonInr: { BUDGET: 220, MODERATE: 500, LUXURY: 1300 },
    localModes: [
      { mode: "KSRTC City Buses & Autos", typicalFareInr: "₹15–₹200", availabilityNote: "Frequent buses to Chamundi Hill, Mysuru Palace & KRS/Brindavan." },
    ],
  },
  "ooty": {
    hubName: "Ooty (Udhagamandalam), Tamil Nadu",
    lat: 11.4102,
    lng: 76.695,
    hasRail: true,
    railHubName: "Udhagamandalam Nilgiri Mountain Railway (UAM)",
    hasIntercityBus: true,
    busHubName: "Ooty ATC Bus Stand",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: true,
    boatLabel: "Ooty Lake Pedal/Row Boats",
    airportCode: "CJB (~88 km)",
    dailyLocalPerPersonInr: { BUDGET: 280, MODERATE: 650, LUXURY: 1650 },
    localModes: [
      { mode: "Nilgiri Toy Train & TNSTC Hill Buses", typicalFareInr: "₹30–₹300", availabilityNote: "Connects Ooty, Coonoor & Mettupalayam cleanly." },
      { mode: "Local Autos & Hill Cabs", typicalFareInr: "₹100–₹800", availabilityNote: "Covers Doddabetta & tea gardens." },
    ],
  },
  "rishikesh": {
    hubName: "Rishikesh, Uttarakhand",
    lat: 30.0869,
    lng: 78.2676,
    hasRail: true,
    railHubName: "Yog Nagari Rishikesh (YNRK) & Haridwar (HW ~24 km)",
    hasIntercityBus: true,
    busHubName: "Rishikesh ISBT",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "DED (Jolly Grant ~21 km)",
    dailyLocalPerPersonInr: { BUDGET: 200, MODERATE: 450, LUXURY: 1200 },
    localModes: [
      { mode: "Vikram Shared Tempos & Autos", typicalFareInr: "₹20–₹150", availabilityNote: "Links Rishikesh town, Triveni Ghat, Ram Jhula & Laxman Jhula." },
    ],
  },
  "hampi": {
    hubName: "Hampi, Karnataka",
    lat: 15.335,
    lng: 76.46,
    hasRail: true,
    railHubName: "Hosapete Junction (HPT ~13 km)",
    hasIntercityBus: true,
    busHubName: "Hampi & Hosapete KSRTC",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: true,
    boatLabel: "Tungabhadra Coracle / Ferry Boat (seasonal)",
    airportCode: "VDY (~38 km)",
    dailyLocalPerPersonInr: { BUDGET: 240, MODERATE: 520, LUXURY: 1300 },
    localModes: [
      { mode: "KSRTC Buses, Autos & Bicycles", typicalFareInr: "₹20–₹450", availabilityNote: "Main ways to tour Hampi Bazaar, Vittala & Royal Enclosure." },
    ],
  },
  "pondicherry-india": {
    hubName: "Puducherry (Pondicherry), India",
    lat: 11.9416,
    lng: 79.8083,
    hasRail: true,
    railHubName: "Puducherry (PDY) & Villupuram Junction (VM ~38 km)",
    hasIntercityBus: true,
    busHubName: "Puducherry New Bus Stand (PRTC / TNSTC)",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "PNY / MAA (~145 km Chennai)",
    dailyLocalPerPersonInr: { BUDGET: 230, MODERATE: 520, LUXURY: 1350 },
    localModes: [
      { mode: "PRTC City Buses", typicalFareInr: "₹15–₹45/ride", availabilityNote: "Runs along White Town, Bus Stand & Auroville road." },
      { mode: "Auto-Rickshaws & Shared Autos", typicalFareInr: "₹40–₹240/hop", availabilityNote: "Main transport between Promenade, Auroville & Serenity Beach." },
      { mode: "Bicycle / Scooter Rentals", typicalFareInr: "₹250–₹450/day est.", availabilityNote: "Popular for White Town grid & coastal lanes (helmet/license required)." },
    ],
  },
  "manali-india": {
    hubName: "Manali, Himachal Pradesh, India",
    lat: 32.2396,
    lng: 77.1887,
    hasRail: false,
    railHubName: "Nearest Rail: Chandigarh (CDG ~295 km) / Ambala",
    hasIntercityBus: true,
    busHubName: "Manali ISBT (HRTC / HPTDC Volvo)",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "KUU (Bhuntar ~50 km)",
    dailyLocalPerPersonInr: { BUDGET: 320, MODERATE: 780, LUXURY: 1950 },
    localModes: [
      { mode: "HRTC Local Mountain Buses", typicalFareInr: "₹20–₹70/ride", availabilityNote: "Low-cost mountain buses to Vashisht, Old Manali & Solang valley." },
      { mode: "Shared Sumo & Auto-Rickshaws", typicalFareInr: "₹50–₹600/hop", availabilityNote: "Mountain terrain taxis; no metro or broad-gauge rail in Manali." },
    ],
  },
  "darjeeling-india": {
    hubName: "Darjeeling, West Bengal, India",
    lat: 27.041,
    lng: 88.2663,
    hasRail: true,
    railHubName: "Darjeeling DHR (DJ) / New Jalpaiguri (NJP ~75 km)",
    hasIntercityBus: true,
    busHubName: "Chowk Bazaar Bus & Shared Jeep Stand",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "IXB (Bagdogra ~70 km)",
    dailyLocalPerPersonInr: { BUDGET: 260, MODERATE: 620, LUXURY: 1600 },
    localModes: [
      { mode: "Shared Hill Jeeps (NJP/Siliguri & Local)", typicalFareInr: "₹180–₹300/seat from NJP", availabilityNote: "Primary uphill connectivity from plains." },
      { mode: "DHR Toy Train & Mall Footwalks", typicalFareInr: "Verify IRCTC DHR fare", availabilityNote: "Heritage hill rail; steep walkable town core (no metro)." },
    ],
  },
  "ladakh-india": {
    hubName: "Leh-Ladakh, India",
    lat: 34.1526,
    lng: 77.5771,
    hasRail: false,
    railHubName: "No railway inside Ladakh (Nearest Rail: Jammu Tawi / Chandigarh)",
    hasIntercityBus: true,
    busHubName: "Leh Main Bus Stand (JKSRTC / HRTC seasonal)",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "IXL (Kushok Bakula Rimpochee)",
    dailyLocalPerPersonInr: { BUDGET: 450, MODERATE: 1100, LUXURY: 2800 },
    localModes: [
      { mode: "JKSRTC Buses & Shared Taxis", typicalFareInr: "₹150–₹1,200/leg", availabilityNote: "Mountain highways via Manali/Srinagar open seasonally; flights operate year-round." },
    ],
  },
  "bangkok-thailand": {
    hubName: "Bangkok, Thailand",
    lat: 13.7563,
    lng: 100.5018,
    hasRail: true,
    railHubName: "Krung Thep Aphiwat Central Terminal",
    hasIntercityBus: true,
    busHubName: "Mo Chit / Ekkamai / Sai Tai Mai Terminals",
    hasMetro: true,
    metroLabel: "BTS Skytrain, MRT Subway & Airport Rail Link",
    hasBoatOrFerry: true,
    boatLabel: "Chao Phraya Express River Boats",
    airportCode: "BKK / DMK",
    dailyLocalPerPersonInr: { BUDGET: 450, MODERATE: 950, LUXURY: 2400 },
    localModes: [
      { mode: "BTS Skytrain & MRT Subway", typicalFareInr: "₹45–₹150/ride est.", availabilityNote: "Fast air-conditioned transit avoiding road traffic." },
      { mode: "Chao Phraya Express Boats", typicalFareInr: "₹40–₹90/ride est.", availabilityNote: "Reaches Grand Palace, Wat Arun & Chinatown cleanly." },
    ],
  },
  "bali-indonesia": {
    hubName: "Bali (Ubud & Coast), Indonesia",
    lat: -8.5069,
    lng: 115.2625,
    hasRail: false,
    railHubName: "No rail network on Bali island",
    hasIntercityBus: true,
    busHubName: "Mengwi Bus Terminal & Trans Metro Dewata",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: true,
    boatLabel: "Sanur / Padangbai Fast Boats & Gilimanuk Ferry",
    airportCode: "DPS (Ngurah Rai)",
    dailyLocalPerPersonInr: { BUDGET: 450, MODERATE: 1100, LUXURY: 2700 },
    localModes: [
      { mode: "Trans Metro Dewata Buses & App Ride-Hailing", typicalFareInr: "₹35–₹600/trip est.", availabilityNote: "Island roads rely on cars/scooters; zero metro/rail." },
    ],
  },
  "singapore-sg": {
    hubName: "Singapore",
    lat: 1.3521,
    lng: 103.8198,
    hasRail: true,
    railHubName: "Woodlands / Tanjong Pagar Cross-Border Rail Link",
    hasIntercityBus: true,
    busHubName: "Golden Mile / Queen Street Coach Hubs",
    hasMetro: true,
    metroLabel: "Singapore MRT & LRT",
    hasBoatOrFerry: true,
    boatLabel: "Sentosa / HarbourFront Island Ferries",
    airportCode: "SIN (Changi)",
    dailyLocalPerPersonInr: { BUDGET: 600, MODERATE: 1100, LUXURY: 2500 },
    localModes: [
      { mode: "Singapore MRT & Public Buses", typicalFareInr: "₹85–₹180/ride est.", availabilityNote: "Contactless card/SimplyGo covers entire island effortlessly." },
    ],
  },
  "dubai-uae": {
    hubName: "Dubai, United Arab Emirates",
    lat: 25.2048,
    lng: 55.2708,
    hasRail: false,
    railHubName: "RTA Urban Metro & Tram (no cross-country intercity rail)",
    hasIntercityBus: true,
    busHubName: "Al Ghubaiba & Ibn Battuta RTA Coach Terminals",
    hasMetro: true,
    metroLabel: "Dubai Metro (Red & Green Lines)",
    hasBoatOrFerry: true,
    boatLabel: "Dubai Creek Abras & RTA Ferries",
    airportCode: "DXB / DWC",
    dailyLocalPerPersonInr: { BUDGET: 550, MODERATE: 1200, LUXURY: 3000 },
    localModes: [
      { mode: "Dubai Metro & Trams (Nol Card)", typicalFareInr: "₹95–₹220/ride est.", availabilityNote: "Links DXB Airport, Downtown, Marina & Old Dubai." },
      { mode: "Traditional Dubai Creek Abras", typicalFareInr: "₹25/crossing est.", availabilityNote: "Classic 1 AED traditional wooden water crossing." },
    ],
  },
  "paris-france": {
    hubName: "Paris, France",
    lat: 48.8566,
    lng: 2.3522,
    hasRail: true,
    railHubName: "Gare du Nord, Gare de Lyon & Montparnasse",
    hasIntercityBus: true,
    busHubName: "Bercy Seine Coach Terminal",
    hasMetro: true,
    metroLabel: "Paris Métro & RER Commuter Rail",
    hasBoatOrFerry: true,
    boatLabel: "Seine River Batobus Shuttles",
    airportCode: "CDG / ORY",
    dailyLocalPerPersonInr: { BUDGET: 750, MODERATE: 1450, LUXURY: 3400 },
    localModes: [
      { mode: "Paris Métro, RER & RATP Buses", typicalFareInr: "₹190–₹260/ticket est.", availabilityNote: "Dense network across Louvre, Eiffel, Montmartre & Versailles RER C." },
    ],
  },
  "rome-italy": {
    hubName: "Rome, Italy",
    lat: 41.9028,
    lng: 12.4964,
    hasRail: true,
    railHubName: "Roma Termini & Tiburtina",
    hasIntercityBus: true,
    busHubName: "Roma Tiburtina Autostazione",
    hasMetro: true,
    metroLabel: "Rome Metro (Lines A, B & C)",
    hasBoatOrFerry: false,
    boatLabel: null,
    airportCode: "FCO / CIA",
    dailyLocalPerPersonInr: { BUDGET: 650, MODERATE: 1300, LUXURY: 3000 },
    localModes: [
      { mode: "ATAC Metro, Trams & Buses", typicalFareInr: "₹140/ride or 24h pass", availabilityNote: "Historic center piazzas are closely walkable." },
    ],
  },
  "london-uk": {
    hubName: "London, United Kingdom",
    lat: 51.5072,
    lng: -0.1276,
    hasRail: true,
    railHubName: "King's Cross, St Pancras, Victoria & Paddington",
    hasIntercityBus: true,
    busHubName: "Victoria Coach Station",
    hasMetro: true,
    metroLabel: "London Underground (Tube) & Elizabeth Line",
    hasBoatOrFerry: true,
    boatLabel: "Thames River Buses (Uber Boat)",
    airportCode: "LHR / LGW / STN",
    dailyLocalPerPersonInr: { BUDGET: 900, MODERATE: 1650, LUXURY: 3600 },
    localModes: [
      { mode: "London Underground Tube & Red Buses", typicalFareInr: "₹185–₹450/ride (daily cap)", availabilityNote: "Contactless card/Oyster daily cap protects your budget automatically." },
    ],
  },
  "tokyo-japan": {
    hubName: "Tokyo, Japan",
    lat: 35.6762,
    lng: 139.6503,
    hasRail: true,
    railHubName: "Tokyo Station, Shinjuku & Ueno",
    hasIntercityBus: true,
    busHubName: "Busta Shinjuku Express Bus Terminal",
    hasMetro: true,
    metroLabel: "Tokyo Metro, Toei Subway & JR Yamanote Loop",
    hasBoatOrFerry: true,
    boatLabel: "Sumida River Water Bus",
    airportCode: "HND / NRT",
    dailyLocalPerPersonInr: { BUDGET: 750, MODERATE: 1400, LUXURY: 3100 },
    localModes: [
      { mode: "JR Trains & Tokyo Metro (Suica/Pasmo)", typicalFareInr: "₹110–₹260/ride est.", availabilityNote: "Fast, punctual rail coverage across Asakusa, Shibuya & Ueno." },
    ],
  },
  "kathmandu-nepal": {
    hubName: "Kathmandu & Pokhara, Nepal",
    lat: 27.7172,
    lng: 85.324,
    hasRail: false,
    railHubName: "No rail connecting Kathmandu/Pokhara valley",
    hasIntercityBus: true,
    busHubName: "Gongabu New Bus Park & Kantipath Tourist Buses",
    hasMetro: false,
    metroLabel: null,
    hasBoatOrFerry: true,
    boatLabel: "Phewa Lake Boats (Pokhara)",
    airportCode: "KTM / PKR",
    dailyLocalPerPersonInr: { BUDGET: 260, MODERATE: 600, LUXURY: 1550 },
    localModes: [
      { mode: "Tourist Coaches (Kathmandu–Pokhara) & Micro-Buses", typicalFareInr: "₹500–₹1,200 coach / ₹25 local", availabilityNote: "Highway buses take ~7–8h between Kathmandu & Pokhara." },
    ],
  },
};

export interface HubSearchSuggestion {
  destinationId: string;
  slug: string;
  name: string;
  country: string;
  region: string;
  fullName: string;
  bestSeason: string;
  source: "REGIONAL_HUB";
  lat: number;
  lng: number;
}

export function searchTransitHubSuggestions(query: string): HubSearchSuggestion[] {
  const q = normalizeText(query);
  if (!q) return [];

  const matches: HubSearchSuggestion[] = [];
  for (const [key, profile] of Object.entries(CITY_TRANSIT_PROFILES)) {
    const hay = normalizeText(`${key} ${profile.hubName} ${profile.railHubName ?? ""}`);
    if (!hay.includes(q)) continue;
    const parts = profile.hubName.split(",").map((s) => s.trim());
    const name = parts[0] || profile.hubName;
    const region = parts[1] || "";
    const isGlobalCity = key.includes("japan") || key.includes("portugal");
    const country = key.includes("japan") ? "Japan" : key.includes("portugal") ? "Portugal" : "India";
    matches.push({
      destinationId: `hub:${key}`,
      slug: key,
      name,
      country,
      region,
      fullName: isGlobalCity ? profile.hubName : `${profile.hubName}, India`,
      bestSeason: profile.hasRail ? `Rail: ${profile.railHubName}` : `Bus: ${profile.busHubName ?? "Local RTC"}`,
      source: "REGIONAL_HUB",
      lat: profile.lat,
      lng: profile.lng,
    });
  }
  return matches.slice(0, 6);
}

export function findTransitProfile(
  identifierOrName?: string | null,
  fallbackCoords?: { lat: number; lng: number; osmTransitFlags?: { hasRail: boolean; hasBus: boolean; hasMetro: boolean; hasFerry: boolean } } | null
): CityTransitInfrastructure {
  const rawLower = (identifierOrName ?? "").trim().toLowerCase();
  const cleanId = rawLower.replace(/^(curated|custom|hub):/, "");

  if (cleanId && CITY_TRANSIT_PROFILES[cleanId]) {
    return CITY_TRANSIT_PROFILES[cleanId];
  }

  const norm = normalizeText(identifierOrName ?? "");
  for (const [key, profile] of Object.entries(CITY_TRANSIT_PROFILES)) {
    const cityBase = normalizeText(key.split("-")[0] ?? key);
    const hubFirst = normalizeText((profile.hubName.split(",")[0] ?? "").split("(")[0] ?? "");
    if (
      (cityBase && norm.includes(cityBase)) ||
      (hubFirst && norm.includes(hubFirst))
    ) {
      return profile;
    }
  }

  const cityShort = identifierOrName?.split(",")[0]?.trim() || "Destination";
  const flags = fallbackCoords?.osmTransitFlags;
  const modes: LocalTransitModeOption[] = [];

  modes.push({
    mode: "Local City / District Buses",
    typicalFareInr: "₹15–₹60/ride est.",
    availabilityNote: `Primary budget public transit connecting central ${cityShort} bus stand & nearby sights.`,
  });

  if (flags?.hasMetro) {
    modes.push({
      mode: "Urban Metro / Light Rail",
      typicalFareInr: "₹15–₹60/ride est.",
      availabilityNote: `Verify metro lines & station exits in ${cityShort} via Google Maps.`,
    });
  }

  modes.push({
    mode: "Shared Autos & Local Auto-Rickshaws",
    typicalFareInr: "₹25–₹220/ride est.",
    availabilityNote: `Point-to-point transport between railway/bus stands, temples, and monuments in ${cityShort}.`,
  });

  if (flags?.hasFerry) {
    modes.push({
      mode: "Local Ferry / Water Crossing",
      typicalFareInr: "Verify dock locally",
      availabilityNote: "Check public ferry jetty timings & safety locally.",
    });
  }

  return {
    hubName: cityShort,
    lat: fallbackCoords?.lat ?? 0,
    lng: fallbackCoords?.lng ?? 0,
    hasRail: flags?.hasRail ?? true,
    railHubName: flags?.hasRail === false ? null : `${cityShort} Railway Station (verify nearest railhead in Maps)`,
    hasIntercityBus: true,
    busHubName: `${cityShort} Central Bus Stand`,
    hasMetro: Boolean(flags?.hasMetro),
    metroLabel: flags?.hasMetro ? `${cityShort} Metro` : null,
    hasBoatOrFerry: Boolean(flags?.hasFerry),
    boatLabel: flags?.hasFerry ? `${cityShort} Ferry/Waterways` : null,
    airportCode: null,
    dailyLocalPerPersonInr: { BUDGET: 220, MODERATE: 480, LUXURY: 1200 },
    localModes: modes,
  };
}

export interface IntercityModeResolution {
  effectiveMode: ResolvedIntercityMode;
  recommendedAutoMode: ResolvedIntercityMode;
  usedRequestedFallback: boolean;
  fallbackWarning: string | null;
  flightAdvisedInAuto: boolean;
  estimatedFlightSavingsMinutes: number | null;
  advisoryNote: string | null;
}

/**
 * Estimates one-way city-center <-> airport taxi/cab fare in INR for all travellers.
 */
export function estimateAirportTransferCostInr(
  roadKm: number,
  travellersCount: number
): number {
  const pax = Math.max(1, travellersCount);
  const vehicles = Math.max(1, Math.ceil(pax / 4));
  const cleanKm = Math.max(0, roadKm);
  if (cleanKm > 75) {
    return Math.round((cleanKm * FLIGHT_AIRPORT_OVER_BAND_PER_KM_INR + 350) * vehicles);
  }
  const band =
    AIRPORT_TRANSFER_COST_BANDS_INR.find((b) => cleanKm <= b.maxRoadKm) ??
    AIRPORT_TRANSFER_COST_BANDS_INR[AIRPORT_TRANSFER_COST_BANDS_INR.length - 1]!;
  return band.perCabInr * vehicles;
}

/**
 * Looks up the distance-band one-way economy fare in INR scaled by travel style.
 */
export function estimateFlightFarePerPersonOneWayInr(
  greatCircleKm: number,
  style: TravelStyle
): number {
  const cleanKm = Math.max(1, greatCircleKm);
  const band =
    FLIGHT_FARE_BANDS_INR.find((b) => cleanKm <= b.maxGreatCircleKm) ??
    FLIGHT_FARE_BANDS_INR[FLIGHT_FARE_BANDS_INR.length - 1]!;
  return Math.round(band.oneWayPerPersonBaseInr * FLIGHT_STYLE_MULTIPLIERS[style]);
}

function resolveAutoOverlandBaseline(
  estimates: {
    train: { available: boolean };
    bus: { available: boolean };
  },
  approxRoadKmOneWay: number | null
): ResolvedIntercityMode {
  const distanceBasis = approxRoadKmOneWay ?? 160;
  if (distanceBasis > 1400) return "FLIGHT_OR_LONG_RAIL";
  if (estimates.train.available) return "TRAIN";
  if (estimates.bus.available) return "BUS";
  return "FLIGHT_OR_LONG_RAIL";
}

function formatSavingsHoursLabel(savingsMinutes: number): string {
  return (Math.max(60, savingsMinutes) / 60).toFixed(1).replace(/\.0$/, "");
}

/**
 * Resolves the active intercity transport mode from user preference, route availability,
 * distances, and optional budget constraints.
 * - AUTO keeps existing overland selection and recommends FLIGHT on 700+ km routes without forcing it.
 * - Explicit TRAIN/BUS/FLIGHT uses the requested mode or falls back to AUTO with an explanatory warning.
 */
export function resolveIntercityMode(
  requestedMode: IntercityTransportMode,
  estimates: {
    train: {
      available: boolean;
      estimatedDoorToDoorMinutes: number | null;
      estimatedRoundTripCost: number | null;
    };
    bus: {
      available: boolean;
      estimatedDoorToDoorMinutes: number | null;
      estimatedRoundTripCost: number | null;
    };
    flight: {
      available: boolean;
      doorToDoorMinutes: number | null;
      estimatedRoundTripCost: number | null;
      unavailableReason: string | null;
    };
  },
  distances: {
    hasOrigin: boolean;
    approxRoadKmOneWay: number | null;
  },
  _budget?: { totalBudget?: number; currency?: string; budgetConstrained?: boolean }
): IntercityModeResolution {
  void _budget;
  if (!distances.hasOrigin) {
    return {
      effectiveMode: "LOCAL_ONLY",
      recommendedAutoMode: "LOCAL_ONLY",
      usedRequestedFallback: false,
      fallbackWarning: null,
      flightAdvisedInAuto: false,
      estimatedFlightSavingsMinutes: null,
      advisoryNote: null,
    };
  }

  const autoBaseline = resolveAutoOverlandBaseline(estimates, distances.approxRoadKmOneWay);
  const roadKm = distances.approxRoadKmOneWay ?? 0;

  const computeSavingsAgainstOverland = (modeMinutes: number | null): number | null => {
    if (!estimates.flight.available || estimates.flight.doorToDoorMinutes == null) return null;
    if (modeMinutes == null) return null;
    const diff = modeMinutes - estimates.flight.doorToDoorMinutes;
    return diff >= 90 ? diff : null;
  };

  const baselineOverlandMinutes =
    autoBaseline === "BUS"
      ? estimates.bus.estimatedDoorToDoorMinutes
      : (estimates.train.estimatedDoorToDoorMinutes ??
          (roadKm > 0 ? Math.round((roadKm / TRAIN_CRUISE_SPEED_KMH) * 60 + 45) : null));
  const flightAdvisedInAuto =
    roadKm >= LONG_DISTANCE_FLIGHT_THRESHOLD_KM && estimates.flight.available;
  const recommendedAutoMode: ResolvedIntercityMode = flightAdvisedInAuto ? "FLIGHT" : autoBaseline;

  if (requestedMode === "AUTO") {
    const savingsMin = flightAdvisedInAuto
      ? computeSavingsAgainstOverland(baselineOverlandMinutes)
      : null;
    const advisoryNote =
      flightAdvisedInAuto && savingsMin
        ? `Long corridor (~${roadKm} km road): Flight is recommended and could save about ${formatSavingsHoursLabel(savingsMin)} hours each way.`
        : flightAdvisedInAuto
          ? `Long corridor (~${roadKm} km road): Consider switching to Flight to maximize destination sightseeing time.`
          : null;

    return {
      effectiveMode: autoBaseline,
      recommendedAutoMode,
      usedRequestedFallback: false,
      fallbackWarning: null,
      flightAdvisedInAuto,
      estimatedFlightSavingsMinutes: savingsMin,
      advisoryNote,
    };
  }

  if (requestedMode === "FLIGHT") {
    if (estimates.flight.available) {
      return {
        effectiveMode: "FLIGHT",
        recommendedAutoMode: "FLIGHT",
        usedRequestedFallback: false,
        fallbackWarning: null,
        flightAdvisedInAuto: false,
        estimatedFlightSavingsMinutes: null,
        advisoryNote: null,
      };
    }
    const autoLabel = autoBaseline === "BUS" ? "Bus" : autoBaseline === "TRAIN" ? "Train" : "Auto";
    const flightReason = (
      estimates.flight.unavailableReason ?? "No commercial flight route available within 150 km"
    ).replace(/\.+$/, "");
    return {
      effectiveMode: autoBaseline,
      recommendedAutoMode,
      usedRequestedFallback: true,
      fallbackWarning: `${flightReason}; switched to Auto (${autoLabel}).`,
      flightAdvisedInAuto: false,
      estimatedFlightSavingsMinutes: null,
      advisoryNote: null,
    };
  }

  if (requestedMode === "TRAIN") {
    if (estimates.train.available) {
      const savingsMin =
        roadKm >= LONG_DISTANCE_FLIGHT_THRESHOLD_KM
          ? computeSavingsAgainstOverland(estimates.train.estimatedDoorToDoorMinutes)
          : null;
      return {
        effectiveMode: "TRAIN",
        recommendedAutoMode,
        usedRequestedFallback: false,
        fallbackWarning: null,
        flightAdvisedInAuto: Boolean(savingsMin),
        estimatedFlightSavingsMinutes: savingsMin,
        advisoryNote: savingsMin
          ? `Flight could save about ${formatSavingsHoursLabel(savingsMin)} hours each way on this corridor.`
          : null,
      };
    }
    const fallbackMode = estimates.bus.available
      ? "BUS"
      : estimates.flight.available
        ? "FLIGHT"
        : autoBaseline;
    return {
      effectiveMode: fallbackMode,
      recommendedAutoMode,
      usedRequestedFallback: true,
      fallbackWarning: `Direct train estimate unavailable for this corridor; switched to Auto (${fallbackMode}).`,
      flightAdvisedInAuto: false,
      estimatedFlightSavingsMinutes: null,
      advisoryNote: null,
    };
  }

  // requestedMode === "BUS"
  if (estimates.bus.available) {
    const savingsMin =
      roadKm >= LONG_DISTANCE_FLIGHT_THRESHOLD_KM
        ? computeSavingsAgainstOverland(estimates.bus.estimatedDoorToDoorMinutes)
        : null;
    return {
      effectiveMode: "BUS",
      recommendedAutoMode,
      usedRequestedFallback: false,
      fallbackWarning: null,
      flightAdvisedInAuto: Boolean(savingsMin),
      estimatedFlightSavingsMinutes: savingsMin,
      advisoryNote: savingsMin
        ? `Flight could save about ${formatSavingsHoursLabel(savingsMin)} hours each way on this corridor.`
        : null,
    };
  }

  const busFallbackMode = estimates.train.available
    ? "TRAIN"
    : estimates.flight.available
      ? "FLIGHT"
      : autoBaseline;
  return {
    effectiveMode: busFallbackMode,
    recommendedAutoMode,
    usedRequestedFallback: true,
    fallbackWarning: `Intercity bus is unsuitable or unavailable for this distance (~${roadKm} km); switched to Auto (${busFallbackMode}).`,
    flightAdvisedInAuto: false,
    estimatedFlightSavingsMinutes: null,
    advisoryNote: null,
  };
}

function buildWindowFromMinutes(params: {
  oneWayTravelMinutes: number;
  days: number;
  modeLabel: "Flight" | "Train" | "Bus";
  isFlight: boolean;
}): JourneyScheduleWindow {
  const { oneWayTravelMinutes, days, modeLabel, isFlight } = params;
  const roundTripTravelMinutes = oneWayTravelMinutes * 2;
  const oneWayHours = (oneWayTravelMinutes / 60).toFixed(1).replace(/\.0$/, "");
  const roundTripHours = (roundTripTravelMinutes / 60).toFixed(1).replace(/\.0$/, "");

  if (isFlight) {
    if (oneWayTravelMinutes <= 240) {
      return {
        hasIntercityTravel: true,
        oneWayTravelMinutes,
        roundTripTravelMinutes,
        day1ArrivalStartTime: "10:00",
        lastDayReturnCutoffTime: days === 1 ? "18:30" : "18:45",
        feasibilityStatus: "COMFORTABLE",
        summaryLine: `~${oneWayHours}h door-to-door Flight opens sightseeing from 10:00 on Day 1 and wraps by 18:${days === 1 ? "30" : "45"} on Day ${days}.`,
      };
    }
    if (oneWayTravelMinutes <= 390) {
      return {
        hasIntercityTravel: true,
        oneWayTravelMinutes,
        roundTripTravelMinutes,
        day1ArrivalStartTime: "11:30",
        lastDayReturnCutoffTime: "17:00",
        feasibilityStatus: days === 1 ? "TIGHT_TRANSIT" : "COMFORTABLE",
        summaryLine: `~${oneWayHours}h door-to-door Flight leaves Day 1 active from 11:30 and Day ${days} return cutoff at 17:00.`,
      };
    }
    if (oneWayTravelMinutes <= 540) {
      return {
        hasIntercityTravel: true,
        oneWayTravelMinutes,
        roundTripTravelMinutes,
        day1ArrivalStartTime: "12:30",
        lastDayReturnCutoffTime: "16:00",
        feasibilityStatus: days <= 1 ? "TIGHT_TRANSIT" : "COMFORTABLE",
        summaryLine: `~${oneWayHours}h door-to-door Flight starts sightseeing around 12:30 on Day 1 and wraps by 16:00 on Day ${days}.`,
      };
    }
    return {
      hasIntercityTravel: true,
      oneWayTravelMinutes,
      roundTripTravelMinutes,
      day1ArrivalStartTime: "14:30",
      lastDayReturnCutoffTime: "14:00",
      feasibilityStatus: days <= 2 ? "NEEDS_FLIGHT_OR_MORE_DAYS" : "TIGHT_TRANSIT",
      summaryLine: `Long-haul Flight (~${oneWayHours}h door-to-door each way): plan relaxed Day 1 arrival (14:30) and Day ${days} departure by 14:00.`,
    };
  }

  if (oneWayTravelMinutes <= 65) {
    return {
      hasIntercityTravel: true,
      oneWayTravelMinutes,
      roundTripTravelMinutes,
      day1ArrivalStartTime: "09:00",
      lastDayReturnCutoffTime: days === 1 ? "19:00" : "19:15",
      feasibilityStatus: "COMFORTABLE",
      summaryLine: `~${oneWayHours}h ${modeLabel} transit fits comfortably inside your ${days}-day window.`,
    };
  }
  if (oneWayTravelMinutes <= 115) {
    return {
      hasIntercityTravel: true,
      oneWayTravelMinutes,
      roundTripTravelMinutes,
      day1ArrivalStartTime: "10:00",
      lastDayReturnCutoffTime: days === 1 ? "18:30" : "18:45",
      feasibilityStatus: "COMFORTABLE",
      summaryLine: `Day 1 starts ~10:00 after ~${oneWayHours}h ${modeLabel} transit; Day ${days} wraps by ~18:30.`,
    };
  }
  if (oneWayTravelMinutes <= 300) {
    return {
      hasIntercityTravel: true,
      oneWayTravelMinutes,
      roundTripTravelMinutes,
      day1ArrivalStartTime: "12:00",
      lastDayReturnCutoffTime: "16:30",
      feasibilityStatus: days === 1 ? "TIGHT_TRANSIT" : "COMFORTABLE",
      summaryLine:
        days === 1
          ? `Same-day ~${roundTripHours}h ${modeLabel} round-trip leaves a 12:00-16:30 sightseeing window.`
          : `Day 1 begins at ~12:00 after ~${oneWayHours}h ${modeLabel}; Day ${days} departs by ~16:30.`,
    };
  }

  return {
    hasIntercityTravel: true,
    oneWayTravelMinutes,
    roundTripTravelMinutes,
    day1ArrivalStartTime: "14:30",
    lastDayReturnCutoffTime: "14:00",
    feasibilityStatus: days <= 2 && oneWayTravelMinutes > 540 ? "NEEDS_FLIGHT_OR_MORE_DAYS" : days <= 1 ? "NEEDS_FLIGHT_OR_MORE_DAYS" : "TIGHT_TRANSIT",
    summaryLine:
      days <= 2
        ? `Long corridor (~${roundTripHours}h ${modeLabel} round-trip): consider switching to Flight or extending past ${days} days.`
        : `Allow ~${oneWayHours}h ${modeLabel} each way (Day 1 from 14:30; Day ${days} wraps by 14:00).`,
  };
}

export function computeJourneyWindowForTrip(params: {
  approxRoadKmOneWay: number | null;
  durationDays: number;
  travelStyle: TravelStyle;
  hasOrigin: boolean;
  selectedMode?: ResolvedIntercityMode;
  modeOneWayMinutes?: number | null;
}): JourneyScheduleWindow {
  const days = Math.max(1, params.durationDays);
  if (!params.hasOrigin) {
    return {
      hasIntercityTravel: false,
      oneWayTravelMinutes: 0,
      roundTripTravelMinutes: 0,
      day1ArrivalStartTime: "09:00",
      lastDayReturnCutoffTime: "20:45",
      feasibilityStatus: "COMFORTABLE",
      summaryLine: `All ${days} ${days === 1 ? "day focuses" : "days focus"} directly on exploring preferred places inside your destination.`,
    };
  }

  if (
    params.selectedMode &&
    params.modeOneWayMinutes != null &&
    Number.isFinite(params.modeOneWayMinutes) &&
    params.modeOneWayMinutes > 0 &&
    (params.selectedMode === "FLIGHT" ||
      params.selectedMode === "TRAIN" ||
      params.selectedMode === "BUS")
  ) {
    return buildWindowFromMinutes({
      oneWayTravelMinutes: Math.round(params.modeOneWayMinutes),
      days,
      modeLabel:
        params.selectedMode === "FLIGHT"
          ? "Flight"
          : params.selectedMode === "BUS"
            ? "Bus"
            : "Train",
      isFlight: params.selectedMode === "FLIGHT",
    });
  }

  const km = params.approxRoadKmOneWay ?? 85;
  let oneWayTravelMinutes = 90;
  if (km <= 45) {
    oneWayTravelMinutes = 60;
  } else if (km <= 105) {
    oneWayTravelMinutes = 90;
  } else if (km <= 240) {
    oneWayTravelMinutes = Math.round((km / 48) * 60 + 20);
  } else if (km <= 500) {
    oneWayTravelMinutes = Math.round((km / 48) * 60 + 30);
  } else {
    oneWayTravelMinutes =
      params.travelStyle === "LUXURY" ? 210 : Math.round((km / 52) * 60 + 45);
  }

  const roundTripTravelMinutes = oneWayTravelMinutes * 2;
  const oneWayHours = (oneWayTravelMinutes / 60).toFixed(1).replace(/\.0$/, "");
  const roundTripHours = (roundTripTravelMinutes / 60).toFixed(1).replace(/\.0$/, "");

  if (oneWayTravelMinutes <= 65) {
    return {
      hasIntercityTravel: true,
      oneWayTravelMinutes,
      roundTripTravelMinutes,
      day1ArrivalStartTime: "09:00",
      lastDayReturnCutoffTime: days === 1 ? "19:00" : "19:15",
      feasibilityStatus: "COMFORTABLE",
      summaryLine: `~${oneWayHours}h onward + ~${oneWayHours}h return fits comfortably inside your ${days}-day window.`,
    };
  }

  if (oneWayTravelMinutes <= 115) {
    return {
      hasIntercityTravel: true,
      oneWayTravelMinutes,
      roundTripTravelMinutes,
      day1ArrivalStartTime: "10:00",
      lastDayReturnCutoffTime: days === 1 ? "18:30" : "18:45",
      feasibilityStatus: "COMFORTABLE",
      summaryLine: `Day 1 starts ~10:00 AM after ~${oneWayHours}h transit; Day ${days} wraps by ~18:30 so return home completes within ${days} ${days === 1 ? "day" : "days"}.`,
    };
  }

  if (oneWayTravelMinutes <= 300) {
    return {
      hasIntercityTravel: true,
      oneWayTravelMinutes,
      roundTripTravelMinutes,
      day1ArrivalStartTime: "12:00",
      lastDayReturnCutoffTime: "16:30",
      feasibilityStatus: days === 1 ? "TIGHT_TRANSIT" : "COMFORTABLE",
      summaryLine:
        days === 1
          ? `Same-day ~${roundTripHours}h round-trip transit leaves a focused midday-to-evening exploration window (12:00–16:30).`
          : `Day 1 begins at ~12:00 after ~${oneWayHours}h travel; Day ${days} departs by ~16:30 to finish return home within ${days} days.`,
    };
  }

  if (oneWayTravelMinutes <= 540) {
    return {
      hasIntercityTravel: true,
      oneWayTravelMinutes,
      roundTripTravelMinutes,
      day1ArrivalStartTime: "14:30",
      lastDayReturnCutoffTime: "14:00",
      feasibilityStatus: days <= 1 ? "NEEDS_FLIGHT_OR_MORE_DAYS" : "TIGHT_TRANSIT",
      summaryLine:
        days <= 1
          ? `Long corridor (~${roundTripHours}h round-trip Bus/Train): add 1–2 extra days or check express overnight travel so both journey and exploring fit cleanly.`
          : `Day 1 explores from 14:30 after ~${oneWayHours}h travel; Day ${days} concludes by 14:00 to complete the return journey inside ${days} days.`,
    };
  }

  return {
    hasIntercityTravel: true,
    oneWayTravelMinutes,
    roundTripTravelMinutes,
    day1ArrivalStartTime: "14:30",
    lastDayReturnCutoffTime: "14:00",
    feasibilityStatus: days <= 2 ? "NEEDS_FLIGHT_OR_MORE_DAYS" : "TIGHT_TRANSIT",
    summaryLine:
      days <= 2
        ? `Long corridor (~${roundTripHours}h overland round-trip): consider fast flight or extending past ${days} days to complete round-trip travel and sightseeing comfortably.`
        : `Allow overnight/express Day 1 arrival & Day ${days} afternoon departure (~${oneWayHours}h each way) to fit within ${days} days.`,
  };
}

export function estimateStopToStopTransfer(params: {
  dayNumber: number;
  fromTitle: string;
  toTitle: string;
  distanceMeters: number;
  destinationId: string;
  destinationName: string;
  travellersCount: number;
  travelStyle: TravelStyle;
  currency: string;
  budgetConstrained?: boolean;
}): StopToStopHopCalculation {
  const destProfile = findTransitProfile(params.destinationId || params.destinationName);
  const pax = Math.max(1, params.travellersCount);
  const style = params.budgetConstrained ? "BUDGET" : params.travelStyle;
  const roadKm = Math.max(0.4, Math.round((params.distanceMeters / 1000) * 1.25 * 10) / 10);

  let travelMinutes = 10;
  let recommendedMode = "Walk";
  let fareInr = 0;

  if (roadKm <= 1.1) {
    recommendedMode = "Walk";
    travelMinutes = Math.max(5, Math.round(roadKm * 14));
    fareInr = 0;
  } else if (roadKm <= 5.5) {
    travelMinutes = Math.max(10, Math.round(roadKm * 3.2 + 5));
    if (style === "BUDGET") {
      recommendedMode = destProfile.hasMetro ? "Metro / Shared Auto" : "Shared Auto / City Bus";
      fareInr = Math.max(20, Math.round(roadKm * 7)) * pax;
    } else if (style === "MODERATE") {
      recommendedMode = destProfile.hasMetro ? "Metro / Auto-Rickshaw" : "Auto-Rickshaw";
      const vehicles = Math.max(1, Math.ceil(pax / 3));
      fareInr = Math.max(50, Math.round(roadKm * 22 + 20)) * vehicles;
    } else {
      recommendedMode = "Cab / Private Auto";
      const vehicles = Math.max(1, Math.ceil(pax / 4));
      fareInr = Math.max(110, Math.round(roadKm * 32 + 40)) * vehicles;
    }
  } else {
    travelMinutes = Math.round(roadKm * 2.1 + 10);
    if (style === "BUDGET") {
      recommendedMode = destProfile.hasIntercityBus ? "Local RTC / City Bus" : "Shared Transit";
      fareInr = Math.max(25, Math.round(roadKm * 1.9)) * pax;
    } else if (style === "MODERATE") {
      recommendedMode = "Express City Bus / Auto";
      const vehicles = Math.max(1, Math.ceil(pax / 3));
      fareInr = Math.max(70, Math.round(roadKm * 11 + 30)) * vehicles;
    } else {
      recommendedMode = "Private Cab";
      const vehicles = Math.max(1, Math.ceil(pax / 4));
      fareInr = Math.max(180, Math.round(roadKm * 18 + 60)) * vehicles;
    }
  }

  return {
    dayNumber: params.dayNumber,
    fromTitle: params.fromTitle,
    toTitle: params.toTitle,
    straightMeters: params.distanceMeters,
    roadKm,
    travelMinutes,
    recommendedMode,
    estimatedFareInCurrency:
      fareInr === 0 ? 0 : convertFromInrEstimate(fareInr, params.currency),
  };
}

export function calculateExpectedTravelPlan(params: {
  originName?: string | null;
  originCoords?: { lat: number; lng: number } | null;
  destinationId: string;
  destinationName: string;
  destinationCoords?: {
    lat: number;
    lng: number;
    osmTransitFlags?: { hasRail: boolean; hasBus: boolean; hasMetro: boolean; hasFerry: boolean };
  } | null;
  durationDays: number;
  travellersCount: number;
  currency: string;
  travelStyle: TravelStyle;
  intercityTransportMode?: IntercityTransportMode;
  departureDate?: string | null;
  returnDate?: string | null;
  totalBudget?: number;
  totalStopDistanceMeters?: number;
  budgetConstrained?: boolean;
  plannedDaysForHops?: Array<{
    dayNumber: number;
    activities: Array<{ title: string; travelDistanceMeters: number | null }>;
  }>;
}): ExpectedTravelCalculation {
  const destProfile = findTransitProfile(
    params.destinationId || params.destinationName,
    params.destinationCoords
  );
  const destShort = params.destinationName.split(",")[0]?.trim() || params.destinationName;

  const trimmedOrigin = params.originName?.trim() || null;
  const originProfile = trimmedOrigin
    ? findTransitProfile(trimmedOrigin, params.originCoords ? { lat: params.originCoords.lat, lng: params.originCoords.lng } : null)
    : null;

  const effDestLat = destProfile.lat || params.destinationCoords?.lat || 0;
  const effDestLng = destProfile.lng || params.destinationCoords?.lng || 0;
  const effOrigLat = originProfile?.lat || params.originCoords?.lat || 0;
  const effOrigLng = originProfile?.lng || params.originCoords?.lng || 0;

  let approxRoadKmOneWay: number | null = null;
  if (trimmedOrigin && effDestLat !== 0 && effOrigLat !== 0) {
    const straightMeters = calculateHaversineDistanceMeters(
      effOrigLat,
      effOrigLng,
      effDestLat,
      effDestLng
    );
    const straightKm = straightMeters / 1000;
    // Same-city origin/dest check
    approxRoadKmOneWay = straightKm < 8 ? null : Math.round(straightKm * 1.22);
  }

  const pax = Math.max(1, params.travellersCount);
  const days = Math.max(1, params.durationDays);
  const style = params.budgetConstrained ? "BUDGET" : params.travelStyle;
  const requestedMode: IntercityTransportMode = params.intercityTransportMode ?? "AUTO";

  // 1. Intercity Train, Bus & Flight Expected Formulas
  let trainEstimate: ExpectedTravelCalculation["trainEstimate"] = {
    available: false,
    label: destProfile.railHubName ?? "Rail check required",
    estimatedDoorToDoorMinutes: null,
    estimatedRoundTripCost: null,
    rangeLabel: "Enter Starting Location for round-trip train estimate",
    note: destProfile.hasRail
      ? `Destination station: ${destProfile.railHubName}`
      : `${destProfile.railHubName ?? "No direct town station — use nearest railhead + connecting bus"}`,
  };

  let busEstimate: ExpectedTravelCalculation["busEstimate"] = {
    available: false,
    label: destProfile.busHubName ?? "Intercity Bus",
    estimatedDoorToDoorMinutes: null,
    estimatedRoundTripCost: null,
    rangeLabel: "Enter Starting Location for round-trip bus estimate",
    note: `Central bus hub: ${destProfile.busHubName ?? `${destShort} Bus Stand`}`,
  };

  let flightEstimate: FlightEstimateDetails = {
    available: false,
    label: destProfile.airportCode
      ? `Flight (${destProfile.airportCode})`
      : "Commercial Flight",
    originAirport: null,
    destinationAirport: null,
    greatCircleKm: null,
    originTransferRoadKm: null,
    destinationTransferRoadKm: null,
    originTransferMinutes: null,
    destinationTransferMinutes: null,
    estimatedFlightMinutes: null,
    doorToDoorMinutes: null,
    estimatedTransferRoundTripCost: null,
    estimatedRoundTripCost: null,
    rangeLabel: "Enter Starting Location for round-trip flight estimate",
    note: "Estimated fare range, not a live price.",
    googleFlightsUrl: null,
    unavailableReason: trimmedOrigin ? null : "Starting location required.",
  };

  let recommendedIntercityMode: ResolvedIntercityMode = "LOCAL_ONLY";
  let resolvedIntercityMode: ResolvedIntercityMode = "LOCAL_ONLY";
  let modeFallbackWarning: string | null = null;
  let flightAdvisoryNote: string | null = null;
  let estimatedFlightSavingsMinutes: number | null = null;
  let intercityInr = 0;

  if (trimmedOrigin) {
    const distanceBasis = approxRoadKmOneWay ?? 160; // Sensible regional fallback if unknown distant town
    const hasBothSameContinentLikely = distanceBasis <= 3200;

    // Train expected fare per person one-way (INR planning tiers)
    const trainAvailable = destProfile.hasRail && (originProfile?.hasRail ?? true) && hasBothSameContinentLikely;
    if (trainAvailable) {
      const oneWayPerPersonInr =
        distanceBasis <= 75
          ? style === "LUXURY"
            ? 120
            : style === "MODERATE"
              ? 65
              : 35 // MEMU / Passenger / Intercity 2S
          : distanceBasis <= 300
            ? style === "LUXURY"
              ? 550
              : style === "MODERATE"
                ? 240
                : 140 // Express 2S / Chair Car / SL
            : style === "LUXURY"
              ? Math.round(distanceBasis * 2.4)
              : style === "MODERATE"
                ? Math.round(distanceBasis * 1.15)
                : Math.round(distanceBasis * 0.65);

      const minRoundTripInr = Math.max(40, Math.round(oneWayPerPersonInr * 0.75 * 2 * pax));
      const maxRoundTripInr = Math.max(minRoundTripInr + 40, Math.round(oneWayPerPersonInr * 1.45 * 2 * pax));
      const midInr = Math.round(oneWayPerPersonInr * 2 * pax);

      const minConv = convertFromInrEstimate(minRoundTripInr, params.currency);
      const maxConv = convertFromInrEstimate(maxRoundTripInr, params.currency);
      const midConv = convertFromInrEstimate(midInr, params.currency);

      trainEstimate = {
        available: true,
        label: `Train (${destProfile.railHubName ?? "Railway Station"})`,
        estimatedDoorToDoorMinutes: Math.round(
          (distanceBasis / TRAIN_CRUISE_SPEED_KMH) * 60 + TRAIN_STATION_BUFFER_MINUTES
        ),
        estimatedRoundTripCost: midConv,
        rangeLabel: `~${minConv}–${maxConv} ${params.currency} (round-trip for ${pax})`,
        note:
          distanceBasis <= 75
            ? `MEMU / Intercity Passenger trains exist (~${distanceBasis} km corridor). Check IRCTC/NTES live.`
            : `Express 2S / Sleeper / AC rail (~${distanceBasis} km one-way est.). Check IRCTC live.`,
      };
    } else if (!trainEstimate.available) {
      trainEstimate = {
        ...trainEstimate,
        rangeLabel: "Not available for this route",
      };
    }

    // Bus expected fare per person one-way (overland corridors <= 1400 km)
    const busAvailable = distanceBasis <= 1400 && hasBothSameContinentLikely;
    if (busAvailable) {
      const busRatePerKmInr = style === "LUXURY" ? 3.2 : style === "MODERATE" ? 2.1 : 1.45;
      const oneWayBusPerPersonInr = Math.max(35, Math.round(distanceBasis * busRatePerKmInr));
      const minBusInr = Math.max(50, Math.round(oneWayBusPerPersonInr * 0.8 * 2 * pax));
      const maxBusInr = Math.round(oneWayBusPerPersonInr * 1.45 * 2 * pax);
      const midBusInr = Math.round(oneWayBusPerPersonInr * 2 * pax);

      busEstimate = {
        available: true,
        label: `Bus (${destProfile.busHubName ?? `${destShort} Bus Stand`})`,
        estimatedDoorToDoorMinutes: Math.round(
          (distanceBasis / BUS_CRUISE_SPEED_KMH) * 60 + BUS_TERMINAL_BUFFER_MINUTES
        ),
        estimatedRoundTripCost: convertFromInrEstimate(midBusInr, params.currency),
        rangeLabel: `~${convertFromInrEstimate(minBusInr, params.currency)}–${convertFromInrEstimate(maxBusInr, params.currency)} ${params.currency} (round-trip for ${pax})`,
        note: `Direct State RTC / Express coaches run between bus terminals (~${distanceBasis} km one-way est.).`,
      };
    } else {
      busEstimate = {
        ...busEstimate,
        rangeLabel: "Not available for this route",
        note: `Overland bus corridor unavailable for ~${distanceBasis} km routes.`,
      };
    }

    // Commercial Flight estimate via bundled offline OurAirports dataset
    const originCoordsResolved =
      effOrigLat !== 0 && effOrigLng !== 0 ? { lat: effOrigLat, lng: effOrigLng } : null;
    const destCoordsResolved =
      effDestLat !== 0 && effDestLng !== 0 ? { lat: effDestLat, lng: effDestLng } : null;
    const flightRoute = resolveFlightRoute(originCoordsResolved, destCoordsResolved);

    if (flightRoute.available) {
      const estimatedFlightMinutes = Math.round(
        (flightRoute.greatCircleKm / FLIGHT_CRUISE_SPEED_KMH) * 60 +
          FLIGHT_TAXI_AND_CLIMB_MINUTES
      );
      const originTransferMinutes = Math.max(
        15,
        Math.round(
          (flightRoute.originAirportRoadKm / AIRPORT_TRANSFER_SPEED_KMH) * 60 +
            AIRPORT_TRANSFER_FIXED_MINUTES
        )
      );
      const destinationTransferMinutes = Math.max(
        15,
        Math.round(
          (flightRoute.destAirportRoadKm / AIRPORT_TRANSFER_SPEED_KMH) * 60 +
            AIRPORT_TRANSFER_FIXED_MINUTES
        )
      );
      const doorToDoorMinutes =
        originTransferMinutes +
        AIRPORT_CHECKIN_BUFFER_MINUTES +
        estimatedFlightMinutes +
        AIRPORT_BAGGAGE_EXIT_MINUTES +
        destinationTransferMinutes;

      const airfareStyle = requestedMode === "FLIGHT" ? params.travelStyle : style;
      const oneWayFarePerPersonInr = estimateFlightFarePerPersonOneWayInr(
        flightRoute.greatCircleKm,
        airfareStyle
      );
      const transferRoundTripInr =
        (estimateAirportTransferCostInr(flightRoute.originAirportRoadKm, pax) +
          estimateAirportTransferCostInr(flightRoute.destAirportRoadKm, pax)) *
        2;
      const airfareRoundTripInr = oneWayFarePerPersonInr * 2 * pax;
      const midFlightTotalInr = airfareRoundTripInr + transferRoundTripInr;
      const minFlightTotalInr = Math.round(airfareRoundTripInr * 0.78) + transferRoundTripInr;
      const maxFlightTotalInr = Math.round(airfareRoundTripInr * 1.45) + transferRoundTripInr;

      const transferCostConv = convertFromInrEstimate(transferRoundTripInr, params.currency);
      const midConv = convertFromInrEstimate(midFlightTotalInr, params.currency);
      const minConv = convertFromInrEstimate(minFlightTotalInr, params.currency);
      const maxConv = convertFromInrEstimate(maxFlightTotalInr, params.currency);

      const googleFlightsUrl = buildGoogleFlightsSearchUrl({
        originIata: flightRoute.originAirport.iata,
        destinationIata: flightRoute.destinationAirport.iata,
        departureDate: params.departureDate,
        returnDate: params.returnDate,
      });

      flightEstimate = {
        available: true,
        label: `Flight (${flightRoute.originAirport.iata} → ${flightRoute.destinationAirport.iata})`,
        originAirport: flightRoute.originAirport,
        destinationAirport: flightRoute.destinationAirport,
        greatCircleKm: flightRoute.greatCircleKm,
        originTransferRoadKm: flightRoute.originAirportRoadKm,
        destinationTransferRoadKm: flightRoute.destAirportRoadKm,
        originTransferMinutes,
        destinationTransferMinutes,
        estimatedFlightMinutes,
        doorToDoorMinutes,
        estimatedTransferRoundTripCost: transferCostConv,
        estimatedRoundTripCost: midConv,
        rangeLabel: `~${minConv}–${maxConv} ${params.currency} (round-trip for ${pax})`,
        note: `Estimated fare range, not a live price. Includes ~${transferCostConv} ${params.currency} airport cab transfers (${flightRoute.originAirport.iata} ~${flightRoute.originAirportRoadKm} km, ${flightRoute.destinationAirport.iata} ~${flightRoute.destAirportRoadKm} km).`,
        googleFlightsUrl,
        unavailableReason: null,
      };
    } else {
      flightEstimate = {
        ...flightEstimate,
        rangeLabel: "Not available for this route",
        note: `Estimated fare range, not a live price. ${flightRoute.reason}`,
        unavailableReason: flightRoute.reason,
      };
    }

    const modeResolution = resolveIntercityMode(
      requestedMode,
      {
        train: {
          available: trainEstimate.available,
          estimatedDoorToDoorMinutes: trainEstimate.estimatedDoorToDoorMinutes,
          estimatedRoundTripCost: trainEstimate.estimatedRoundTripCost,
        },
        bus: {
          available: busEstimate.available,
          estimatedDoorToDoorMinutes: busEstimate.estimatedDoorToDoorMinutes,
          estimatedRoundTripCost: busEstimate.estimatedRoundTripCost,
        },
        flight: {
          available: flightEstimate.available,
          doorToDoorMinutes: flightEstimate.doorToDoorMinutes,
          estimatedRoundTripCost: flightEstimate.estimatedRoundTripCost,
          unavailableReason: flightEstimate.unavailableReason,
        },
      },
      {
        hasOrigin: true,
        approxRoadKmOneWay: approxRoadKmOneWay ?? distanceBasis,
      },
      {
        totalBudget: params.totalBudget,
        currency: params.currency,
        budgetConstrained: params.budgetConstrained,
      }
    );

    resolvedIntercityMode = modeResolution.effectiveMode;
    recommendedIntercityMode =
      requestedMode === "AUTO" ? resolvedIntercityMode : resolvedIntercityMode;
    modeFallbackWarning = modeResolution.fallbackWarning;
    flightAdvisoryNote = modeResolution.advisoryNote;
    estimatedFlightSavingsMinutes = modeResolution.estimatedFlightSavingsMinutes;

    if (
      resolvedIntercityMode === "FLIGHT" &&
      flightEstimate.available &&
      flightEstimate.estimatedRoundTripCost !== null
    ) {
      intercityInr = convertToInrEstimate(flightEstimate.estimatedRoundTripCost, params.currency);
    } else if (
      resolvedIntercityMode === "TRAIN" &&
      trainEstimate.available &&
      trainEstimate.estimatedRoundTripCost !== null
    ) {
      intercityInr = convertToInrEstimate(trainEstimate.estimatedRoundTripCost, params.currency);
    } else if (
      resolvedIntercityMode === "BUS" &&
      busEstimate.available &&
      busEstimate.estimatedRoundTripCost !== null
    ) {
      intercityInr = convertToInrEstimate(busEstimate.estimatedRoundTripCost, params.currency);
    } else {
      intercityInr = Math.round(
        Math.min(distanceBasis, 2500) * (style === "BUDGET" ? 1.2 : 2.8) * 2 * pax
      );
    }
  }

  // 2. Point-to-Point Hop Transfers + Destination Local Transit
  const stopTransfers: StopToStopHopCalculation[] = [];
  if (params.plannedDaysForHops) {
    for (const day of params.plannedDaysForHops) {
      for (let i = 1; i < day.activities.length; i++) {
        const prev = day.activities[i - 1];
        const curr = day.activities[i];
        if (!prev || !curr || !curr.travelDistanceMeters || curr.travelDistanceMeters <= 0) {
          continue;
        }
        stopTransfers.push(
          estimateStopToStopTransfer({
            dayNumber: day.dayNumber,
            fromTitle: prev.title,
            toTitle: curr.title,
            distanceMeters: curr.travelDistanceMeters,
            destinationId: params.destinationId,
            destinationName: params.destinationName,
            travellersCount: pax,
            travelStyle: style,
            currency: params.currency,
            budgetConstrained: params.budgetConstrained,
          })
        );
      }
    }
  }

  const totalStopTransfersCost = roundMoney(
    stopTransfers.reduce((sum, hop) => sum + hop.estimatedFareInCurrency, 0)
  );

  const baseLocalDailyInr = destProfile.dailyLocalPerPersonInr[style];
  const scheduledKm = (params.totalStopDistanceMeters ?? 0) / 1000;
  const kmPerDay = scheduledKm / days;
  const spreadFactor = kmPerDay > 22 ? 1.2 : kmPerDay > 0 && kmPerDay < 6 ? 0.85 : 1;
  const baselineLocalCost = convertFromInrEstimate(
    Math.round(baseLocalDailyInr * pax * days * spreadFactor),
    params.currency
  );
  // Add small hub-to-first-stop daily transit allowance (~1 short hop/day) on top of measured point-to-point stop hops
  const hubFeederAllowance = convertFromInrEstimate(
    Math.round(60 * pax * days),
    params.currency
  );
  const localTransitAllocatedCost =
    stopTransfers.length > 0
      ? roundMoney(totalStopTransfersCost + hubFeederAllowance)
      : baselineLocalCost;

  const intercityAllocatedCost = convertFromInrEstimate(intercityInr, params.currency);
  const dailyLocalRateInCurrency = roundMoney(localTransitAllocatedCost / days);

  const activeModeMinutes =
    resolvedIntercityMode === "FLIGHT"
      ? flightEstimate.doorToDoorMinutes
      : resolvedIntercityMode === "BUS"
        ? busEstimate.estimatedDoorToDoorMinutes
        : resolvedIntercityMode === "TRAIN"
          ? trainEstimate.estimatedDoorToDoorMinutes
          : null;

  const journeyWindow = computeJourneyWindowForTrip({
    approxRoadKmOneWay,
    durationDays: days,
    travelStyle: style,
    hasOrigin: Boolean(trimmedOrigin),
    selectedMode: requestedMode === "AUTO" ? undefined : resolvedIntercityMode,
    modeOneWayMinutes: requestedMode === "AUTO" ? null : activeModeMinutes,
  });

  const unavailable: string[] = [];
  if (!destProfile.hasMetro) unavailable.push("no metro rail");
  if (!destProfile.hasBoatOrFerry) unavailable.push("no passenger ferry");
  const unavailableModesNote =
    unavailable.length > 0
      ? `Unavailable at ${destShort}: ${unavailable.join(", ")}.`
      : `Major rail, bus, metro & ferry transit available in ${destShort}.`;

  const routeBit =
    trimmedOrigin && approxRoadKmOneWay
      ? `${trimmedOrigin} ↔ ${destShort} (~${approxRoadKmOneWay} km est.): `
      : trimmedOrigin
        ? `${trimmedOrigin} ↔ ${destShort}: `
        : `Inside ${destShort}: `;

  const modeSummaryLabel =
    resolvedIntercityMode === "FLIGHT"
      ? flightEstimate.originAirport && flightEstimate.destinationAirport
        ? `Flight (${flightEstimate.originAirport.iata}->${flightEstimate.destinationAirport.iata})`
        : "Flight"
      : resolvedIntercityMode === "TRAIN"
        ? "Train"
        : resolvedIntercityMode === "BUS"
          ? "Bus"
          : "Long-distance transit";

  const intercityShort =
    intercityAllocatedCost > 0
      ? `${modeSummaryLabel} est. ${intercityAllocatedCost} ${params.currency} (round-trip) + `
      : "";

  const hopSummaryBit =
    stopTransfers.length > 0
      ? `${stopTransfers.length} stop-to-stop legs (${totalStopTransfersCost} ${params.currency}) + hub transfers = ${localTransitAllocatedCost} ${params.currency}`
      : `Local ${destShort} transit est. ${localTransitAllocatedCost} ${params.currency} (${days}d across ${destProfile.localModes
          .slice(0, 2)
          .map((m) => m.mode)
          .join(" & ")})`;

  const transportSummaryLine = `${routeBit}${intercityShort}${hopSummaryBit}.`;

  return {
    originLabel: trimmedOrigin,
    destinationLabel: destShort,
    approxRoadKmOneWay,
    distanceBasisLabel: approxRoadKmOneWay
      ? `~${approxRoadKmOneWay} km one-way corridor estimate`
      : "Hub-to-hub route estimate (verify exact highway/rail distance in Maps)",
    requestedIntercityMode: requestedMode,
    resolvedIntercityMode,
    modeFallbackWarning,
    flightAdvisoryNote,
    estimatedFlightSavingsMinutes,
    trainEstimate,
    busEstimate,
    flightEstimate,
    recommendedIntercityMode,
    intercityAllocatedCost,
    localTransitAllocatedCost,
    dailyLocalRateInCurrency,
    existingLocalModes: destProfile.localModes,
    unavailableModesNote,
    transportSummaryLine,
    journeyWindow,
    stopTransfers,
    totalStopTransfersCost,
  };
}
