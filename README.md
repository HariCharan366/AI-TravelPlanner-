# TravelMate AI

TravelMate AI is a desktop-first, full-stack travel-planning SaaS web application built with **Next.js (App Router)**, **React**, **TypeScript**, **Tailwind CSS**, **PostgreSQL**, **Prisma ORM**, **OpenAI Structured Outputs**, and **Google Maps Platform** (Places API New, Routes API v2, and Maps JavaScript API).

---

## Core Capabilities

- **Verified Destination & Place Grounding**: Destination autocomplete, attraction discovery, and dining lookup use **Google Places API (New)** (`places:autocomplete`, `places:searchText`, and `places/{id}`) with strict `X-Goog-FieldMask` headers. AI-generated itineraries are bound to retrieved `place_id` values and validated with **Zod** on the server; any unverified stop is flagged explicitly rather than disguised as fact.
- **Google Maps Platform ToS Compliance**: PostgreSQL stores user-authored itinerary structure and exempt Google `place_id` identifiers—never permanent archives of third-party business details or coordinates. Live addresses, ratings, opening hours, and map coordinates are hydrated dynamically on demand via an ephemeral server TTL cache.
- **Interactive Maps with Graceful Fallbacks**: Renders day-filtered pins, InfoWindows, and Google Maps directions links via `@googlemaps/js-api-loader`, automatically falling back to an actionable location list if API keys are missing, quota is exceeded, or map loading fails.
- **Transparent Budget Management**: Tracks estimates across 6 categories (`ACCOMMODATION`, `FOOD`, `LOCAL_TRANSPORT`, `ACTIVITIES`, `SHOPPING`, `MISCELLANEOUS`), labels all generated costs as estimates, flags excluded expenses, calculates per-person totals, warns on budget overruns with cost drivers, and persists manual user overrides.
- **Persistent Saved Trips & Single-Day Regeneration**: Trips, edited activities, reordered schedules, notes, and user preferences persist in PostgreSQL across sessions and devices, protected by strict user ownership checks. Users can preview and apply a regenerated plan for a single day while preserving all other days.
- **Read-Only Contextual AI Travel Assistant**: Answers pacing, dining, packing, and budget questions grounded in the selected saved trip, separating verified facts, estimates, and uncertainties without modifying saved data automatically.
- **Account Security**: Email/password registration with **Argon2id** hashing (`@node-rs/argon2`), single-use SHA-256 hashed email verification and password reset tokens, signed HTTP-only `SameSite=Lax` session cookies, rate limiting, `src/proxy.ts` Origin/CSRF checks, CSP headers, and private `no-store` caching on protected endpoints.

---

## Architecture Overview

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full system diagram, database entity relationships, API inventory, and security architecture.

---

## Environment Variables & External Service Setup

Copy `.env.example` to `.env` for local development. **Never commit `.env` or real secrets to version control.**

### 1. PostgreSQL & Prisma ORM
- **Local Development**: You can run a local PostgreSQL 17+ database or use Prisma's built-in local server (`npm run db:dev` / `npx prisma dev`).
- **Production (Managed PostgreSQL)**: Provision a managed PostgreSQL database (e.g., Neon, Supabase, Vercel Postgres, or AWS RDS) and set `DATABASE_URL` in your hosting environment.
- Apply schema migrations:
  ```bash
  npx prisma generate
  npx prisma migrate deploy   # Production / CI
  npx prisma migrate dev      # Local development
  ```
- Optional development sample data (non-production only):
  ```bash
  npm run db:seed
  ```

### 2. OpenAI API
1. Create an API key at [platform.openai.com](https://platform.openai.com/).
2. Set server-side variables:
   - `OPENAI_API_KEY="sk-..."`
   - `OPENAI_MODEL="gpt-4o-mini"` (or another model supporting Structured Outputs via `chat.completions.parse`).
3. Never expose `OPENAI_API_KEY` under `NEXT_PUBLIC_`.

### 3. Google Cloud & Google Maps Platform
> **Billing Notice**: Google Maps Platform APIs require an active Google Cloud billing account. Usage of Places API (New), Routes API, and Maps JavaScript API may incur charges according to Google Cloud pricing. Configure daily quota alerts and budget caps in Google Cloud Console.

Create a project in Google Cloud Console and enable:
1. **Places API (New)**
2. **Routes API**
3. **Maps JavaScript API**

Configure **two separate restricted API keys**:
- **Server Key (`GOOGLE_MAPS_SERVER_API_KEY`)**:
  - Restrict API access strictly to **Places API (New)** and **Routes API**.
  - Restrict by server IP where applicable (or keep strictly server-side; never prefix with `NEXT_PUBLIC_`).
- **Browser Key (`NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_API_KEY`)**:
  - Restrict API access strictly to **Maps JavaScript API**.
  - Apply **HTTP referrer restrictions** (e.g., `http://localhost:3000/*` for dev, `https://yourdomain.com/*` for production).
- **Optional Map ID (`NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID`)**:
  - Create a Cloud Map ID if you want Google `AdvancedMarkerElement` vector markers.

### 4. Email Provider (Verification & Password Reset)
- **Production (`EMAIL_PROVIDER="resend"`)**:
  - Create an API key in [Resend](https://resend.com/), verify your sending domain, and set `RESEND_API_KEY` and `EMAIL_FROM` (e.g., `TravelMate AI <noreply@yourdomain.com>`).
- **Local Development / E2E Testing (`EMAIL_PROVIDER="console"`)**:
  - Logs verification and password-reset URLs locally and writes test records to `E2E_OUTBOX_PATH`. Refused in non-localhost production deployments.

### 5. Session & Origin Configuration
- `APP_URL`: Canonical origin URL (`http://localhost:3000` locally, `https://your-domain.vercel.app` in production).
- `SESSION_SECRET`: Generate at least 32 bytes of entropy:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```

---

## Local Development Workflow

```bash
# 1. Install dependencies
npm install

# 2. Copy and configure environment variables
cp .env.example .env

# 3. Start local PostgreSQL (if using Prisma Dev) and migrate
npx prisma dev -d -n travelmate
npx prisma migrate dev --name init
npm run db:seed

# 4. Run development server
npm run dev
```

Open `http://localhost:3000`.

---

## Testing & Quality Verification

```bash
# TypeScript strict check
npm run typecheck

# ESLint check
npm run lint

# Unit, React component, and PostgreSQL integration tests (mocked external APIs)
npm test

# Production build check
npm run build

# End-to-End Playwright journey test (desktop + tablet/mobile viewports + mocked upstream)
npx playwright install chromium
npm run test:e2e
```

### Controlled Real-API Smoke Test
Once real `OPENAI_API_KEY`, `GOOGLE_MAPS_SERVER_API_KEY`, `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_API_KEY`, and `RESEND_API_KEY` credentials are placed in `.env`:
1. Start the server (`npm run dev` or `npm run build && npm run start`).
2. Visit `/api/health` and verify `databaseReachable: true` and all integration flags report `true`.
3. Register a real email address, complete email verification, and sign in.
4. On `/trips/new`, type a real city (e.g., `Kyoto`), verify Google Places autocomplete predictions load, generate a short 2-day trip with a modest budget, confirm real places/addresses/ratings appear on the interactive Google Map, edit one activity, edit one expense, regenerate Day 1, log out, log back in, and verify persistence.

---

## Deploying to Vercel

1. **Provision Managed PostgreSQL**: Create a production PostgreSQL instance (e.g., Neon or Supabase) with SSL enabled (`?sslmode=require`).
2. **Import Repository into Vercel**: Connect `https://github.com/HariCharan366/AI-TravelPlanner-.git` to a new Vercel project (`vercel.json` is preconfigured with `npx prisma generate && npx next build`).
3. **Configure Production Environment Variables in Vercel**:
   - `APP_URL` (`https://your-custom-domain.com` or `https://your-app.vercel.app`)
   - `DATABASE_URL` (production Postgres connection string)
   - `SESSION_SECRET` (unique 32+ byte production secret)
   - `OPENAI_API_KEY` & `OPENAI_MODEL`
   - `GOOGLE_MAPS_SERVER_API_KEY`
   - `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_API_KEY` (& optional `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID`)
   - `EMAIL_PROVIDER="resend"`, `RESEND_API_KEY`, `EMAIL_FROM`
4. **Run Production Migrations**: Before routing user traffic, apply existing Prisma migrations safely against the production database:
   ```bash
   DATABASE_URL="your-production-postgres-url" npx prisma migrate deploy
   ```
   *(Never run `prisma migrate reset` or destructive commands against production without an active database snapshot/backup.)*
5. **Domain & HTTPS Verification**:
   - Bind your custom domain in Vercel (`Settings -> Domains`) and confirm TLS/HTTPS redirects cleanly.
   - Update Google Cloud Console HTTP referrer restrictions on `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_API_KEY` to allow your production domain (`https://yourdomain.com/*`).
   - Verify `APP_URL` matches your HTTPS domain so `Secure` session cookies and email links work properly.
6. **Post-Deployment Smoke Checklist**:
   - [ ] `GET https://yourdomain.com/api/health` returns `{ ok: true, databaseReachable: true }` and all integration flags `true`.
   - [ ] Response headers include `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff`.
   - [ ] Registration sends a live Resend verification email; verification link activates the account.
   - [ ] Login sets `HttpOnly; Secure; SameSite=Lax` cookie `tm_session`.
   - [ ] Autocomplete, trip generation, interactive Google Map, expense edits, single-day regeneration, and trip deletion all complete without errors.
   - [ ] Saved trip remains accessible after logout and login from another browser/device.
