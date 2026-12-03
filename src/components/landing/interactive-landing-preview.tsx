"use client";

import { useState } from "react";
import Link from "next/link";
import { MapPin, Clock, Utensils, Landmark, Compass, ExternalLink, Navigation } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buildGoogleMapsSearchUrl } from "@/lib/maps/links";
import { cn } from "@/lib/utils";

const PREVIEW_DAYS = [
  {
    day: 1,
    label: "Day 1 — Eastern Higashiyama",
    stops: [
      {
        id: "p1",
        time: "08:30 – 10:15",
        title: "Kiyomizu-dera District Walk",
        category: "Attraction",
        address: "Higashiyama Ward, Kyoto, Japan",
        x: 72,
        y: 66,
        note: "Historic hillside temple & merchant lanes",
      },
      {
        id: "p2",
        time: "12:15 – 13:30",
        title: "Pontocho Alley & Kawaramachi Local Dining",
        category: "Local Dining",
        address: "Pontocho Alley, Nakagyo Ward, Kyoto",
        x: 64,
        y: 52,
        note: "Historic pedestrian alley along the Kamogawa River — check live hours in Google Maps",
      },
      {
        id: "p3",
        time: "17:15 – 19:00",
        title: "Gion & Shirakawa Canal Evening Walk",
        category: "Attraction",
        address: "Gionmachi Minamigawa, Higashiyama Ward",
        x: 54,
        y: 38,
        note: "Pedestrian canal promenade walk",
      },
    ],
  },
  {
    day: 2,
    label: "Day 2 — Arashiyama & Central Kyoto",
    stops: [
      {
        id: "p4",
        time: "08:00 – 10:15",
        title: "Arashiyama Bamboo Grove & Katsura Riverfront",
        category: "Attraction",
        address: "Ukyo Ward, Arashiyama, Kyoto",
        x: 18,
        y: 34,
        note: "Early slot avoids peak midday foot traffic",
      },
      {
        id: "p5",
        time: "12:30 – 13:45",
        title: "Togetsukyo Riverside Soba & Uji Matcha Houses",
        category: "Local Dining",
        address: "Arashiyama Togetsukyo Area, Kyoto",
        x: 24,
        y: 48,
        note: "Handmade soba noodle shops and tea houses near the riverfront",
      },
      {
        id: "p6",
        time: "16:00 – 18:00",
        title: "Nishiki Market Arcade",
        category: "Food & Culture",
        address: "Nakagyo Ward, Central Kyoto",
        x: 47,
        y: 44,
        note: "Covered craft and food arcade stroll",
      },
    ],
  },
];

export function InteractiveLandingPreview() {
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [selectedStopId, setSelectedStopId] = useState("p1");

  const activeDay = PREVIEW_DAYS[selectedDayIdx] ?? PREVIEW_DAYS[0]!;
  const activeStop =
    activeDay.stops.find((s) => s.id === selectedStopId) ?? activeDay.stops[0]!;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {PREVIEW_DAYS.map((day, idx) => (
              <button
                key={day.day}
                type="button"
                onClick={() => {
                  setSelectedDayIdx(idx);
                  setSelectedStopId(day.stops[0]?.id ?? "");
                }}
                className={cn(
                  "cursor-pointer rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors",
                  idx === selectedDayIdx
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-secondary"
                )}
              >
                {day.label}
              </button>
            ))}
          </div>
          <Badge variant="outline">Example Itinerary</Badge>
        </div>

        <div className="space-y-3">
          {activeDay.stops.map((stop, index) => {
            const isSelected = stop.id === activeStop.id;
            return (
              <button
                key={stop.id}
                type="button"
                onClick={() => setSelectedStopId(stop.id)}
                className={cn(
                  "w-full cursor-pointer rounded-xl border p-4 text-left transition-all",
                  isSelected
                    ? "border-primary bg-accent/60 shadow-xs"
                    : "border-border bg-card hover:bg-secondary/40"
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      {index + 1}
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-foreground">{stop.title}</p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <MapPin className="h-3.5 w-3.5 text-primary" />
                        {stop.address}
                      </p>
                    </div>
                  </div>
                  <Badge variant="secondary" className="shrink-0">
                    {stop.category === "Local Dining" ? (
                      <Utensils className="mr-1 h-3 w-3" />
                    ) : (
                      <Landmark className="mr-1 h-3 w-3" />
                    )}
                    {stop.category}
                  </Badge>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1 font-medium text-foreground">
                    <Clock className="h-3.5 w-3.5 text-primary" />
                    {stop.time}
                  </span>
                  <span>{stop.note}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="lg:col-span-6">
        <div className="relative h-full min-h-[340px] overflow-hidden rounded-xl border border-border bg-slate-900 p-5 text-white shadow-sm">
          <div
            className="absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                "linear-gradient(to right, rgba(148,163,184,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.35) 1px, transparent 1px)",
              backgroundSize: "36px 36px",
            }}
          />
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <polyline
              fill="none"
              stroke="#2dd4bf"
              strokeWidth="0.9"
              strokeDasharray="2 1.5"
              points={activeDay.stops.map((s) => `${s.x},${s.y}`).join(" ")}
            />
          </svg>

          {activeDay.stops.map((stop, idx) => {
            const isSelected = stop.id === activeStop.id;
            return (
              <button
                key={stop.id}
                type="button"
                onClick={() => setSelectedStopId(stop.id)}
                style={{ left: `${stop.x}%`, top: `${stop.y}%` }}
                aria-label={`Select preview stop ${stop.title}`}
                className={cn(
                  "absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full border-2 px-2.5 py-1 text-xs font-bold shadow-lg transition-transform",
                  isSelected
                    ? "scale-110 border-white bg-teal-500 text-slate-950"
                    : "border-teal-300 bg-slate-800 text-white hover:scale-105"
                )}
              >
                {idx + 1}
              </button>
            );
          })}

          <div className="relative z-10 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-xs font-medium text-teal-300">
              <Compass className="h-3.5 w-3.5" />
              Schematic Preview — Workspace opens free Google Maps links
            </span>
          </div>

          <div className="absolute bottom-4 left-4 right-4 z-10 rounded-lg border border-slate-700 bg-slate-800/95 p-4 backdrop-blur-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-teal-300">{activeStop.time}</p>
                <p className="text-sm font-semibold text-white">{activeStop.title}</p>
                <p className="text-xs text-slate-300">{activeStop.address}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" className="border-slate-600 text-white hover:bg-slate-700" asChild>
                  <a
                    href={buildGoogleMapsSearchUrl(`${activeStop.title} Kyoto`)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    Maps Search
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </Button>
                <Button size="sm" asChild>
                  <Link href="/register">Plan Your Trip Free</Link>
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
