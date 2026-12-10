# AEGIS Swarm — Autonomous Emergency Response & Supply Chain Logistics Swarm

> **PromptWars x NIAT-SVYASA Hackathon Submission**  
> **Chosen Vertical:** Autonomous Emergency Response & Supply Chain Logistics Swarm  
> **Domain:** Emergency Management · Supply Chain Logistics · Resource Optimisation · Multi-Agent Collaboration  
> **Built With:** Google Antigravity · Google Gemini 2.5 Flash API · Google Maps Platform (Routes v2, Geocoding, Map tiles) · Google Weather API · Google Cloud Run · Google Cloud Build · Google Cloud Secret Manager · Google Fonts
>
> **Live demo:** [https://aegis-swarm-one.vercel.app/](https://aegis-swarm-one.vercel.app/) · **Repository:** [github.com/Nithinkumaru777/aegis-swarm](https://github.com/Nithinkumaru777/aegis-swarm)

---

## 1. Chosen Vertical

**Autonomous Emergency Response & Supply Chain Logistics Swarm**

During natural disasters such as urban floods, cyclones, or landslides, relief operations frequently stall due to broken road corridors, fragmented supplier inventory visibility, and slow manual vehicle dispatch. **AEGIS Swarm** is an AI-powered, real-time multi-agent command platform that continuously monitors weather and vehicle locations, matches regional supplier stocks, computes hazard-avoiding safe routes, and autonomously coordinates relief deliveries across two switchable theaters: an **All-India national grid** (16 cities linked by real highway corridors) and a **16-sector Bengaluru metro grid**.

---

## 2. Approach & Multi-Agent Logic

AEGIS Swarm uses a **5-agent collaborative architecture** communicating over a structured event bus (`SwarmOrchestrator`):

| Specialized Agent | Core Responsibility | Decision Logic |
|---|---|---|
| **WeatherSentinel** (`weatherAgent.ts`) | Continuous weather monitoring & hazard mapping | Pulls live current conditions and a 24-hour rainfall forecast from the **Google Weather API** (Open-Meteo fallback) for the active theater, with disaster presets (`clear`, `monsoon`, `cyclone`). Projects circular hazard zones onto road segments using exact point-to-segment geometry. |
| **InventoryScout** (`inventoryAgent.ts`) | Regional supplier matching & stock control | Evaluates 5 regional depots across 5 supply types (`medical`, `water`, `food`, `rescue`, `power`) using a weighted score: **55% stock coverage + 30% proximity + 15% supplier reliability**. Performs atomic reserve → commit / release operations. |
| **SafeRoutePathfinder** (`routingAgent.ts`) | Hazard-aware safe routing | Runs **A\* shortest-safe-path search** with vehicle-capability-aware edge weights: standard trucks avoid `flooded` and `blocked` edges (`∞` cost), amphibious units traverse `flooded` corridors safely, and medical drones bypass both floods and roadblocks aerially. |
| **FleetDispatcher** (`fleetAgent.ts`) | Vehicle selection, GPS telemetry & rerouting | Assigns optimal idle vehicles (`truck`, `amphibious`, `drone`) based on payload fit, priority urgency, ETA, and fuel/battery level. Continuously checks remaining route segments and triggers **autonomous mid-transit rerouting** the instant a new hazard blocks a corridor. |
| **SwarmOrchestrator** (`orchestratorAgent.ts`) | End-to-end autonomous loop & NL command | Coordinates `SOS_RECEIVED → SUPPLIES_RESERVED → SAFE_ROUTE_LOCKED → VEHICLE_DISPATCHED → AUTONOMOUS_REROUTE → DELIVERY_CONFIRMED`. Supports **Google Gemini API** (optional `GEMINI_API_KEY`) for natural-language mission parsing and executive briefings, with a deterministic NLP fallback so the platform runs 100% reliably offline or without an API key. |

---

## 3. How the Solution Works

### Architecture
```text
[React + Tailwind Tactical Command UI]  <-- SSE /api/stream (Cloud Run) -->  [Express + TypeScript API]
                                         <-- polling /api/state?advance=1 (Vercel serverless) -->
   • All-India + Bengaluru theaters                                         • Helmet CSP + Rate Limit + Zod
   • Live Google Map (Leaflet) + SVG blueprint                              • 5-Agent SwarmEngine
   • Click-to-Drop Live Hazard Zones                                        • Google Weather / Open-Meteo
   • Natural-Language AI Mission Dispatch                                   • Google Routes v2 / Geocoding
   • Live Agent Reasoning Bus (ARIA live)                                   • Optional Gemini 2.5 Flash
   • Orders / Regional Depots / Fleet Telemetry
```

### Key Interactive Workflows
1. **Autonomous Relief Dispatch:** Submit a natural-language command (e.g., *"Urgent: send 50 medical kits and 90 water packs to Marathahalli Flood Camp"*) or click a 1-click SOS preset. The 5 agents negotiate supplier stock, safe corridor, and vehicle assignment in real time.
2. **Dynamic Mid-Transit Rerouting:** Click **"Drop Flood"** or **"Drop Roadblock"** and click directly on an active truck's route on the map. `WeatherSentinel` flags the corridor unsafe, `SafeRoutePathfinder` recomputes a safe detour via A\*, and `FleetDispatcher` reroutes the vehicle mid-journey.
3. **Live Weather Telemetry:** Switch between **Live Open-Meteo** real-time Bengaluru weather and simulated **Monsoon / Cyclone** stress scenarios.
4. **AI Situation Briefing:** Generate an executive 3-point tactical summary of weather posture, active missions, reroutes, and fleet readiness.

A collapsible **30-second demo guide** at the top of the board walks first-time users through these steps, and every action confirms with a status ticket (announced to screen readers).

### API Reference
| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Liveness probe (used by the Docker `HEALTHCHECK`) |
| `GET` | `/api/state` | Full swarm snapshot (nodes, edges, hazards, fleet, orders, depots, metrics). On Vercel, `?advance=1` steps the clock (at most once per 900 ms) |
| `GET` | `/api/stream` | Server-Sent Events: a snapshot every tick (returns `501` on Vercel, where the client falls back to polling) |
| `GET` | `/api/briefing` | AI (Gemini) or deterministic executive briefing |
| `GET` | `/api/report` | Downloadable Markdown (`?format=json` for JSON) After-Action Incident Report |
| `POST` | `/api/ai/scan-floods` | Scans live multi-city weather, issues AI flood alert, and auto-deploys nearest relief |
| `POST` | `/api/theater` | Switch operational theater `{ theater: "india" \| "bengaluru" }` |
| `GET` | `/api/routes/geometry` | Real curved highway waypoints (Google Routes API v2 + live OSRM fallback) |
| `POST` | `/api/google/locate` | Locate any Indian city/district (Google Geocoding + Nominatim fallback) |
| `POST` | `/api/orders` | Structured relief order `{ title, targetNodeId, priority, requestedSupplies }` |
| `POST` | `/api/orders/nl` | Natural-language order `{ prompt }` |
| `POST` | `/api/hazards` | Inject a hazard `{ name, type, severity, x, y, radius }` |
| `DELETE` | `/api/hazards/:id` | Clear a hazard and reopen its roads |
| `POST` | `/api/weather` | `{ preset: "live" \| "clear" \| "monsoon" \| "cyclone" }` |
| `POST` | `/api/simulation/control` | `{ running?, speedMultiplier? }` (0.5–4; the UI offers 1x, 2x, 4x) |
| `POST` | `/api/simulation/reset` | Restore the active theater's monsoon baseline (optional `X-Admin-Token` gate) |

All bodies are validated with Zod strict schemas; errors return `{ error }` with 400, 401, 404, 409, 413 or 429.

---

## 4. Assumptions Made

- **Geographic Scope:** Two theaters: an All-India national grid of 16 cities joined by highway corridors, and a representative 16-node, 34-corridor Bengaluru metropolitan grid (including NIAT-SVYASA / Kengeri, Bellandur, Koramangala, Whitefield, Yelahanka, Peenya, Yeshwanthpur, KR Puram, and Electronic City) with realistic distances and speeds.
- **Serverless State:** On Vercel each warm function instance holds its own in-memory swarm and polling clients drive its clock; for one shared, always-on simulation use the Cloud Run deployment.
- **Telemetry & Time Scale:** Simulation ticks advance vehicle positions at an accelerated time scale (configurable `1x`, `2x`, `4x`) so full dispatch, rerouting, and delivery lifecycles can be observed live during a 3-minute hackathon demo.
- **External API Resilience:** Live weather uses Open-Meteo (zero API key required) with graceful fallback to monsoon telemetry if offline. Optional Gemini AI (`GEMINI_API_KEY`) enhances NL command parsing and situation briefings while deterministic fallback guarantees zero-downtime operation.
- **State Persistence:** Uses fast in-memory state with atomic inventory reservations and reset capability for clean, reproducible multi-agent demonstrations without external database setup overhead.

---

## 5. Local Development & Testing

### Prerequisites
- Node.js 22.12+ (`v24.x` tested; required by Vitest 5)

### Run Locally
```bash
npm install
npm run dev
```
- Frontend UI: `http://localhost:5173`
- Backend API: `http://localhost:8080/api/health`

### Run Automated Tests & Typecheck
```bash
npm run verify      # ESLint (0 warnings) + typecheck + Vitest (API, engine, shutdown, DOM a11y tests) + build
npm run lint
npm test
```

Optional hardening: set `ADMIN_TOKEN` to require an `X-Admin-Token` header on `POST /api/simulation/reset` (leave unset for the public demo).

---

## 6. Google Technology Stack & Evaluation Alignment

### Google Ecosystem Integration
- **Google Antigravity:** End-to-end architecture design, agentic coding, automated verification, and live UI validation.
- **Google Gemini 2.5 Flash API (`server/src/agents/geminiService.ts`):** Structured JSON mission parsing (`responseMimeType: "application/json"`, `thinkingConfig: { thinkingBudget: 0 }`), multi-city live flood-to-dispatch analysis, and executive situation briefings — authenticated via `x-goog-api-key` header and validated with strict Zod schemas.
- **Google Maps Platform (`client/src/components/RealMapView.tsx`, `server/src/services/googleRoutesService.ts`):** Live Pan-India & Bengaluru interactive Google Maps (Road, Satellite, Terrain), Google Routes API v2 encoded polyline decoding for real curved highway movement, Google Geocoding API for locating any town/district in India, and direct Google Maps Turn-by-Turn links on every active mission.
- **Google Weather API (`server/src/agents/weatherAgent.ts`):** Live current conditions & 24-hour rainfall forecast (`currentConditions:lookup` & `forecast/days:lookup` via `X-Goog-Api-Key` header) with automatic live Open-Meteo fallback.
- **Google Cloud Run (`Dockerfile`) & Cloud Build (`cloudbuild.yaml`):** Multi-stage Alpine container serving API + code-split SPA on `PORT=8080`, non-root user, graceful `SIGTERM` SSE draining, and automated Cloud Build deployment pipeline.
- **Google Cloud Secret Manager & Google Fonts:** Secret-backed API key management (`--set-secrets`) and typography (`Space Grotesk`, `IBM Plex Mono`, `Instrument Serif`).

### Alignment with Automated Evaluation Criteria
| Criterion | Implementation Highlights |
|---|---|
| **Code Quality** | Strict TypeScript across `server/` and `client/`, ESLint (`0` warnings), SOLID Dependency Inversion contracts (`server/src/agents/contracts.ts`), Single-Responsibility services (`convoyPlanner.ts`, `reportGenerator.ts`), centralized Zod schemas (`server/src/schemas.ts`), Google Cloud Build CI (`cloudbuild.yaml`). |
| **Problem Statement Alignment** | Pan-India (16 cities) + Bengaluru Metro live weather & 24h forecast, AI flood detection & auto-deploy, curved highway vehicle telemetry, regional depot scoring & split-convoy dispatch, A\* safe routing, autonomous mid-transit rerouting & cutoff drone handoff. |
| **Security** | Helmet strict CSP, express-rate-limit, strict Zod validation on all inputs/queries/LLM outputs, HTML/XSS escaping on dynamic map popups & pins, `X-Goog-Api-Key` header auth (zero keys in URLs), non-root Docker user, **0 `npm audit` vulnerabilities**. |
| **Efficiency** | Binary `MinHeap` `O(E log V)` A\* search, single-serialization SSE fan-out, Vite vendor chunk splitting (zero >500 KB chunks), HTTP `Cache-Control` on road geometry, memoized React state, only 5 runtime dependencies (~12 MB `node_modules` in the production image). |
| **Testing** | **80 automated Vitest tests across 12 suites** spanning server agents, edge cases, Google API security & contract mocks, API hardening, Vercel polling path, real-process `SIGTERM` shutdown, map geometry, client XSS/geo/fleet helpers, and DOM accessibility tests (Testing Library + jsdom). |
| **Accessibility** | WCAG AA contrast, semantic landmarks, ARIA `role="region"` & `aria-live="polite"` feeds/toasts, `Escape` key cancel, `ArrowLeft`/`ArrowRight` tab navigation, descriptive external-link labels, visible `:focus-visible` rings, and `prefers-reduced-motion` support. |

---

## 7. Deploy to Google Cloud Run (1 Command)

The repository includes a production multi-stage `Dockerfile` and `cloudbuild.yaml` serving both the API and built frontend on `PORT=8080` as a non-root container with `/api/health` checks.

```bash
gcloud run deploy aegis-swarm \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --port 8080 \
  --min-instances 1 \
  --max-instances 1 \
  --no-cpu-throttling \
  --session-affinity \
  --timeout 3600
```

*(Optional)* Enable live Google Gemini 2.5 Flash briefings securely via Google Cloud Secret Manager:
```bash
gcloud run services update aegis-swarm \
  --region asia-south1 \
  --set-secrets GEMINI_API_KEY=gemini-key:latest
```

## 8. Deploy to Vercel (live demo)

The live demo at [https://aegis-swarm-one.vercel.app/](https://aegis-swarm-one.vercel.app/) is deployed from `main`. `vercel.json` builds the SPA into `dist/client` and rewrites every `/api/*` call to the serverless Express adapter in `api/index.ts`. Serverless functions cannot hold an SSE stream or a background timer, so on Vercel (`VERCEL=1`) `/api/stream` returns `501` and the client automatically switches to polling `GET /api/state?advance=1`, which advances the simulation at most once every 900 ms.

```bash
npx vercel --prod
```

Set any optional keys (`GEMINI_API_KEY`, `GOOGLE_MAPS_API_KEY`, `GOOGLE_WEATHER_API_KEY`) under Project → Settings → Environment Variables.
