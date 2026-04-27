# SyncLink Desktop — Build Report

**Generated:** April 27, 2026  
**Stack:** Electron.js · React · TypeScript · Node.js · SQLite · WebSocket · Express

---

## ✅ What Has Been Built

### 1. Project Foundation
- `package.json` — all dependencies (Electron, React, TypeScript, SQLite, Express, WebSocket, QRCode, bcryptjs, JWT, multer)
- `tsconfig.json` / `tsconfig.main.json` / `tsconfig.renderer.json` — strict TypeScript, separate build targets
- `vite.config.ts` — Vite build for renderer (React + HMR)
- `electron-builder` config for Mac / Windows / Linux distribution

---

### 2. Shared Types (`src/shared/types.ts`)
Complete TypeScript type system shared across all layers:
- `Device`, `Session`, `Transfer`, `SharedFolder`, `AppNotification`, `AppSettings`
- All enums: `SessionStatus`, `TransferStatus`, `DirectionMode`, `PasswordMode`, `FolderPermission`
- `DEFAULT_SETTINGS`, `DEFAULT_PERMISSIONS` — production defaults
- All `IPC` channel constants (50+ channels)
- `WSMessage` — typed WebSocket protocol
- `ApiResponse<T>`, `ok()`, `err()` — uniform API response helpers

---

### 3. Database Layer (`src/core/database/`)

**`db.ts`** — SQLite initialization:
- WAL journal mode, 16MB cache, foreign keys enforced
- Full schema: `devices`, `sessions`, `pairing_tokens`, `transfers`, `shared_folders`, `notifications`, `settings`, `logs`, `schema_migrations`
- Indexed for all hot-path queries
- Migration runner (versioned, transactional)

**Repositories** (one per domain entity):
- `device.repo.ts` — CRUD for paired devices
- `session.repo.ts` — session CRUD, status/state/permission updates
- `transfer.repo.ts` — transfer CRUD, progress updates, chunk map persistence
- `settings.repo.ts` — single-row settings, patch/reset
- `shared-folder.repo.ts` — shared folder CRUD

---

### 4. Core Services (`src/core/`)

**Pairing (`src/core/pairing/`)**
- `qr.service.ts` — QR code generation (PNG data URL via `qrcode`), one-time token creation, token validation and consumption, token expiry (10 min TTL), cleanup
- `pairing.service.ts` — full pairing flow: token validation → pairing password check → device creation → auth token generation → session auto-creation → JWT issuance

**Session Manager (`src/core/session/session.manager.ts`)**
- EventEmitter-based runtime session control
- Heartbeat detection (45s timeout → auto-disconnect)
- Session timeout enforcement (configurable, from settings)
- `pause / resume / end / rename / setSavePath / setPermissions`
- `setPassword / removePassword / verifyPassword` (bcrypt hashed)
- `markConnected / markDisconnected` — connection lifecycle
- Cleanup tick every 10s

**Permission Engine (`src/core/permissions/permission.engine.ts`)**
- Central permission gate for every file operation
- Supports: `browse`, `upload`, `download`, `delete`, `rename`, `overwrite`, `folder_browse`, `media_preview`
- Direction-mode enforcement: `bidirectional / mobile_to_pc / pc_to_mobile / restricted`
- `check()` → returns result; `assert()` → throws HTTP-style error for route handlers
- Reads session status — blocked/ended/paused sessions fail all checks

**Transfer Engine (`src/core/transfer/transfer.engine.ts`)**
- `createTransfer()` — creates job, builds chunk map, persists to DB
- `receiveChunk()` — validates SHA-256 checksum, writes chunk at correct byte offset (sparse file), updates progress, speed tracking (5s sliding window), ETA calculation, completion detection
- `readChunk()` — serves chunks for PC→Mobile downloads
- `getResumePoint()` — finds first pending chunk in chunk map
- `pauseTransfer / resumeTransfer / cancelTransfer` — isolated per-transfer, no side effects
- `markInterrupted()` — marks running transfers when connection drops
- `finalizeTransfer()` — marks complete, optionally runs SHA-256 file hash verification
- Speed tracking with sliding window (last 5 seconds)

**Queue Manager (`src/core/transfer/queue.manager.ts`)**
- Enforces `maxParallelTransfers` setting
- Priority-based queue ordering (priority DESC, FIFO within same priority)
- `pause / resume / cancel` — delegates to engine, manages active slots
- `interruptSession()` — marks only that session's transfers interrupted on disconnect
- **CRITICAL INVARIANT enforced:** cancelling one transfer never affects any other
- Restores interrupted transfers on app restart

**Shared Files Service (`src/core/shared-files/shared-files.service.ts`)**
- `addFolder / removeFolder / updateFolder / listFolders`
- `listDirectory()` — path traversal prevention, hidden file filtering, directory-first sort
- `resolveFileForDownload()` — validates path is within shared root
- `resolveUploadTarget()` — per-session save path resolution, filename sanitization
- MIME type detection for 25+ extensions

**Notification Service (`src/core/notifications/notification.service.ts`)**
- Persists all notifications to SQLite
- Emits events for renderer forwarding via IPC
- Desktop OS notifications via `node-notifier` (optional, graceful degrade)
- Per-type notification gating via settings flags
- `getAll / markRead / clearAll`

---

### 5. Local HTTP Server (`src/server/`)

**`app.ts`** — Express app:
- Helmet security headers
- CORS restricted to local network IPs (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
- Rate limiting: 500 req/min API, 10 req/min pairing
- Static file serving for mobile UI at `/mobile` and `/connect`
- Structured error handler

**Routes:**
- `pairing.routes.ts` — `POST /api/pairing/connect` — full pairing handshake, returns auth token + session
- `transfer.routes.ts`:
  - `POST /api/transfers` — create transfer job
  - `POST /api/transfers/:id/chunks/:index` — upload chunk (multer, checksum header)
  - `GET /api/transfers/:id/chunks/:index` — download chunk
  - `GET /api/transfers/:id/resume` — get resume point
  - `POST /api/transfers/:id/pause|resume|cancel`
  - `GET /api/transfers/download/file` — direct file download (auth-gated fetch)
- `files.routes.ts`:
  - `GET /api/files/folders` — list session-accessible shared folders
  - `GET /api/files/browse/:folderId` — list directory contents
- `session.routes.ts`:
  - `GET /api/session` — current session info
  - `POST /api/session/heartbeat` — keep-alive
  - `POST /api/session/verify-password` — session password verification

**Middleware:**
- `auth.middleware.ts` — Bearer token validation, device trust check, session state check

**WebSocket Server (`src/server/websocket/ws-server.ts`)**
- Attaches to HTTP server at `/ws`
- Auth via `?token=` query param on connect
- Client registry: sessionId → WebSocket
- Ping/pong keepalive (30s interval, 45s timeout)
- Bidirectional message handling (`session:heartbeat`, `transfer:approval_response`)
- Broadcasts: `session:state`, `transfer:progress`, `transfer:state`
- Wires engine events → broadcasts → renderer IPC
- On disconnect: marks session disconnected, interrupts in-flight transfers

---

### 6. Electron Main Process (`src/main/`)

**`index.ts`** — App bootstrap:
- Single-instance lock
- DB init → settings load → HTTP server start → background services start → main window create → IPC handlers register → event wiring → tray create → login item setup
- Graceful shutdown: services stop, handlers removed, tray destroyed

**`preload.ts`** — Context bridge:
- Full type-safe IPC API exposed as `window.synclink`
- All 50+ channels: `pairing`, `devices`, `sessions`, `transfers`, `shared`, `settings`, `notifications`, `system`
- Typed event subscriptions with cleanup functions

**`ipc/handlers.ts`** — All IPC handlers:
- Pairing: generate QR, get URL, revoke token
- Devices: list, get, revoke, rename, block
- Sessions: list, get, pause, resume, end, rename, setSavePath, setPermissions, setPassword, removePassword
- Transfers: list, get, pause, resume, cancel, retry, send (PC→Mobile initiation)
- Shared: list, add, remove, update
- Settings: get, set, reset, export (file dialog)
- Notifications: list, markRead, clear
- System: getLocalIp, openPath, chooseDirectory (file dialog), getDiskUsage

**`tray.ts`** — System tray:
- Shows live device count and transfer count
- Refreshes menu every 5s
- Menu: Open, Pair device, Quit
- Click → show/focus window
- Tray → renderer IPC for open-pair trigger

---

### 7. Mobile Browser UI (`src/mobile-ui/index.html`)
Single self-contained HTML file (no build step needed):
- **Auth screen:** device name entry, pairing password (if required), session password verification
- **Send tab:** file picker + drag-and-drop upload zone, real-time chunk upload with SHA-256 verification, live progress bars with speed + ETA
- **Browse tab:** folder listing, directory navigation with breadcrumb trail, back navigation, file icons by MIME type, auth-gated download (fetch + blob)
- **Transfers tab:** full transfer list, status badges, progress bars, pause/resume/cancel controls
- Bottom navigation between tabs
- Heartbeat (every 15s)
- Safe-area inset support (iPhone notch)
- Toast notifications
- Responsive, mobile-first, works in any browser

---

### 8. Renderer — React Desktop UI (`src/renderer/`)

**`App.tsx`** — Root shell, page routing, live event wiring  
**`components/Sidebar.tsx`** — Navigation with live counters  
**`components/Topbar.tsx`** — Page title + Pair Device button  
**`components/Topbar.tsx`** (also contains) — `Toast`, `QRModal` components  
**`styles/global.css`** — Full design system: variables, layout, buttons, tables, badges, progress bars, toggles, panels, modals, empty states

**Pages:**

| Page | File | Status |
|------|------|--------|
| Dashboard | `pages/Dashboard.tsx` | ✅ Built |
| Devices | `pages/Devices.tsx` | ✅ Built |
| Sessions | `pages/Sessions.tsx` | ✅ Built |
| Transfers | `pages/Transfers.tsx` | ✅ Built |
| Shared Folders | `pages/SharedFiles.tsx` | ✅ Built |
| Settings | `pages/Settings.tsx` | ✅ Built |

---

## 📁 Full Project Structure

```
synclink-desktop/
├── package.json
├── tsconfig.json
├── tsconfig.main.json
├── tsconfig.renderer.json
├── vite.config.ts
│
├── assets/
│   └── icons/
│       ├── icon.icns          (needed — macOS)
│       ├── icon.ico           (needed — Windows)
│       ├── icon.png           (needed — Linux)
│       └── tray-icon.png      (needed — tray)
│
└── src/
    ├── shared/
    │   └── types.ts           ✅ All shared types, IPC constants
    │
    ├── core/
    │   ├── database/
    │   │   ├── db.ts          ✅ SQLite init, schema, migrations
    │   │   └── repositories/
    │   │       ├── device.repo.ts        ✅
    │   │       ├── session.repo.ts       ✅
    │   │       ├── transfer.repo.ts      ✅
    │   │       ├── settings.repo.ts      ✅
    │   │       └── shared-folder.repo.ts ✅
    │   ├── pairing/
    │   │   ├── qr.service.ts            ✅
    │   │   └── pairing.service.ts       ✅
    │   ├── session/
    │   │   └── session.manager.ts       ✅
    │   ├── permissions/
    │   │   └── permission.engine.ts     ✅
    │   ├── transfer/
    │   │   ├── transfer.engine.ts       ✅
    │   │   └── queue.manager.ts         ✅
    │   ├── shared-files/
    │   │   └── shared-files.service.ts  ✅
    │   └── notifications/
    │       └── notification.service.ts  ✅
    │
    ├── server/
    │   ├── app.ts             ✅ Express app + server factory
    │   ├── network.ts         ✅ Local IP detection
    │   ├── middleware/
    │   │   └── auth.middleware.ts        ✅
    │   ├── routes/
    │   │   ├── pairing.routes.ts         ✅
    │   │   ├── transfer.routes.ts        ✅
    │   │   ├── files.routes.ts           ✅
    │   │   └── session.routes.ts         ✅
    │   └── websocket/
    │       └── ws-server.ts             ✅
    │
    ├── main/
    │   ├── index.ts           ✅ Electron bootstrap
    │   ├── preload.ts         ✅ Context bridge / IPC API
    │   ├── tray.ts            ✅ System tray
    │   └── ipc/
    │       └── handlers.ts    ✅ All 50+ IPC handlers
    │
    ├── mobile-ui/
    │   └── index.html         ✅ Full mobile browser app
    │
    └── renderer/
        ├── index.html         ✅
        ├── main.tsx           ✅
        ├── App.tsx            ✅
        ├── lib/
        │   └── ipc.ts         ✅ Window.synclink type bridge
        ├── styles/
        │   └── global.css     ✅ Full design system
        ├── components/
        │   ├── Sidebar.tsx    ✅
        │   └── Topbar.tsx     ✅ (also Toast + QRModal)
        └── pages/
            ├── Dashboard.tsx  ✅
            ├── Devices.tsx    ✅
            ├── Sessions.tsx   ✅
            ├── Transfers.tsx  ✅
            ├── SharedFiles.tsx ✅
            └── Settings.tsx   ✅
```

---

## ⏳ What Is Left to Build

### Priority 1 — Required to Run
| Item | Notes |
|------|-------|
| `assets/icons/` | App icons (icns, ico, png, tray-icon.png) — needed for build |
| `npm install` | Install all dependencies |
| Electron dev script fix | `wait-on` + `electron .` wiring in `package.json` scripts |

### Priority 2 — Features Not Yet Wired

| Item | Location | Notes |
|------|----------|-------|
| Transfer approval flow | `ws-server.ts` emits approval events; renderer needs approval dialog UI | The engine side is wired, UI dialog is missing |
| Notification bell / panel | Renderer has no notification inbox UI | IPC channels exist, just needs a panel component |
| Log viewer | Settings → Advanced has "logs" reference | DB table exists, no viewer page |
| Send files (PC→Mobile) initiation | IPC handler `TRANSFERS_SEND` exists | Renderer "Quick Send" button on topbar needs file picker flow |
| Drag-and-drop onto renderer | Desktop UI doesn't have drag-to-send | Would use `ipc.transfers.send()` |
| Bandwidth throttler | Setting stored, not applied to transfer engine | Needs chunk delay implementation |
| mDNS / Bonjour discovery | Not yet implemented | Optional — QR is the primary pairing mechanism |
| Auto-sort by file type | Setting stored, not applied | Needs post-receive file moving logic in transfer finalize |
| PIN lock screen | Setting stored, not wired | Needs lock overlay in renderer |
| TLS/HTTPS for local server | Setting stored, not applied | Would use `https.createServer` with self-signed cert |
| Session approval request UI | `requireApprovalBeforeReceive` is in engine | No approve/deny dialog in renderer |

### Priority 3 — Phase 2 (Post-MVP)
| Item | Notes |
|------|-------|
| Full file browser in renderer | Browse mobile device files from desktop |
| Smart transfer rules | Auto-send certain file types, scheduled syncs |
| Analytics / transfer history charts | Dashboard enhancement |
| Logs center page | Full searchable log viewer |
| Flutter mobile app | Replace mobile browser UI — API is already mobile-ready |
| Auto-update | Electron-updater integration |
| End-to-end encryption | Full E2E, not just TLS |

---

## 🔌 How to Run (Development)

```bash
# 1. Install dependencies
cd synclink-desktop
npm install

# 2. Build main process
npm run build:main

# 3. Start renderer dev server
npm run dev:renderer

# 4. Start Electron (in a separate terminal, after dist/main/index.js exists)
electron . --inspect=5858

# OR use concurrently (after fixing dev script)
npm run dev
```

### Environment variables
```bash
NODE_ENV=development     # enables DevTools
DEBUG_DB=true            # verbose SQL logging
SYNCLINK_JWT_SECRET=...  # override JWT secret (default is local-only)
```

---

## Architecture Decisions

| Decision | Rationale |
|----------|-----------|
| SQLite over JSON files | ACID transactions, indexed queries, concurrent reads, migration support |
| Chunk-based transfer protocol | Resumable from any failure point without restarting |
| Per-transfer isolation in queue | Cancelling one transfer must never affect others — enforced at both engine and queue level |
| Browser-based mobile UI first | Fastest path to working product; API is REST+WebSocket so Flutter migration is a drop-in replacement |
| IPC via context bridge (no nodeIntegration) | Security — renderer is sandboxed, all system calls go through typed preload |
| Auth token in DB, JWT for API | Auth token is persistent device identity; JWT is short-lived API credential |
| EventEmitter on all services | Decoupled event propagation from engine → WS → IPC → renderer |
| Express + WS on same HTTP server | Single port, simpler firewall configuration for local network |
