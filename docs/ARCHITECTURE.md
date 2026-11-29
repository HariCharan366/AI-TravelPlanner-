# TravelMate AI — Free Full-Stack Architecture Specification

## 1. Technology Stack
| Layer | Choice | Notes |
| --- | --- | --- |
| Framework | Next.js 16 (App Router), React 19, TypeScript (strict) | Server Components for auth/data loading; Client Components for interactive planning, budget edits, and PDF export |
| Styling & UI | Tailwind CSS v4, Radix UI primitives, Lucide Icons | Responsive website UI across desktop, tablet, and mobile browsers (never a PWA or mobile app) |
| Validation | Zod v4 | Shared client/server schemas for auth, trips, expenses, activities, and destination recommendations |
| Database & ORM | PostgreSQL + Prisma 7 (`@prisma/adapter-pg`) | Persistent user accounts, sessions, preferences, trips, 7-category expenses, days, activities, notes, and advisor history |
| Planner & Recommendations | Internal TypeScript rule engine (`src/lib/planner/*`) | Uses curated static destination dataset (`destinations.ts`), interest/budget scoring (`recommendations.ts`), and non-overlapping daily scheduler (`generator.ts`) |
| Navigation Links | Standard Google Maps URLs (`src/lib/maps/links.ts`) | Zero API keys, zero Google Cloud billing, zero fabricated live routes or traffic |
| PDF Export & Sharing | Client-side `jspdf` + Web Share / clipboard fallback | Generates downloadable `.pdf` schedules and shareable text summaries |
| Authentication | Argon2id (`@node-rs/argon2`) + DB Sessions | Signed HTTP-only `SameSite=Lax` cookies, SHA-256 reset tokens, `src/proxy.ts` CSRF checks, rate limiting |

---

## 2. API Endpoints
- `GET /api/health` — Database reachability and free service readiness flags
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/session`
- `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, `POST /api/auth/verify-email`, `POST /api/auth/resend-verification`
- `GET / PATCH /api/user/profile`, `GET / PUT /api/user/preferences`
- `GET /api/destinations/search` — Searches structured destination guides cleanly
- `POST /api/destinations/recommend` — Scores curated destinations by budget, duration, travellers, style, and interests
- `GET / POST /api/trips` — Lists user trips and creates new itineraries via internal planner + PostgreSQL transaction
- `GET / PATCH / DELETE /api/trips/[tripId]` — Ownership-enforced trip CRUD
- `POST /api/trips/[tripId]/days/[dayId]/regenerate` — Rule-based single-day preview & apply preserving other days
- `POST /api/trips/[tripId]/activities`, `PATCH / DELETE /api/trips/[tripId]/activities/[activityId]`, `PUT /api/trips/[tripId]/activities/reorder`
- `PATCH /api/trips/[tripId]/expenses` — Updates any of the 7 budget categories (`ACCOMMODATION`, `LOCAL_TRANSPORT`, `FOOD`, `ATTRACTIONS`, `ACTIVITIES`, `SHOPPING`, `MISCELLANEOUS`)
- `POST /api/trips/[tripId]/notes`, `DELETE /api/trips/[tripId]/notes/[noteId]`
- `GET / POST /api/trips/[tripId]/assistant` — Read-only rule-based Trip Advisor Q&A grounded in saved trip facts
