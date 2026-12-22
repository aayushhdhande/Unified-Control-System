# Unified Control System

A lightweight, Apple Home-inspired local web control center for Windows 10/11 laptops — control your laptop from your iPhone, iPad, Android phone, or browser over your local Wi-Fi with zero cloud accounts and minimal RAM usage.

## Features

- **Apple Home-Style UI**: Translucent dark (default) and light themes, compact scene capsules, equal accessory tiles, native iOS-style bottom sheets, safe-area support, and zero external CDNs or fonts.
- **Integrated Remote & Trackpad**: Default-open high-sensitivity Trackpad (1-finger move, tap click, double-tap drag, 2-finger scroll/right-click), collapsible **Type to Laptop** keyboard with quick keys, flat media bar (`-10s`, Previous, Play/Pause, Next, `+10s`), single-line **Mute / − / % / +** volume bar, **Desktop** / **Apps** buttons, and compact **Spaces** (virtual desktop) switcher.
- **System Controls**: Full **Volume** and **Display Brightness** sliders with presets, live battery telemetry, **Screen Off**, **Sleep**, **Hibernate**, **Restart**, and **Shutdown** (with safety countdown and Cancel), plus **Open Link in Brave**.
- **App Deck & Open Windows**: Searches all Windows Start Menu apps, pins **Favorites**, lists live open windows (Focus / Close & End Task), and includes **Close All Open Apps** (with background tray cleanup).
- **Scenes / Automations**: One-tap routines including **Lock Desk**, **Good Night** (full-screen shutdown splash with Cancel), **Standby Mode**, and an iPhone Shortcuts-style **Scene Builder**.
- **First-Time Setup Splash**: Automatically detects your Windows laptop hostname (`os.hostname()`) and asks once for your name, room name, laptop name, and primary device.
- **Installable PWA**: Custom PNG icons, maskable icon, iOS splash screens, safe-area standalone mode, offline shell with auto-reconnect, and non-blocking `Update available` prompt.
- **Local Pairing Security**: `localhost` auto-trusts as host; LAN phones/tablets pair with a one-time QR code or 6-digit PIN and revocable device tokens stored locally in `data/config.json`.

---

## Requirements

- **Windows 10 or Windows 11** (64-bit)
- **Node.js 18 or newer (LTS recommended)** — install via PowerShell/CMD:
  ```powershell
  winget install --id OpenJS.NodeJS.LTS --exact --accept-source-agreements --accept-package-agreements
  ```
  *(Or download manually from [https://nodejs.org/](https://nodejs.org/). If missing, both **`UnifiedControlSystem.exe`** and **`start.bat`** will offer to run this command automatically on first launch.)*
- Phone/iPad on the **same Wi-Fi network**

*(No Visual Studio or .NET SDK needed — the native helpers `WinControl.exe` and `MediaBridge.exe` compile with Windows' built-in `.NET Framework 4.x csc.exe`.)*

---

## How to Download & Run

### Option 1: Download the Release Zip (Recommended)

1. Go to the **Releases** page on GitHub and download **`Unified-Control-System-win64.zip`**.
2. Extract the zip to a permanent folder (e.g., `C:\Apps\Unified-Control-System`).
3. Keep **`UnifiedControlSystem.exe`** inside the extracted folder (it is a lightweight launcher that runs `server/`, `dist/`, and the native helpers) and double-click it.
   - If Node.js is missing, it prompts to install **Node.js LTS** automatically via `winget`.
   - On the first run, it installs npm dependencies once (and builds anything missing), registers itself to **start silently on Windows login by default**, and launches the server in the background with no Command Prompt window.
   - Your browser opens automatically to `http://localhost:3847` showing the **first-time setup splash screen** (your laptop's hostname is auto-filled).
4. Enter your name, room name, laptop name, and primary device, then click **Get Started**.

### Option 2: Clone with Git

```bash
git clone https://github.com/aayushhdhande/Unified-Control-System.git
cd Unified-Control-System
```

Then double-click **`start.bat`** (or run manually):

```bash
npm install
npm run build
npm start
```

Open `http://localhost:3847` in your browser to complete the first-time setup.

---

## Pair Your Phone or iPad

1. Open `http://localhost:3847` on your laptop and tap the **QR code** icon in the top-right corner.
2. Scan the QR code with your phone camera (or open the shown `http://<your-laptop-ip>:3847` address and enter the 6-digit PIN).
3. *(Optional)* Add to Home Screen for a full-screen app experience:
   - **iPhone / iPad (Safari):** **Share → Add to Home Screen → Add**
   - **Android (Chrome):** **Menu → Install app**

> **Two quick notes for new PCs:**
> 1. **Node.js 18+ LTS is required.** If it isn't installed yet, run `winget install --id OpenJS.NodeJS.LTS --exact --accept-source-agreements --accept-package-agreements` (or let `UnifiedControlSystem.exe` / `start.bat` install it for you on first launch, or grab it from [https://nodejs.org/](https://nodejs.org/)).
> 2. **Windows Firewall:** If your phone cannot reach `http://<your-laptop-ip>:3847`, right-click **`allow-firewall.ps1`** → **Run with PowerShell** (or run it in an Administrator PowerShell window) once to allow inbound TCP port `3847` on your **Private** Wi-Fi profile.

---

## Starts Automatically on Windows Login (Default)

Both **`UnifiedControlSystem.exe`** and **`start.bat`** automatically add a silent Windows Startup shortcut on first launch so the server runs in the background every time you sign in (no Command Prompt window).

- **Disable / remove auto-start:**
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts\uninstall-startup.ps1
  ```
  *(Or disable **Unified Control System** in **Task Manager → Startup apps**.)*
- **Re-enable auto-start:**
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts\install-startup.ps1
  ```
- **Stop the background server manually:** double-click **`stop.bat`**.

---

## Build a New GitHub Release Zip

To generate a clean, privacy-safe `release/Unified-Control-System-win64.zip` (automatically excludes `data/config.json`, `data/server.log`, `node_modules/`, and personal state):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\package-release.ps1
```

---

## Project Structure

```text
├── launcher/                 # Native Windows silent launcher source (.cs)
├── public/                   # Manifest, service worker, icons, iOS splash PNGs
├── scripts/                  # Asset generator, EXE builder, startup & release scripts
├── server/                   # Express + WebSocket backend & native Windows C# helpers
│   └── native/               # WinControl.cs & MediaBridge.cs (compiled via csc.exe)
├── src/                      # React 19 + TypeScript + Vite frontend
│   ├── components/           # Home, Remote, Trackpad, Sheets, Settings, SetupScreen
│   ├── hooks/                # Live WebSocket store & PWA update/install hook
│   └── utils/                # Color palette, time formatting, helpers
├── data/
│   └── config.example.json   # Clean sample config (your local config.json is gitignored)
├── start.bat                 # Console launcher & first-run builder
├── start-silent.vbs          # Hidden background launcher (used by Windows Startup)
├── stop.bat                  # Stops the background Node.js server
└── allow-firewall.ps1        # Optional Windows Private Wi-Fi firewall rule for port 3847
```

---

## Privacy, PWA Updates & HTTPS Note

- **Personal data stays local:** `data/config.json` (your room name, paired phone tokens, pairing secret, custom scenes, and favorites) and `data/server.log` are listed in `.gitignore` and never included in release zips.
- **PWA updates:** Bump `SW_VERSION` in `public/sw.js`, run `npm run build:web`, and connected `localhost`/HTTPS clients see a non-blocking **Update available** bar (`Later` / `Reload`).
- **HTTPS note for iPhone LAN:** Over plain `http://<laptop-ip>:3847`, standalone launch, icons, splash screens, safe areas, and all live controls work normally, while service worker offline caching requires HTTPS (e.g., **Tailscale Serve**, **mkcert** + Caddy, or a custom domain reverse proxy).

## License

[MIT](LICENSE)
