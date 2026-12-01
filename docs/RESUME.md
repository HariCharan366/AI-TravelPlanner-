# TravelMate AI — Resume & Portfolio Assets

## 2-Line Project Description
**TravelMate AI** is an AI-powered full-stack travel planner built on Next.js 16, React 19, TypeScript, Prisma 7, and PostgreSQL using 100% permanent free-tier APIs. It combines a 4-stage multi-provider LLM pipeline (with Zod schema retries, deterministic critic re-planning, and rule-based fallback) with SSE-streamed itinerary diffs, live Open-Meteo weather, Frankfurter currency conversion, Leaflet OSM maps, and Recharts analytics.

---

## Resume Bullet Points (Grounded Strictly in Measured Facts)

- **Architected a zero-cost multi-provider AI trip generation pipeline** across Gemini, Groq, OpenRouter (`:free`), and Cloudflare Workers AI with automatic HTTP 429/5xx failover, Zod v4 structured-output retries, a 4-stage Researcher -> Builder -> Optimizer -> Critic loop, and automatic deterministic fallback (**78ms** average end-to-end DB persistence in fallback mode; **60% -> 90%** fault-recovery validity in controlled pipeline evaluations).
- **Engineered a grounded Server-Sent Events (SSE) Trip Advisor** in Next.js 16 & Prisma 7 supporting natural-language itinerary edits (`"Make Day 2 cheaper"`, activity swaps, relaxed evening additions) via inspectable unapplied preview diffs committed inside ownership-checked PostgreSQL transactions, protected by PII/key redaction, `<UNTRUSTED_USER_DATA>` prompt-injection fencing, SHA-256 request caching, and global daily Postgres quota counters.
- **Integrated cached live external data adapters** for keyless Open-Meteo forecasts/seasonal archives (CC-BY 4.0), Frankfurter ECB currency conversion (`24h` Postgres TTL cache), and OpenStreetMap Leaflet day-route maps backed by a serialized `1.1s` Nominatim rate queue and strict CSP image-source policies.
- **Built interactive UX and sharing features** including Recharts expense analytics (category donut + daily cost stack), RFC 5545 `.ics` calendar & `jsPDF` exports, revocable tokenized public `/share/[token]` read-only views, dark mode, loading skeletons, and Argon2id authentication.
- **Maintained production CI/CD & verification standards**: **55/55 automated tests passing** (**52** Vitest unit/integration tests achieving **70.06% line coverage** across `src/lib/**` and `src/app/api/**`, plus **3** Playwright Chromium E2E journeys), GitHub Actions Postgres service CI, multi-stage Docker build, and Vercel migration hooks.

---

## LinkedIn Project Post Draft

Excited to share **TravelMate AI** — a full-stack, AI-powered travel planner I engineered to prove you can build resilient, production-grade AI workflows on **100% permanent free-tier infrastructure ($0/month)**.

What happens under the hood when a traveler generates a multi-day budget trip?
1. **4-Stage AI Pipeline & Critic Loop**: Runs Destination Researcher -> Itinerary Builder -> Budget Optimizer -> Deterministic Critic (verifying budget limits, zero duplicate stops, non-overlapping times, and realistic daily hours) with automatic single-pass Zod schema retries and targeted re-planning.
2. **Multi-Provider Failover + Zero-Key Guarantee**: Automatically fails over across Gemini Free -> Groq Free -> OpenRouter `:free` -> Cloudflare Workers AI -> a built-in rule engine if free quotas are hit or zero keys are present (`78ms` avg E2E Postgres persistence).
3. **Grounded Streaming Diffs**: The SSE Trip Advisor previews proposed edits (`"Make Day 2 cheaper"`) in an interactive diff card before writing anything inside a Prisma transaction.
4. **Live Free Data & Polish**: Cached Open-Meteo weather pacing hints, Frankfurter ECB FX rates, Leaflet + OpenStreetMap route maps, Recharts analytics, dark mode, `.ics` & PDF export, and revocable `/share/[token]` links.
5. **Verified Engineering**: **55 automated tests passing** (Vitest + Playwright E2E) with GitHub Actions PostgreSQL CI & Docker support.

Live Demo: https://travelplanner-ai-seven.vercel.app
Repo: https://github.com/HariCharan366/AI-TravelPlanner-

#NextJS #TypeScript #PostgreSQL #Prisma #GenerativeAI #FullStackEngineering #SoftwareEngineering
