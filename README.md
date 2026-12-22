# Unified Control System

![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20(64--bit)-0078D6?logo=windows)
![Node.js](https://img.shields.io/badge/node-%3E%3D18-339933?logo=nodedotjs)
![React](https://img.shields.io/badge/react-19-61DAFB?logo=react)
![TypeScript](https://img.shields.io/badge/typescript-5.8-3178C6?logo=typescript)
![Rust](https://img.shields.io/badge/desktop%20launcher-Rust%20%2B%20WebView2-000000?logo=rust)
![License](https://img.shields.io/badge/license-MIT-green)

A lightweight, Apple Home-inspired local control center that lets you control your Windows 10/11 laptop from your iPhone, iPad, Android phone, or desktop over Wi-Fi, Bluetooth/Hotspot tethering, or a native Rust system-tray app — with no cloud account required.

---

## Overview

Unified Control System replaces clunky remote-desktop apps and multi-tool setups with a fast, touch-friendly web interface and a tiny local Windows backend.

### How It Works

```text
Phone / Tablet / Browser (React 19 PWA)
  or Rust Desktop App (WebView2 on 127.0.0.1:3847)
            │
            ├── HTTP REST (/api/*) ──► Express 5 Server (0.0.0.0:3847)
            └── WebSocket (/ws)    ──► Live state, trackpad, keyboard, handoff
                                            │
                       ┌────────────────────┼────────────────────┐
                       ▼                    ▼                    ▼
              WinControl.exe        MediaBridge.exe       data/config.json
             (audio, brightness,   (WinRT SMTC media     (scenes, paired phones,
              virtual desktops,     metadata, artwork,    favorites, settings)
              mouse/keyboard)       seek, transport)
```

- **Local-first by default:** The Express server binds to `0.0.0.0:3847` and broadcasts live state over `/ws` every 4 seconds only while at least one client is connected.
- **Native Windows helpers:** Audio, brightness, battery, virtual desktops, window management, mouse/keyboard input, and SMTC media sessions run through compiled C# helpers (`WinControl.exe` and `MediaBridge.exe`) launched as persistent daemons, with a PowerShell fallback (`media-bridge.ps1`) if `MediaBridge.exe` is unavailable.
- **Low-RAM desktop wrapper:** `UnifiedControlSystem.exe` is a statically linked Rust app (`tao` + `wry` + `tray-icon` + Edge WebView2, zero `VCRUNTIME140.dll` dependency). Closing the window (`X`) or clicking **Tray** destroys the WebView2 instance completely while leaving the server running in the background.
- **No external CDN runtime dependencies:** Uses system fonts, inline icons (`lucide-react` bundled by Vite), and locally generated PNG icons/splash screens so it works completely offline on a LAN.

### Key Features

- **Apple Home-Style Interface:** Dark Mode default (with optional Light Mode and 5 wallpaper presets: `midnight`, `twilight`, `aurora`, `dusk`, `morning`), elevated dark-charcoal active states, compact scene capsules, and OLED true-black (`#000000`) styling on the laptop remote.
- **Laptop Remote (`Controls`, `Music`, `Apps`, `System`):**
  - **Controls:** High-sensitivity embedded Trackpad (pointer move, click, drag, 2-finger scroll) with collapsible keyboard input, flat media bar (`-10s`, Previous, Play/Pause, Next, `+10s`), single-line **Mute / − / % / +** volume bar, **Desktop** / **Apps** shortcuts, and virtual desktop **Spaces** switcher. Responsive portrait and 2-column landscape layouts.
  - **Music:** Full dark-mode media card with cover art, equalizer status dots, seek bar with live timestamps, `-10s` / Previous / Play-Pause / Next / `+10s` controls, volume slider, and live output/source pill.
  - **Apps:** Favorites-first App Deck, live search across Start Menu apps, custom app creation, running-window focus/close, and **Close All Open Apps** (with background tray cleanup option).
  - **System:** Battery readout, Volume & Display Brightness sliders with presets, **Screen Off**, **Sleep**, **Hibernate**, **Restart**, **Shutdown** (with safety countdown and cancel), **Open Link in Brave**, and active LAN addresses.
- **Scenes / Automations:** One-tap scenes (defaults: `Lock Desk`, `Good Night`, `Standby Mode`, `Music`) plus a custom **Scene Builder** supporting multi-step actions (including `power` and `openBrave` with optional new window/fullscreen).
- **Local-First Multi-Transport Fallback & Auto-Reconnect:** Classifies live IPv4 adapters by priority (`wifi` → `bluetooth` → `hotspot` → `usb` → `ethernet` → `other`, excluding virtual adapters like WSL/VPN), adds mDNS (`<hostname>.local:3847`) and an optional user-configured `relayUrl`, probes `/api/ping`, prefers local paths over slow/offline relays, reconnects with exponential backoff, and never queues control commands offline.
- **Device Pairing & Handoff:** Loopback requests (`127.0.0.1` / `::1`) auto-trust as host with no PIN prompt. Phones/tablets pair via one-time QR link (`?pair=...`) or 6-digit PIN with revocable tokens, rate limiting (5 failed attempts → 30s lockout), live presence/battery reporting, companion webhooks, and cross-device handoff (`ping`, `url`, `note`).
- **Installable PWA:** Web App Manifest (`short_name: "Room"`), PNG/maskable icons, 8 iPhone portrait splash screens, Trackpad/Apps shortcuts, offline shell, and non-blocking `Update available` toast (`SW_VERSION: 2.3.5`).
- **Rust Desktop Control Center (`UnifiedControlSystem.exe`):** Embedded WebView2 window pointed directly at `http://127.0.0.1:3847`, desktop-only top bar (**Start / Stop / Restart Server**, **Phone URL** copy, **Startup: On/Off**, **Browser**, **Tray**), first-time Node.js/npm bootstrapper, system tray menu, and auto-start on Windows login (enabled by default). Quitting the tray app (`Quit App (Keep Server On)`) intentionally leaves the server running.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript 5.8, Vite 6.3+, `lucide-react`, native CSS custom properties, Service Worker (`public/sw.js`) |
| **Backend Server** | Node.js (ESM), Express 5.1+, `ws` 8.18+, `qrcode` 1.5+ |
| **Windows Native Helpers** | C# (`WinControl.cs`, `MediaBridge.cs`) compiled via built-in `.NET Framework 4.x` `csc.exe`, PowerShell fallback (`media-bridge.ps1`) |
| **Desktop Control Center** | Rust (`edition = 2021`, static CRT), `tao` 0.38, `wry` 0.58, `tray-icon` 0.28, `serde_json` 1, `windows-sys` 0.61, `winres` 0.1, Microsoft Edge WebView2 Runtime |
| **Persistence** | Atomic JSON file store (`data/config.json`) — no external database |
| **Asset Tooling (optional)** | Python 3 + Pillow (`scripts/generate-pwa-assets.py`) |

---

## Project Structure

```text
Unified Control System/
├── desktop-launcher/             # Native Rust desktop Control Center & tray app
│   ├── .cargo/config.toml        # Static CRT (+crt-static) config for Windows MSVC
│   ├── build.rs                  # Embeds icon & Windows version metadata (winres)
│   ├── Cargo.toml / Cargo.lock   # Rust dependencies & size-optimized release profile
│   └── src/
│       ├── main.rs               # Event loop, tray menu, WebView2 lifecycle, IPC
│       ├── server.rs             # Node.js detection, bootstrap, spawn/stop, log tail
│       ├── ui.rs                 # Built-in status/setup HTML & desktop-only top bar
│       └── win_util.rs           # Single-instance mutex, Run key auto-start, WebView2 check
├── launcher/
│   └── UnifiedControlSystem.cs   # Legacy C# launcher source (superseded by Rust app)
├── public/                       # Static PWA assets copied into dist/
│   ├── icons/                    # Favicon, apple-touch-icon, 192/512 & maskable PNGs
│   ├── splash/                   # 8 iPhone portrait launch screen PNGs
│   ├── icon.svg / favicon.ico    # Vector source & Windows app/tray icon
│   ├── manifest.webmanifest      # Standalone PWA manifest & Trackpad/Apps shortcuts
│   └── sw.js                     # Network-only API/WS + app-shell caching (SW_VERSION 2.3.5)
├── scripts/
│   ├── build-launcher-exe.ps1    # Builds Rust desktop-launcher -> UnifiedControlSystem.exe
│   ├── generate-pwa-assets.py    # Regenerates icons, favicon.ico, and splash PNGs (Pillow)
│   ├── install-startup.ps1       # Registers HKCU Run key for UnifiedControlSystem.exe --tray
│   ├── uninstall-startup.ps1     # Removes Run key & legacy Startup folder shortcut
│   └── package-release.ps1       # Builds clean GitHub release zip (excludes secrets/target)
├── server/
│   ├── index.js                  # Express 5 API, static PWA serving, CORS, WebSocket server
│   ├── auth.js                   # Loopback host trust, PIN/QR pairing, token hashing, rate limit
│   ├── configStore.js            # Loads/saves data/config.json atomically with defaults
│   ├── system.js                 # Interface classification, telemetry, power & scene runner
│   ├── apps.js                   # Start Menu app discovery, favorites, running windows, Brave URLs
│   ├── audio.js                  # Daemon IPC bridge to WinControl.exe
│   ├── media.js                  # Daemon IPC bridge to MediaBridge.exe / media-bridge.ps1
│   └── native/                   # WinControl.cs, MediaBridge.cs, media-bridge.ps1, build-native.ps1
├── src/
│   ├── main.tsx / App.tsx        # App entry, Home layout, scene feedback, modals, offline gate
│   ├── api.ts                    # Typed fetch client, dynamic failover base URL, /api/ping probe
│   ├── types.ts                  # Shared TypeScript interfaces
│   ├── index.css                 # Theme tokens, OLED remote styles, Music tab, responsive rules
│   ├── hooks/
│   │   ├── useUnifiedStore.ts    # Live WS sync, endpoint failover, backoff reconnect, input senders
│   │   └── usePwa.ts             # Standalone detection, install prompt, SW update flow
│   ├── services/
│   │   └── connectionManager.ts  # Local-first endpoint merging, mixed-content checks, probing
│   ├── utils/color.ts            # Muted scene palette, battery check, time formatting, haptics
│   └── components/               # DeviceModal (Controls/Music/Apps/System), InlineTrackpad,
│                                 # NowPlayingCard, HomeSheets, DevicesView, SettingsView,
│                                 # SceneBuilderModal, PairModal, PowerConfirm, SetupScreen, etc.
├── data/
│   └── config.example.json       # Sanitized example schema (runtime config.json is gitignored)
├── allow-firewall.ps1            # Creates inbound TCP 3847 firewall rule (Private profile)
├── start.bat                     # Console launcher with winget Node.js check & auto-build
├── start-silent.vbs              # Hidden VBScript launcher for server/index.js
├── stop.bat                      # Stops running node.exe server/index.js processes
├── vite.config.ts                # React plugin, /api & /ws dev proxy, precache-manifest emitter
├── tsconfig.json                 # TypeScript configuration
└── package.json                  # npm scripts and JS dependencies
```

---

## Prerequisites

- **Windows 10 or Windows 11** (64-bit)
- **Node.js 18+ (LTS recommended)** — required to run the server (`winget install --id OpenJS.NodeJS.LTS --exact --accept-source-agreements --accept-package-agreements` or [nodejs.org](https://nodejs.org/)).
- **Microsoft Edge WebView2 Runtime** — pre-installed on Windows 11 and most updated Windows 10 PCs (the Rust desktop app detects if it is missing and offers Microsoft's Evergreen installer or browser fallback).
- **Built-in `.NET Framework 4.x` (`csc.exe`)** — included with Windows; used if native helpers need to be compiled.
- **Same local network** (Wi-Fi, laptop Mobile Hotspot, or Bluetooth/USB tethering) for phone/tablet control.

---

## Installation

1. Download **`Unified-Control-System-win64.zip`** from the repository's **Releases** page.
2. Extract it to a permanent folder (e.g., `C:\Apps\Unified-Control-System`).
3. Keep `UnifiedControlSystem.exe` inside that extracted folder (next to `server/` and `dist/`) and double-click it:
   - If Node.js is missing, it prompts to install **Node.js LTS** automatically via `winget`.
   - On first run, it runs `npm install` (and builds any missing web/native artifacts), registers itself to start silently in the system tray on Windows login, starts the backend on port `3847`, and opens the Control Center window straight to `http://127.0.0.1:3847`.

---

## How to Use

### Running in Production

- **Desktop Control Center (recommended):** Double-click **`UnifiedControlSystem.exe`**.
  - Opens directly on `http://127.0.0.1:3847` with **no pairing PIN prompt**.
  - Top bar provides **Server Running** indicator, clickable **Phone URL** (copies to clipboard), **Startup: On/Off**, **Browser**, **Restart**, **Stop Server**, and **Tray**.
  - Closing the window (`X`) or clicking **Tray** unloads WebView2 while keeping the server alive.
  - Selecting **`Quit App (Keep Server On)`** in the system tray exits the tray app while leaving the server running. The server only stops via **Stop Server** or `stop.bat`.
- **CLI / Console launcher:**
  ```powershell
  .\start.bat        # checks Node.js, installs/builds if missing, registers startup, runs server
  # or directly:
  npm start          # runs node server/index.js
  ```
- **Silent background server (no desktop window):** Double-click `start-silent.vbs`.
- **Stop the server:** Click **Stop Server** in the desktop app / tray menu, or run **`stop.bat`**.

### Running in Development

Run the backend and Vite dev server in two terminals:

```powershell
# Terminal 1 — Express & WebSocket server (auto-restarts on changes)
npm run dev:server

# Terminal 2 — Vite dev server on http://localhost:5173 (proxies /api and /ws to 127.0.0.1:3847)
npm run dev:web
```

### First-Time Setup & Pairing a Phone

1. On first launch on the laptop, complete the one-time setup splash (owner name, room name, auto-detected laptop hostname, and primary companion device).
2. Click the **QR code** icon in the top-right corner of **Home** (or open `http://localhost:3847` on your laptop).
3. Scan the QR code with your phone camera, or open `http://<your-laptop-ip>:3847` and enter the 6-digit PIN printed in the server log (`data/server.log`).
4. *(Optional)* Install as a Home Screen app:
   - **iPhone / iPad (Safari):** **Share → Add to Home Screen → Add**
   - **Android (Chrome):** **Menu → Install app**
5. **Using over Windows Mobile Hotspot:** Turn on **Settings → Network & internet → Mobile hotspot**, connect your phone to it, and open the **Hotspot / Tether** address shown in **Settings → Connection & Fallback** (typically `http://192.168.137.1:3847`).
6. **Using over Bluetooth Tethering:** Pair your phone with Windows via **Bluetooth Personal Area Network / Bluetooth Tethering**; the app detects the `Bluetooth Network Connection` adapter automatically under **Settings → Connection & Fallback**. *(Web Bluetooth is not supported in iOS Safari.)*

### API & WebSocket Quick Reference

All `/api/*` endpoints except `/api/ping`, `/api/session`, and `/api/pair` require host loopback access (`127.0.0.1` / `::1`) or `Authorization: Bearer <token>` / `X-UCS-Token: <token>`.

```bash
# Public health probe (used by local-first Wi-Fi / hotspot failover)
curl http://127.0.0.1:3847/api/ping
# -> {"ok":true,"hostname":"YOUR-PC","port":3847,"ts":1766390000000}

# Public session check
curl http://127.0.0.1:3847/api/session

# Pair a remote device with the 6-digit PIN
curl -X POST http://192.168.1.10:3847/api/pair \
  -H "Content-Type: application/json" \
  -d '{"pin":"123456","deviceName":"My iPhone","deviceType":"iphone","deviceId":"dev-abc123"}'

# Control media / volume / brightness / power (authenticated)
curl -X POST http://127.0.0.1:3847/api/devices/laptop/media/toggle -H "Authorization: Bearer <token>"
curl -X POST http://127.0.0.1:3847/api/devices/laptop/volume -H "Authorization: Bearer <token>" -H "Content-Type: application/json" -d '{"level":45}'
curl -X POST http://127.0.0.1:3847/api/devices/laptop/brightness -H "Authorization: Bearer <token>" -H "Content-Type: application/json" -d '{"level":60}'
curl -X POST http://127.0.0.1:3847/api/devices/laptop/power/lock -H "Authorization: Bearer <token>"
```

Other endpoint groups in `server/index.js`:
- **State & pairing:** `GET /api/state`, `GET /api/endpoints`, `GET /api/pairing`, `POST /api/pairing/rotate`, `GET /api/clients`, `DELETE /api/clients/:id`, `POST /api/setup`, `PATCH /api/settings`
- **Media, audio & power:** `GET /api/devices/laptop/media`, `POST /api/devices/laptop/media/:action`, `POST /api/devices/laptop/volume`, `POST /api/devices/laptop/mute`, `POST /api/devices/laptop/brightness`, `POST /api/devices/laptop/power/:action` (`lock`, `displayoff`, `sleep`, `hibernate`, `restart`, `shutdown`, `abort`), `POST /api/devices/laptop/open-url`
- **Apps, windows & desktops:** `GET /api/devices/laptop/apps` (`?all=1`), `GET /api/devices/laptop/apps/search?q=...`, `GET /api/devices/laptop/running`, `POST /api/devices/laptop/apps/launch`, `POST /api/devices/laptop/apps/favorite`, `POST /api/devices/laptop/apps/custom`, `DELETE /api/devices/laptop/apps/custom/:id`, `POST /api/devices/laptop/apps/close-all`, `POST /api/devices/laptop/running/:hwnd/focus`, `POST /api/devices/laptop/running/:hwnd/close`, `GET /api/devices/laptop/desktops`, `POST /api/devices/laptop/desktops/switch`, `POST /api/devices/laptop/desktops/show`
- **Scenes, companions & handoff:** `POST /api/scenes`, `PUT /api/scenes/:id`, `DELETE /api/scenes/:id`, `POST /api/scenes/:id/run`, `PATCH /api/companions/:id`, `POST /api/companions/:id/webhook`, `POST /api/handoff`
- **WebSocket:** `ws://<host>:3847/ws?token=<token>&deviceId=<id>&name=<name>&type=<type>`
  - Client → Server message types: `presence`, `mouse` (`move`, `click`, `down`, `up`, `scroll`), `keyboard` (`text`, `key`)
  - Server → Client message types: `state`, `media`, `revoked`, `handoff`

---

## Configuration

- **`data/config.json`** (auto-created on first run, gitignored; see `data/config.example.json`):
  - `setupComplete`, `homeName`, `theme` (`midnight` | `twilight` | `aurora` | `dusk` | `morning`), `port` (default `3847`; also reads `PORT` env var when creating a fresh `data/config.json`), `relayUrl` (optional `http://` or `https://` origin, default `""`), `shutdownDelaySec` (clamped `5–120`, default `15`), `instantLock` (boolean), `laptopDevice`, `companionDevices`, `pairedClients`, `favoriteAppIds`, `customApps`, `scenes`, and `pairingSecret`.
- **Auto-Start on Windows Login:**
  - Enabled by default on first run of `UnifiedControlSystem.exe` via `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\UnifiedControlSystem` (`"<path>\UnifiedControlSystem.exe" --tray`).
  - Toggle in the desktop app top bar / system tray, or via scripts:
    ```powershell
    powershell -ExecutionPolicy Bypass -File scripts\uninstall-startup.ps1
    powershell -ExecutionPolicy Bypass -File scripts\install-startup.ps1
    ```
- **Desktop App Data:** Stored in `%LOCALAPPDATA%\UnifiedControlSystem\` (`prefs.json` and `WebView2/` user data).
- **Service Worker Releases:** Bump `SW_VERSION` in `public/sw.js` (currently `'2.3.5'`) and run `npm run build:web` so installed PWAs prompt with `Update available`.
- **Security Note for Remote Relays:** `server/auth.js` auto-trusts requests from `127.0.0.1` / `::1`. Before exposing the server through a local reverse proxy/tunnel (such as `cloudflared` or `tailscale serve`), update `isLocalRequest` / proxy header handling so proxied external traffic is not treated as the local host.

---

## Troubleshooting

1. **Phone cannot reach `http://<laptop-ip>:3847` (times out)**
   - Make sure phone and laptop are on the same network, then run `allow-firewall.ps1` once in **Administrator PowerShell** to open inbound TCP port `3847` on the **Private** profile.
   - If using **Windows Mobile Hotspot** (often marked **Public** by Windows), allow only the hotspot subnet:
     ```powershell
     New-NetFirewallRule -DisplayName "Unified Control System (Hotspot TCP 3847)" -Direction Inbound -Protocol TCP -LocalPort 3847 -RemoteAddress 192.168.137.0/24 -Action Allow
     ```

2. **Port `3847` is already in use or server fails to start**
   - Run `stop.bat` to stop any lingering `node.exe server/index.js` process, and inspect `data/server.log` for errors.
   - To run on another port, edit `"port"` in `data/config.json` (or set `$env:PORT` before creating a fresh `data/config.json`) and restart the server.

3. **Service worker / offline mode is disabled on iPhone over LAN**
   - Modern browsers restrict Service Workers to secure contexts (`https://` or `localhost`). Over plain `http://<lan-ip>:3847`, the app, Home Screen icon, and standalone mode still work normally, while offline app-shell caching automatically disables itself without errors.

4. **401 Pairing Required / `Too many attempts` on phone**
   - Check the active 6-digit PIN in `data/server.log` or tap the **QR** icon on the laptop (`http://127.0.0.1:3847`) to scan a fresh one-time link. Five wrong PIN attempts trigger a 30-second rate limit (`429`).
   - If a laptop browser tab somehow asks for a PIN, make sure it is opened on `http://127.0.0.1:3847` or `http://localhost:3847` (not the LAN IP), or click **Reset to Auto** under **Settings → Connection & Fallback**.

---

## License & Contributing

Licensed under the [MIT License](LICENSE) (`Copyright (c) 2026 Unified Control System Contributors`).

To contribute:
1. Fork the repository and create a feature branch.
2. Keep `data/config.json`, `data/server.log`, `.env`, `dist/`, `node_modules/`, and compiled binaries out of commits (already covered by `.gitignore`).
3. Verify frontend changes with `npx tsc --noEmit && npm run build:web` (and `cargo build --release` inside `desktop-launcher/` if modifying the Rust launcher).
4. Open a pull request describing what changed and how you tested it.
