# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Workspace layout

SoftShape is an offline-first restaurant POS split across three sibling repos (all cloned under `/home/user`; each is its own git repo with its own `.github/workflows`):

| Repo | What it is |
|---|---|
| `Softshapeai` (this one) | React 18 + Vite frontend; one web build serves admin, cashier, captain, kitchen, QR menu, print station, and the `/store` and `/t1` portals. Wrapped by Capacitor (Android/iOS) and Tauri (Windows) under `apps/`. |
| `softshape-backend` | Express 5 + TypeScript + Prisma/PostgreSQL multi-tenant API and Socket.IO server. |
| `softshape-print-agent` | Windows Tauri 1 tray app (`src/` + `src-tauri/`) that receives `print_job` over Socket.IO and prints raw ESC/POS. Also contains a nested `softshape-print-agent/` dir with the Bun-based LAN **edge-server** (`edge-server/`), `runtime-host/` and `print-service/`. |

Cross-repo facts that are easy to miss:
- **ESC/POS and GST logic exists in three hand-synced copies**: `softshape-backend/src/utils/{escpos,gst}.ts`, `Softshapeai/src/utils/{escposFrontend,gstFrontend}.ts`, and `softshape-print-agent/softshape-print-agent/edge-server/escpos.ts`. Change the backend first, then port to the others in the same change (see `docs/PARITY_MAINTENANCE.md`). Drift produces wrong bills.
- `packages/output` (`@softshape/output`, the "Output Intent" renderer package) is vendored into all three repos via `file:` deps; the copies have already diverged (e.g. `renderers/escpos/renderBill.ts`), so check the other copies when editing one.
- The empty `Softshapeai/` and `softshape-backend/` dirs inside `softshape-print-agent/` are placeholders, not checkouts.
- All repos are versioned together (`24.0.x` in package.json); desktop releases are published from `softshape-print-agent` CI and advertised by the backend's updater env vars (`DESKTOP_APP_LATEST_VERSION`, etc.).

## Commands (this repo)

```bash
npm ci --legacy-peer-deps      # CI installs with --legacy-peer-deps
npm run dev                    # Vite dev server; needs VITE_API_URL in .env.local (see .env.example)
npm run build                  # production build; also emits dist/sw.js and dist/captain.html
npm test                       # vitest run (jsdom, globals)
npx vitest run src/utils/__tests__/syncEngine.test.js     # single test file
npx vitest run -t "name fragment"                          # single test by name
npx eslint <file>              # lint specific files; repo has pre-existing lint debt, don't fix unrelated errors
npm run verify:captain         # fails if "localhost" leaked into dist/captain.html (breaks Android builds)
```

Native app builds: `npm run apk:{cashier,admin,captain}-android`, `npm run build:{cashier,admin}-desktop`, `npm run build:admin-ios` (iOS archive needs macOS; `cap sync ios` works anywhere). See `apps/README.md` and `AGENTS.md`.

Backend (`softshape-backend`): `npm run dev` / `dev:watch`, `npm test` (vitest, sequential, `src/**/*.test.ts`), single file `npx vitest run src/lib/salesSignal.test.ts`, `npm run build` (prisma generate + tsc), `npm run check:tenant-scope`, `npx prisma migrate dev`. Print agent: `npm run tauri dev`, `npm run tauri build`, `npm test`; it **requires `VITE_BACKEND_URL` at build time** (baked into the bundle).

## Frontend architecture

- **Single SPA, role-based entry points.** `src/App.jsx` declares all routes (`/admin/*`, `/cashier`, `/captain`, `/manager`, `/kitchen`, `/print-station`, `/store/:code`, `/t1/:code`, `/user-menu/:slug/...`). `PortalSelectionWrapper` picks the portal, including by native bundle id (`ai.softshape.admin` → `/admin`). `captain.html` + `src/captain-entry.jsx` is a second Vite entry for the captain Android app.
- **Offline-first write path.** Mutations go to an IndexedDB queue first (`src/utils/offlineDB.js`), then `src/utils/syncEngine.js` replays them (bulk via `/api/orders/sync-bulk`, falling back to per-action), with `conflictResolver.js` handling per-action-type conflicts, `resilience.js` for retries, and `requestId.js` for idempotency. Dead-lettered actions surface via `DeadLetterBanner` / `useDeadLetterAlert`. Settlement has extra guards (`settlementGuardWriter.js`, `settlementAuditLog.js`, `syncInvariant.js`). Don't bypass the queue with direct `fetch` calls for order/settlement writes.
- **Three transports to the backend:** cloud REST (`src/services/apiClient.js`/`apiConfig.js`), Socket.IO (`hooks/useSocket.js`, `services/edgeSocketService.js`), and the **LAN edge server** (`services/edgeHealth.js`, `isEdgeLocalAuth`/`edgeFetch`) used when the cloud is unreachable. Code often branches on edge-available vs. cloud.
- **Platform gating:** `Capacitor.getPlatform() === 'android'` guards Android-only paths (OTA swap in `otaService.js`, APK banner in `appUpdateService.js`, native Firebase phone auth in `lib/phoneAuth.js`, EscposPrint in `printOffline.js`); iOS prints through the Share sheet and skips the service worker. Windows desktop uses Tauri.
- **Printing** has multiple paths: backend-dispatched `print_job` → print agent, local-first ESC/POS (`utils/printOffline.js`, `escposFrontend.ts`), and legacy QZ Tray (`utils/qzTray.js`).
- **`src/android-local-pos/`** is a self-contained local POS runtime (own DB, LAN server, sync service) for Android hubs, separate from the main sync engine.
- Feature folders (`admin/`, `cashier/`, `captain/`, `store-stock/`, `t1-portal/`, `user-menu/`, `print-station/`, `onboarding/`) own their screens; shared hooks/context live in `hooks/`, `context/`, `shared/`.
- Service worker is `src/sw.js` (built by vite-plugin-pwa); caches are versioned and legacy ones purged on load, so bump cache keys when changing cached asset behavior.

## Backend architecture (softshape-backend)

- **Tenant isolation is enforced in layers.** Tenant routes are mounted in `src/index.ts` with the chain `authenticate → assertTenantScope → assertSubscriptionActive → withTenantContext`. `withTenantContext` stores `restaurantId` in an `AsyncLocalStorage` (`lib/prisma.ts`), and the extended default `prisma` client auto-injects `restaurantId` for models in `modelsWithRestaurantId`. **New Prisma models with a `restaurantId` must be added to that set.** `basePrisma` bypasses scoping and is only allowed in files on the allowlist in `scripts/check-unscoped-prisma.js` (`npm run check:tenant-scope`).
- A "restaurant" is an outlet; outlets belong to an organization. Owner/admin/manager sockets also join `org:<organizationId>` so all-outlets dashboards update live (`lib/salesSignal.ts` emits `sales:updated`; `signalSalesOnSuccess` middleware triggers it).
- **Socket.IO rooms/events** (`src/index.ts`, `src/socket.ts`): `join`, `join:kitchen`, `join:print`, `agent:join`, `print:ack`, `join:public`, `edge:register`, `edge:heartbeat`. Print jobs are queued (`lib/printQueue.ts`) and replayed on agent reconnect until acked. `lib/edgeEmit.ts` pushes config changes (menu, prices, tables) to edge servers.
- Layout: `routes/` (thin routers), `services/` (orderService, inventoryService, barInventoryService, recipeEngine, xReportService, `nsnc/` Gemini assistant, `spire/` intent engine), `lib/`, `middleware/`, `utils/` (escpos, gst).
- **Prisma migrations** live in `prisma/migrations` (baseline `20260703000000`). Production boot is `scripts/start.sh` (`railway:start`): it uses `DIRECT_URL` (not the pooled `DATABASE_URL`) for `prisma migrate deploy`, runs some one-off `migrate resolve` fixups and tolerates migrate failure; a startup schema probe warns rather than exiting. Loose `*.sql` files in `prisma/` and the many root-level `check-*/fix-*/verify-*.js` and `dev-scripts/` files are one-off production data-repair scripts, not part of the app.
- Tests use `src/test/testApp.ts` (an approximation of `index.ts` mounting) — update it if you change how routers are mounted.

## CI

- Frontend: `.github/workflows/build-apps.yml` runs `npm test` + `npm run build`, then builds desktop/Android/iOS artifacts (iOS needs `IOS_*` secrets). Backend: `test.yml` runs `prisma generate`, `npm test`, `npm run build` on Node 20. `claude-task.yml` in every repo is dispatched from the external TaskHub tool and opens PRs from `claude/task-*` branches.
