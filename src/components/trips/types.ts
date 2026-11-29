import type { BudgetSummary } from "@/lib/budget/calculator";
import type { VerifiedPlaceRecord } from "@/lib/google/places";
import type {
  ActivityCategory,
  ActivityPeriod,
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
  travelMinutesFromPrev: number | null;
  travelDistanceMeters: number | null;
  googlePlaceId: string | null;
  sourceType: "GOOGLE_PLACE" | "UNVERIFIED_SUGGESTION" | "USER_CUSTOM";
  isVerifiedPlace: boolean;
  cuisineType: string | null;
  userNotes: string | null;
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
  days: TripDayItem[];
  notes: TripNoteItem[];
  assistantMessages: AssistantMessageItem[];
}

export interface TripWorkspaceInitialProps {
  initialTrip: TripWorkspaceData;
  initialBudget: BudgetSummary;
  initialPlacesById: Record<string, VerifiedPlaceRecord>;
  placesStatus: "ok" | "missing_config" | "partial_error";
  placesMessage: string | null;
  browserApiKey: string | null;
  mapId: string | null;
}
