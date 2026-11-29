# TravelMate AI — Phase 1 Architecture & Technical Specification

## 1. Workspace Assessment
- Workspace path: `c:\Users\chara\Desktop\2-1\projects\AI Travel Planner`
- Initial state: Empty directory (greenfield project) targeting `https://github.com/HariCharan366/AI-TravelPlanner-.git`
- Runtime available locally: Node.js `v24.18.0`, npm `11.16.0`, Git `2.55.0`

---

## 2. Technology Stack & Versions
| Layer | Choice | Notes |
| --- | --- | --- |
| Framework | Next.js 16 (App Router), React 19, TypeScript (strict) | Server Components for data-fetching shells; interactive Client Components for trip builder, map, budget editor, and itinerary controls |
| Styling & UI | Tailwind CSS v4, shadcn/ui conventions, Lucide Icons | Desktop-first SaaS layout, responsive tablet/mobile web breakpoints, no PWA/mobile app artifacts |
| Validation | Zod v4 | Shared client/server schemas and strict OpenAI Structured Outputs validation |
| Database & ORM | PostgreSQL + Prisma 7 (`@prisma/adapter-pg` + `pg`) | `prisma.config.ts` datasource setup; normalized relational schema + migrations |
| Authentication | Custom DB-backed session auth + Argon2id (`@node-rs/argon2`) | HTTP-only `SameSite=Lax` cookies, SHA-256 hashed DB session/verification/reset tokens, rate limiting |
| AI Integration | OpenAI SDK (`chat.completions.parse` + `zodResponseFormat`) | Server-side only, prompt-injection boundaries, verified Place ID binding |
| Maps & Location | Google Places API (New), Google Routes API v2, Google Maps JS API (`@googlemaps/js-api-loader`) | Separate server/browser keys, Field Masks, Google Maps Platform ToS compliance |
| Email | Resend SDK (production) / local console outbox (dev & E2E only) | Transactional verification & password reset emails |
| Testing | Vitest, React Testing Library, Playwright, ESLint, `tsc --noEmit` | Unit, integration (mocked external APIs + real DB), and full E2E user journey |

---

## 3. System Architecture & Data Flow

```text
Browser (Next.js App Router Client & Server Components)
  ├── Public Pages: /, /login, /register, /verify-email, /forgot-password, /reset-password
  ├── Protected Pages: /dashboard, /trips, /trips/new, /trips/[tripId], /settings
  └── Maps JS Client: @googlemaps/js-api-loader (NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_API_KEY)
        │
        ▼
Next.js Route Handlers (/api/*) — Zod Input Validation + Session Guards + Rate Limits
  ├── /api/auth/*        ──► Argon2id + PostgreSQL Session/Token tables + Resend Mailer
  ├── /api/places/*      ──► Google Places API (New) [Server Key + Field Masks]
  ├── /api/routes/*      ──► Google Routes API v2 [Server Key + Field Masks]
  ├── /api/trips/*       ──► Trip Orchestrator:
  │                           1. Validate form + idempotency key
  │                           2. Fetch destination details, attractions & restaurants via Google Places (New)
  │                           3. Call OpenAI Structured Output referencing ONLY retrieved Place IDs
  │                           4. Validate dates, schedule order, Place ID grounding, and compute Routes durations
  │                           5. Calculate transparent category budget estimates
  │                           6. Persist trip, days, activities (storing place_id + user itinerary fields), expenses, metadata
  └── /api/trips/[id]/assistant ──► Contextual Read-Only AI Assistant grounded in verified trip state
```

### Google Maps Platform ToS & Accuracy Architecture
- **Permanent storage**: Only Google `place_id` values (`destinationPlaceId`, `originPlaceId`, `googlePlaceId`) and user-authored/AI-scheduled trip structure (`title`, `description`, `startTime`, `endTime`, `durationMinutes`, `estimatedCost`, `notes`, `sourceType`, `isVerifiedPlace`) are persisted in PostgreSQL.
- **Live hydration**: Business details from Google Places (official address, coordinates for markers, rating, opening hours, price level) are fetched on demand via Places API (New) using strict `X-Goog-FieldMask` headers and held only in short-lived memory (TTL <= 15 minutes) during active viewing — never archived permanently as a local business directory.
- **No fabrication**: Every AI-recommended attraction or restaurant must reference a `place_id` returned in the current generation batch; otherwise it is flagged `UNVERIFIED_SUGGESTION` (`isVerifiedPlace = false`) and surfaced transparently to the user. Ratings, hours, and ticket prices are never synthesized when absent.

---

## 4. Database Schema Plan (`prisma/schema.prisma`)
1. `User` — account identity, email, `passwordHash` (Argon2id), `emailVerifiedAt`
2. `Session` — hashed opaque token, `userId`, `rememberMe`, `expiresAt`, `lastUsedAt`
3. `EmailVerificationToken` — hashed single-use token, `expiresAt`, `usedAt`
4. `PasswordResetToken` — hashed single-use token, `expiresAt`, `usedAt`
5. `UserPreference` — default currency, favourite styles, cuisines, interests, accessibility needs
6. `Trip` — ownership, `idempotencyKey`, destination name + Place ID, origin name + Place ID, dates, duration, travellers, budget, currency, travel style, interests, preferences, overview, status, tips, excluded expenses
7. `ItineraryDay` — `tripId`, `dayNumber`, `date`, `title`, `summary`, `practicalTip`
8. `ItineraryActivity` — `dayId`, `orderIndex`, `period`, `category`, `title`, `description`, `startTime`, `endTime`, `durationMinutes`, `estimatedCost`, `costBasis`, `travelMinutesFromPrev`, `travelDistanceMeters`, `googlePlaceId`, `sourceType`, `isVerifiedPlace`, `cuisineType`, `userNotes`
9. `TripExpense` — `tripId`, `category` (`ACCOMMODATION`, `FOOD`, `LOCAL_TRANSPORT`, `ACTIVITIES`, `SHOPPING`, `MISCELLANEOUS`), `estimatedAmount`, `userEditedAmount`, `isUserOverride`, `notes`
10. `TripNote` — user-authored notes attached to a trip
11. `TripGenerationMetadata` — model, prompt version, verified/unverified counts, route count, warnings, latency, status
12. `TravelAssistantMessage` — user/assistant conversation history per trip

---

## 5. Planned API Endpoints
- `GET /api/health` — DB connectivity and integration readiness summary (boolean flags only, never exposes secrets)
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`
- `POST /api/auth/verify-email`, `POST /api/auth/resend-verification`
- `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, `GET /api/auth/session`
- `GET / PATCH /api/user/profile`, `GET / PUT /api/user/preferences`
- `POST /api/places/autocomplete`, `GET /api/places/details`, `POST /api/places/search`
- `POST /api/routes/compute`
- `GET / POST /api/trips`
- `GET / PATCH / DELETE /api/trips/[tripId]`
- `POST /api/trips/[tripId]/days/[dayId]/regenerate`
- `POST /api/trips/[tripId]/activities`, `PATCH / DELETE /api/trips/[tripId]/activities/[activityId]`, `PUT /api/trips/[tripId]/activities/reorder`
- `PATCH /api/trips/[tripId]/expenses`
- `POST /api/trips/[tripId]/notes`, `DELETE /api/trips/[tripId]/notes/[noteId]`
- `GET / POST /api/trips/[tripId]/assistant`

---

## 6. Environment Variables Required
- `DATABASE_URL` — PostgreSQL connection string
- `APP_URL` — Application base URL
- `SESSION_SECRET` — 32+ char cryptographic secret
- `OPENAI_API_KEY` — OpenAI server-side key
- `OPENAI_MODEL` — Structured output model (e.g., `gpt-4o-mini`)
- `GOOGLE_MAPS_SERVER_API_KEY` — Server-side Google Cloud key (Places API New + Routes API)
- `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_API_KEY` — Browser-side Google Cloud key (Maps JavaScript API, HTTP-referrer restricted)
- `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` — Optional Google Cloud Map ID for Advanced Markers
- `EMAIL_PROVIDER` — `resend` or `console`
- `RESEND_API_KEY` — Resend API key when `EMAIL_PROVIDER=resend`
- `EMAIL_FROM` — Verified sender email address
