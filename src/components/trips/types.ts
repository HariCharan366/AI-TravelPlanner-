import type { BudgetSummary } from "@/lib/budget/calculator";
import type { TripGenerationSummary } from "@/lib/ai/engine-label";
import type { TripWeatherSummary } from "@/lib/live/weather";
import type { DestinationLifestyleGuide } from "@/lib/planner/guide-enrichment";
import type { ExpectedTravelCalculation } from "@/lib/planner/transit-and-costs";
import type {
  ActivityCategory,
  ActivityPeriod,
  ActivitySourceType,
  IntercityTransportMode,
  TravelStyle,
} from "@/lib/validation/trip";

export interface TripActivityItem {
  id: string;
  dayId: string;
  orderIndex: number;
  period: ActivityPeriod;
  category: ActivityCategory;
  title: string;
  description: string | null;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  estimatedCost: number;
  costBasis: string | null;
  travelMinutesFromPrev?: number | null;
  travelDistanceMeters: number | null;
  googlePlaceId: string | null;
  sourceType: ActivitySourceType;
  isVerifiedPlace: boolean;
  cuisineType: string | null;
  userNotes: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface TripDayItem {
  id: string;
  dayNumber: number;
  date: string;
  title: string;
  summary: string | null;
  practicalTip: string | null;
  activities: TripActivityItem[];
}

export interface TripNoteItem {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

export interface AssistantMessageItem {
  id: string;
  role: "USER" | "ASSISTANT";
  content: string;
  createdAt: string;
}

export interface TripWorkspaceData {
  id: string;
  title: string;
  destinationName: string;
  destinationPlaceId: string;
  originName: string | null;
  intercityTransportMode?: IntercityTransportMode;
  departureDate: string;
  returnDate: string;
  durationDays: number;
  travellersCount: number;
  totalBudget: number;
  currency: string;
  travelStyle: TravelStyle;
  interests: string[];
  additionalPreferences: string | null;
  overviewDescription: string | null;
  status: string;
  practicalTips: string[];
  excludedExpenses: string[];
  bestSeason?: string | null;
  shareToken?: string | null;
  shareEnabled?: boolean;
  destinationCoords?: { lat: number; lng: number } | null;
  initialWeather?: TripWeatherSummary | null;
  lifestyleGuide?: DestinationLifestyleGuide;
  expectedTravelPlan?: ExpectedTravelCalculation;
  budgetBelowStyleLow?: boolean;
  generationMetadata?: TripGenerationSummary | null;
  days: TripDayItem[];
  notes: TripNoteItem[];
  assistantMessages: AssistantMessageItem[];
}

export interface TripWorkspaceInitialProps {
  initialTrip: TripWorkspaceData;
  initialBudget: BudgetSummary;
}

