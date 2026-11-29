# TravelMate AI

TravelMate AI is a completely free, responsive, full-stack travel-planning website built with **Next.js (App Router)**, **React**, **TypeScript**, **Tailwind CSS**, **PostgreSQL**, **Prisma ORM**, a curated static destination dataset, and client-side PDF export (`jspdf`).

Every feature is available to all users without subscriptions, paywalls, paid API keys, or billing accounts.

---

## Core Free Capabilities

- **Free Destination Recommendations**: Ranks 12+ structured domestic (India) and international destinations (`CURATED_DESTINATIONS` in [destinations.ts](src/lib/planner/destinations.ts)) against the user's budget, trip duration, traveller count, style (`BUDGET` / `MODERATE` / `LUXURY`), and interests—with clear match scores and explanations.
- **Deterministic Day-Wise Itinerary Planner**: Generates non-overlapping morning, afternoon, and evening schedules without duplicate attractions, pairs regional food category guides instead of fabricating restaurant names, and allows arbitrary custom city planning as well.
- **Complete 7-Category Budget Calculator**: Tracks `Accommodation`, `Transportation`, `Food`, `Attractions`, `Activities`, `Shopping`, and `Miscellaneous`, computes per-traveller share, remaining budget, budget status badges, daily budget breakdown, and manual overrides persisted in PostgreSQL.
- **Zero-Key Google Maps Navigation Links**: Opens any destination, attraction, or route from your starting location directly in standard Google Maps (`maps/search` & `maps/dir`) without requiring any Google Maps API key or displaying fake traffic/routes.
- **Free PDF Export & Browser Sharing**: Generates client-side PDF itineraries (`TravelMate-AI-*.pdf` via `jspdf`) with daily schedules, 7-category expense tables, tips, and personal notes, alongside Web Share API / clipboard fallback sharing.
- **Account Security & Persistent Trips**: Argon2id password hashing (`@node-rs/argon2`), HTTP-only `SameSite=Lax` signed session cookies, SHA-256 reset tokens, `src/proxy.ts` Origin/CSRF checks, and strict trip ownership authorization in PostgreSQL.

---

## Environment Configuration

Copy `.env.example` to `.env` for local development. **No paid OpenAI or Google Maps keys are required.**

### Required Variables
- `DATABASE_URL`: Local Prisma Postgres (`npm run dev` starts it automatically on `localhost:51214`) or any managed PostgreSQL database.
- `APP_URL`: Canonical base URL (`http://localhost:3000` locally, your HTTPS URL in production).
- `SESSION_SECRET`: 32+ character cryptographic secret.

### Optional Transactional Email (`EMAIL_PROVIDER`)
- Local development uses `EMAIL_PROVIDER="console"` completely free (writing password-reset links to console logs / optional `E2E_OUTBOX_PATH`).
- In production, configure `EMAIL_PROVIDER="resend"`, `RESEND_API_KEY`, and `EMAIL_FROM` if sending password-reset emails via Resend.

---

## Local Development Workflow

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env

# 3. Apply database migrations & optional sample data
npx prisma generate
npx prisma migrate deploy
npm run db:seed

# 4. Run development server (auto-starts local Prisma Postgres if needed)
npm run dev
```

Open `http://localhost:3000`.

---

## Verification & Testing

```bash
# TypeScript strict check
npm run typecheck

# ESLint check
npm run lint

# Unit & PostgreSQL integration tests
npm test

# Production build verification
npm run build

# Full-stack Playwright End-to-End journey test
npm run test:e2e
```
