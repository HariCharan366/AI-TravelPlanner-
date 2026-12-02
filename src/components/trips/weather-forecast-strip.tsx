"use client";

import { CloudRain, CloudSun, Sun, Thermometer, Umbrella } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TripWeatherSummary } from "@/lib/live/weather";
import { cn } from "@/lib/utils";

export function WeatherForecastStrip({
  weather,
  selectedDate,
  onSelectDate,
}: {
  weather?: TripWeatherSummary | null;
  selectedDate?: string;
  onSelectDate?: (isoDate: string) => void;
}) {
  if (!weather || weather.days.length === 0) {
    return (
      <Card data-testid="weather-forecast-strip">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <CloudSun className="h-4 w-4 text-primary" />
              Destination Weather Outlook
            </CardTitle>
            <Badge variant="outline">Open-Meteo · Offline Fallback</Badge>
          </div>
          <CardDescription>
            {weather?.attribution ??
              "Live Open-Meteo forecast could not be loaded right now; check local weather before outdoor walks."}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card data-testid="weather-forecast-strip">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <CloudSun className="h-4 w-4 text-primary" />
            Day-Wise Weather &amp; Pacing Guidance
          </CardTitle>
          <Badge variant="outline">
            {weather.mode === "LIVE_FORECAST"
              ? "Live Forecast"
              : "Seasonal Archive Reference"}
          </Badge>
        </div>
        <CardDescription>{weather.attribution}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {weather.days.map((day, idx) => {
            const isSelected = selectedDate === day.date;
            return (
              <button
                key={day.date}
                type="button"
                onClick={() => onSelectDate?.(day.date)}
                className={cn(
                  "flex flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors",
                  isSelected
                    ? "border-primary bg-primary/5"
                    : "border-border bg-card hover:bg-secondary/40"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    Day {idx + 1} · {day.date}
                  </span>
                  {day.indoorSuggested ? (
                    <CloudRain className="h-4 w-4 text-blue-600" />
                  ) : day.tempMaxC >= 33 ? (
                    <Sun className="h-4 w-4 text-amber-500" />
                  ) : (
                    <CloudSun className="h-4 w-4 text-emerald-600" />
                  )}
                </div>

                <div className="flex items-center gap-3 text-xs">
                  <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                    <Thermometer className="h-3.5 w-3.5 text-muted-foreground" />
                    {Math.round(day.tempMinC)}°–{Math.round(day.tempMaxC)}°C
                  </span>
                  <span className="text-muted-foreground">{day.conditionLabel}</span>
                  {day.precipitationMm > 0 ? (
                    <span className="inline-flex items-center gap-0.5 text-blue-700 dark:text-blue-300">
                      <Umbrella className="h-3 w-3" />
                      {day.precipitationMm}mm
                    </span>
                  ) : null}
                </div>

                <p className="text-[11px] leading-snug text-muted-foreground">
                  {day.planningTip}
                </p>
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
