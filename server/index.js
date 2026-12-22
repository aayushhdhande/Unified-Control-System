import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer } from 'ws';
import { configStore } from './configStore.js';
import { authManager } from './auth.js';
import { winControl } from './audio.js';
import { mediaService } from './media.js';
import { appsService } from './apps.js';
import { systemService } from './system.js';

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

app.use(express.json({ limit: '1mb' }));

function isTrustedCorsOrigin(origin) {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    if (host.endsWith('.local')) return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    const savedRelay = String(configStore.get().relayUrl || '').trim();
    if (savedRelay) {
      try {
        if (new URL(savedRelay).origin === parsed.origin) return true;
      } catch {
        // Ignore invalid relay URL
      }
    }
  } catch {
    return false;
  }
  return false;
}

// Never cache API responses & allow safe LAN/relay CORS failover probes
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  const origin = req.headers.origin;
  if (origin && (req.path === '/ping' || isTrustedCorsOrigin(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-UCS-Token');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

// Ultra-lightweight endpoint probe used by local-first Wi-Fi / Bluetooth tether failover
app.get('/api/ping', (_req, res) => {
  res.json({
    ok: true,
    hostname: os.hostname() || 'Windows Laptop',
    port: configStore.get().port,
    ts: Date.now(),
  });
});

// Track live connected WebSocket clients (phones, tablets, laptop browser)
const liveSockets = new Map(); // ws -> { clientId, deviceName, deviceType, isHost, battery, connectedAt }

function getPublicConfig() {
  const cfg = configStore.get();
  return {
    setupComplete: Boolean(cfg.setupComplete),
    detectedHostname: os.hostname() || 'Windows Laptop',
    homeName: cfg.homeName,
    theme: cfg.theme,
    shutdownDelaySec: cfg.shutdownDelaySec,
    instantLock: cfg.instantLock,
    laptopDevice: cfg.laptopDevice,
    companionDevices: cfg.companionDevices,
    favoriteAppIds: cfg.favoriteAppIds,
    scenes: cfg.scenes,
    lanUrl: systemService.getPrimaryLanUrl(cfg.port),
    lanAddresses: systemService.getLanAddresses(),
    relayUrl: cfg.relayUrl || '',
    endpoints: systemService.getConnectionEndpoints(cfg.port, cfg.relayUrl),
    port: cfg.port,
  };
}

function getPresenceList() {
  const byId = new Map();
  for (const meta of liveSockets.values()) {
    const id = meta.clientId || (meta.isHost ? 'host-browser' : 'guest');
    byId.set(id, {
      id,
      name: meta.deviceName || (meta.isHost ? 'Laptop Browser' : 'Paired Device'),
      type: meta.deviceType || (meta.isHost ? 'laptop' : 'phone'),
      isHost: meta.isHost,
      battery: meta.battery || null,
      connectedAt: meta.connectedAt,
      online: true,
    });
  }
  return Array.from(byId.values());
}

async function buildFullState(includeArt = false) {
  const [telemetry, media] = await Promise.all([
    systemService.getTelemetry(),
    mediaService.getSnapshot(includeArt),
  ]);
  return {
    config: getPublicConfig(),
    telemetry,
    media,
    presence: getPresenceList(),
    pairedClients: authManager.listClients(),
    timestamp: Date.now(),
  };
}

function broadcast(event) {
  const payload = JSON.stringify(event);
  for (const ws of liveSockets.keys()) {
    if (ws.readyState === 1) {
      ws.send(payload);
    }
  }
}

async function broadcastState(includeArt = false) {
  if (liveSockets.size === 0) return;
  const state = await buildFullState(includeArt);
  broadcast({ type: 'state', payload: state });
}

// Public session check (lets UI know whether to show the pairing gate)
app.get('/api/session', (req, res) => {
  const auth = authManager.verifyAuth(req);
  const cfg = configStore.get();
  res.json({
    authenticated: auth.ok,
    isHost: auth.isHost,
    client: auth.client ? authManager.sanitizeClient(auth.client) : null,
    setupComplete: Boolean(cfg.setupComplete),
    detectedHostname: os.hostname() || 'Windows Laptop',
    homeName: cfg.homeName,
    theme: cfg.theme,
    laptopName: cfg.laptopDevice.name,
  });
});

app.post('/api/pair', (req, res) => {
  const ip = req.socket?.remoteAddress || 'unknown';
  const result = authManager.pairWithPinOrToken({
    pin: req.body?.pin,
    pairToken: req.body?.pairToken,
    deviceName: req.body?.deviceName,
    deviceType: req.body?.deviceType,
    deviceId: req.body?.deviceId,
    ip,
  });
  if (!result.ok) {
    return res.status(result.status || 401).json({ ok: false, error: result.error });
  }
  broadcastState(false);
  return res.json(result);
});

// Require auth for all other API routes and forbid caching of live state/control calls
function requireAuth(req, res, next) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  const auth = authManager.verifyAuth(req);
  if (!auth.ok) {
    return res.status(401).json({ ok: false, error: 'Pairing required. Enter the 6-digit PIN from your laptop.' });
  }
  req.auth = auth;
  next();
}

app.use('/api', requireAuth);

app.get('/api/state', async (_req, res) => {
  const state = await buildFullState(true);
  res.json({ ok: true, state });
});

app.get('/api/endpoints', (_req, res) => {
  const cfg = configStore.get();
  res.json({
    ok: true,
    hostname: os.hostname() || 'Windows Laptop',
    port: cfg.port,
    relayUrl: cfg.relayUrl || '',
    endpoints: systemService.getConnectionEndpoints(cfg.port, cfg.relayUrl),
  });
});

// Host pairing QR / PIN management
app.get('/api/pairing', async (req, res) => {
  if (!req.auth.isHost) {
    return res.status(403).json({ ok: false, error: 'Open this app directly on your laptop to view the pairing QR code and PIN.' });
  }
  const lanUrl = systemService.getPrimaryLanUrl(configStore.get().port);
  const bundle = await authManager.getPairingBundle(lanUrl);
  res.json({ ok: true, ...bundle });
});

app.post('/api/pairing/rotate', async (req, res) => {
  if (!req.auth.isHost) {
    return res.status(403).json({ ok: false, error: 'Only the host laptop can rotate the pairing code.' });
  }
  authManager.rotatePairingCode();
  const lanUrl = systemService.getPrimaryLanUrl(configStore.get().port);
  const bundle = await authManager.getPairingBundle(lanUrl);
  res.json({ ok: true, ...bundle });
});

app.get('/api/clients', (_req, res) => {
  res.json({ ok: true, clients: authManager.listClients(), presence: getPresenceList() });
});

app.delete('/api/clients/:id', (req, res) => {
  const removed = authManager.revokeClient(req.params.id);
  if (!removed) {
    return res.status(404).json({ ok: false, error: 'Paired device not found.' });
  }
  for (const [ws, meta] of liveSockets.entries()) {
    if (meta.clientId === req.params.id) {
      ws.send(JSON.stringify({ type: 'revoked' }));
      ws.close(4003, 'Device revoked');
      liveSockets.delete(ws);
    }
  }
  broadcastState(false);
  res.json({ ok: true });
});

// First-time onboarding setup (runs once on fresh installs)
app.post('/api/setup', (req, res) => {
  if (!req.auth.isHost) {
    return res.status(403).json({ ok: false, error: 'Complete initial setup directly on your laptop.' });
  }
  const cfg = configStore.get();
  const ownerName = String(req.body?.ownerName || '').trim().slice(0, 32);
  const roomInput = String(req.body?.roomName || '').trim().slice(0, 48);
  const laptopInput = String(req.body?.laptopName || '').trim().slice(0, 48);
  const companionType = ['iphone', 'ipad', 'android'].includes(req.body?.companionType)
    ? req.body.companionType
    : 'iphone';
  const companionLabel = String(req.body?.companionName || '').trim().slice(0, 36);

  const defaultRoom = ownerName ? `${ownerName}'s Room` : 'My Room';
  const finalRoom = roomInput || defaultRoom;
  const finalLaptop = laptopInput || os.hostname() || 'Windows Laptop';

  const typeMeta = {
    iphone: {
      name: 'iPhone',
      platform: 'iOS',
      webhookLabel: 'iOS Shortcut Webhook',
      notes: 'Open the web app in Safari and tap Share -> Add to Home Screen for instant control and live presence.',
    },
    ipad: {
      name: 'iPad',
      platform: 'iPadOS',
      webhookLabel: 'iPadOS Shortcut Webhook',
      notes: 'Open the web app in Safari and tap Share -> Add to Home Screen for instant control and live presence.',
    },
    android: {
      name: 'Android Phone',
      platform: 'Android',
      webhookLabel: 'Tasker / MacroDroid Webhook',
      notes: 'Open the web app in Chrome and tap Menu -> Install app for instant control and live presence.',
    },
  }[companionType];

  const existingCompanion = Array.isArray(cfg.companionDevices) ? cfg.companionDevices[0] : null;
  const nextCompanion = {
    id: existingCompanion?.id || `companion-${companionType}`,
    name: companionLabel || typeMeta.name,
    type: companionType,
    room: 'Mobile Devices',
    platform: typeMeta.platform,
    optional: false,
    statusLabel: 'Web Companion',
    webhookUrl: existingCompanion?.webhookUrl || '',
    webhookLabel: typeMeta.webhookLabel,
    notes: typeMeta.notes,
  };

  configStore.patch({
    setupComplete: true,
    homeName: finalRoom,
    laptopDevice: { ...cfg.laptopDevice, name: finalLaptop },
    companionDevices: [nextCompanion],
  });
  broadcastState(false);
  res.json({ ok: true, config: getPublicConfig() });
});

// Config updates (home name, theme, shutdown delay, companion devices)
app.patch('/api/settings', (req, res) => {
  const cfg = configStore.get();
  const patch = {};
  if (typeof req.body?.homeName === 'string' && req.body.homeName.trim()) {
    patch.homeName = req.body.homeName.trim().slice(0, 48);
  }
  if (['twilight', 'aurora', 'dusk', 'midnight', 'morning'].includes(req.body?.theme)) {
    patch.theme = req.body.theme;
  }
  if (Number.isFinite(Number(req.body?.shutdownDelaySec))) {
    patch.shutdownDelaySec = Math.max(5, Math.min(120, Math.round(Number(req.body.shutdownDelaySec))));
  }
  if (typeof req.body?.instantLock === 'boolean') {
    patch.instantLock = req.body.instantLock;
  }
  if (typeof req.body?.laptopName === 'string' && req.body.laptopName.trim()) {
    patch.laptopDevice = { ...cfg.laptopDevice, name: req.body.laptopName.trim().slice(0, 48) };
  }
  if (typeof req.body?.relayUrl === 'string') {
    const trimmed = req.body.relayUrl.trim();
    if (!trimmed) {
      patch.relayUrl = '';
    } else {
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return res.status(400).json({ ok: false, error: 'Relay URL must start with http:// or https://' });
        }
        patch.relayUrl = parsed.origin;
      } catch {
        return res.status(400).json({ ok: false, error: 'Enter a valid relay URL (e.g., https://my-laptop.ts.net).' });
      }
    }
  }
  if (Object.keys(patch).length > 0) {
    configStore.patch(patch);
    broadcastState(false);
  }
  res.json({ ok: true, config: getPublicConfig() });
});

// Media controls
app.get('/api/devices/laptop/media', async (_req, res) => {
  const media = await mediaService.getSnapshot(true);
  res.json({ ok: true, media });
});

app.post('/api/devices/laptop/media/:action', async (req, res) => {
  const result = await mediaService.control(req.params.action, req.body?.positionSec);
  broadcast({ type: 'media', payload: result.media });
  setTimeout(() => broadcastState(true), 400);
  res.json(result);
});

// Audio & brightness
app.post('/api/devices/laptop/volume', async (req, res) => {
  const result = await winControl.setVolume(req.body?.level);
  broadcastState(false);
  res.json(result);
});

app.post('/api/devices/laptop/mute', async (req, res) => {
  const result = await winControl.setMute(req.body?.mode ?? 'toggle');
  broadcastState(false);
  res.json(result);
});

app.post('/api/devices/laptop/brightness', async (req, res) => {
  const result = await winControl.setBrightness(req.body?.level);
  broadcastState(false);
  res.json(result);
});

// Power controls
app.post('/api/devices/laptop/power/:action', async (req, res) => {
  const result = await systemService.executePower(req.params.action, {
    delaySec: req.body?.delaySec,
  });
  broadcastState(false);
  res.status(result.ok ? 200 : 400).json(result);
});

// Open URL on laptop (always in Brave Browser)
app.post('/api/devices/laptop/open-url', (req, res) => {
  const result = appsService.openInBrave(req.body?.url, {
    newWindow: Boolean(req.body?.newWindow),
    fullscreen: Boolean(req.body?.fullscreen),
  });
  res.status(result.ok ? 200 : 400).json(result);
});

// Apps catalog, running windows, launch, favorites, custom apps
app.get('/api/devices/laptop/apps', async (req, res) => {
  const includeAll = req.query.all === '1';
  const [apps, running] = await Promise.all([
    appsService.getCatalog({ includeAll }),
    appsService.getRunningApps(),
  ]);
  res.json({ ok: true, apps, running });
});

app.get('/api/devices/laptop/apps/search', async (req, res) => {
  const q = String(req.query.q || '');
  const force = req.query.refresh === '1';
  const apps = await appsService.searchAllApps(q, force);
  res.json({ ok: true, apps });
});

app.get('/api/devices/laptop/running', async (_req, res) => {
  const running = await appsService.getRunningApps();
  res.json({ ok: true, running });
});

app.post('/api/devices/laptop/apps/launch', async (req, res) => {
  const result = await appsService.launchById(req.body?.appId);
  if (result.ok) {
    setTimeout(() => broadcastState(false), 1200);
  }
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/devices/laptop/apps/favorite', async (req, res) => {
  if (!req.body?.appId) return res.status(400).json({ ok: false, error: 'appId is required.' });
  const result = await appsService.toggleFavorite(req.body.appId);
  if (!result.ok) return res.status(404).json(result);
  broadcastState(false);
  res.json(result);
});

app.post('/api/devices/laptop/apps/custom', (req, res) => {
  const result = appsService.addCustomApp(req.body || {});
  res.status(result.ok ? 201 : 400).json(result);
});

app.delete('/api/devices/laptop/apps/custom/:id', (req, res) => {
  const removed = appsService.removeCustomApp(req.params.id);
  res.json({ ok: removed });
});

app.post('/api/devices/laptop/running/:hwnd/focus', async (req, res) => {
  const result = await appsService.focusProcess(req.params.hwnd);
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/devices/laptop/running/:hwnd/close', async (req, res) => {
  const result = await appsService.closeProcess(req.params.hwnd);
  res.status(result.ok ? 200 : 400).json(result);
});

app.get('/api/devices/laptop/desktops', async (_req, res) => {
  const result = await winControl.getDesktops();
  res.json({
    ok: true,
    count: result?.ok && result.count >= 1 ? result.count : 1,
    current: result?.ok && result.current >= 1 ? result.current : 1,
  });
});

app.post('/api/devices/laptop/desktops/switch', async (req, res) => {
  const index = Number(req.body?.index);
  if (!Number.isInteger(index) || index < 1 || index > 30) {
    return res.status(400).json({ ok: false, error: 'Invalid desktop number.' });
  }
  const result = await winControl.switchDesktop(index);
  broadcastState(false);
  res.status(result?.ok ? 200 : 400).json(result);
});

app.post('/api/devices/laptop/desktops/show', async (_req, res) => {
  const result = await winControl.showDesktop();
  res.status(result?.ok ? 200 : 500).json(result);
});

app.post('/api/devices/laptop/apps/close-all', async (req, res) => {
  const includeTray = req.body?.includeTray !== false;
  const result = await appsService.closeAllApps(includeTray);
  broadcastState(false);
  res.status(result.ok ? 200 : 500).json(result);
});

// Scenes CRUD & execution
app.post('/api/scenes', (req, res) => {
  const result = systemService.createScene(req.body || {});
  if (result.ok) broadcastState(false);
  res.status(result.ok ? 201 : 400).json(result);
});

app.put('/api/scenes/:id', (req, res) => {
  const result = systemService.updateScene(req.params.id, req.body || {});
  if (result.ok) broadcastState(false);
  res.status(result.ok ? 200 : 400).json(result);
});

app.delete('/api/scenes/:id', (req, res) => {
  const removed = systemService.deleteScene(req.params.id);
  if (removed) broadcastState(false);
  res.status(removed ? 200 : 404).json({ ok: removed });
});

app.post('/api/scenes/:id/run', async (req, res) => {
  const result = await systemService.runScene(req.params.id);
  broadcastState(true);
  res.status(result.ok ? 200 : 404).json(result);
});

// Companion devices (iPhone, iPad, Android Phone) + optional webhook bridge
app.patch('/api/companions/:id', (req, res) => {
  const cfg = configStore.get();
  const device = cfg.companionDevices.find((d) => d.id === req.params.id);
  if (!device) return res.status(404).json({ ok: false, error: 'Companion device not found.' });

  if (typeof req.body?.name === 'string' && req.body.name.trim()) {
    device.name = req.body.name.trim().slice(0, 48);
  }
  if (typeof req.body?.room === 'string' && req.body.room.trim()) {
    device.room = req.body.room.trim().slice(0, 36);
  }
  if (typeof req.body?.webhookUrl === 'string') {
    const trimmed = req.body.webhookUrl.trim();
    if (!trimmed) {
      device.webhookUrl = '';
    } else {
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          return res.status(400).json({ ok: false, error: 'Webhook URL must use http:// or https://' });
        }
        device.webhookUrl = parsed.toString();
      } catch {
        return res.status(400).json({ ok: false, error: 'Enter a valid webhook URL.' });
      }
    }
  }
  configStore.save();
  broadcastState(false);
  res.json({ ok: true, device });
});

app.post('/api/companions/:id/webhook', async (req, res) => {
  const cfg = configStore.get();
  const device = cfg.companionDevices.find((d) => d.id === req.params.id);
  if (!device) return res.status(404).json({ ok: false, error: 'Companion device not found.' });
  if (!device.webhookUrl) {
    return res.status(400).json({ ok: false, error: `No ${device.webhookLabel || 'webhook'} URL configured yet.` });
  }
  try {
    const response = await fetch(device.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'unified-control-system',
        device: device.name,
        action: String(req.body?.action || 'ping'),
        payload: req.body?.payload ?? null,
        timestamp: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(6000),
    });
    res.json({ ok: response.ok, status: response.status });
  } catch (err) {
    res.status(502).json({ ok: false, error: `Webhook call failed: ${err.message}` });
  }
});

// Cross-device handoff (ping/chime, send URL, send clipboard text)
app.post('/api/handoff', (req, res) => {
  const { targetType, targetId, kind, text, url, fromName } = req.body || {};
  if (!['ping', 'url', 'note'].includes(kind)) {
    return res.status(400).json({ ok: false, error: 'Unsupported handoff kind.' });
  }
  if (kind === 'url') {
    const validated = appsService.validateCustomTarget(url, 'url');
    if (!validated.ok) return res.status(400).json(validated);
  }
  const event = {
    type: 'handoff',
    payload: {
      id: `ho-${Date.now()}`,
      targetType: targetType || 'all',
      targetId: targetId || '',
      kind,
      text: String(text || '').slice(0, 1200),
      url: kind === 'url' ? String(url || '').trim() : '',
      fromName: String(fromName || req.auth.client?.name || 'Laptop Host').slice(0, 48),
      timestamp: Date.now(),
    },
  };
  broadcast(event);
  res.json({ ok: true, deliveredTo: liveSockets.size });
});

// Serve built frontend with proper PWA MIME types & cache headers
const DIST_DIR = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(
    express.static(DIST_DIR, {
      index: 'index.html',
      setHeaders(res, filePath) {
        const lower = filePath.toLowerCase();
        const normalized = filePath.replace(/\\/g, '/');

        if (lower.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
        } else if (lower.endsWith('/sw.js') || lower.endsWith('\\sw.js')) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          res.setHeader('Service-Worker-Allowed', '/');
        } else if (lower.endsWith('precache-manifest.json')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        } else if (lower.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        } else if (/\/assets\/.+-[a-zA-Z0-9_-]{6,}\.(js|css|woff2?)$/i.test(normalized)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (/\.(png|ico|svg|jpg|jpeg|webp)$/i.test(lower)) {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        }
      },
    })
  );
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// WebSocket upgrade with auth verification
server.on('upgrade', (req, socket, head) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (reqUrl.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const token = reqUrl.searchParams.get('token') || '';
  const auth = authManager.verifyTokenString(token, req.socket?.remoteAddress || '');
  if (!auth.ok) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, auth, reqUrl);
  });
});

wss.on('connection', (ws, _req, auth, reqUrl) => {
  const meta = {
    clientId: auth.client?.id || (auth.isHost ? 'host-browser' : reqUrl.searchParams.get('deviceId') || 'device'),
    deviceName: reqUrl.searchParams.get('name') || auth.client?.name || (auth.isHost ? 'Laptop Console' : 'Device'),
    deviceType: reqUrl.searchParams.get('type') || auth.client?.type || (auth.isHost ? 'laptop' : 'phone'),
    isHost: auth.isHost,
    battery: null,
    connectedAt: new Date().toISOString(),
  };
  liveSockets.set(ws, meta);

  buildFullState(true).then((state) => {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'state', payload: state }));
    }
  });
  broadcastState(false);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'presence') {
        if (typeof msg.name === 'string' && msg.name.trim()) meta.deviceName = msg.name.trim().slice(0, 48);
        if (typeof msg.deviceType === 'string') meta.deviceType = msg.deviceType;
        if (msg.battery && typeof msg.battery === 'object') {
          meta.battery = {
            percent: Number.isFinite(Number(msg.battery.percent)) ? Math.round(Number(msg.battery.percent)) : null,
            charging: Boolean(msg.battery.charging),
          };
        }
        broadcastState(false);
      } else if (msg.type === 'mouse') {
        const action = String(msg.action || '');
        if (action === 'move') {
          winControl.mouseMove(msg.dx, msg.dy);
        } else if (action === 'click' || action === 'down' || action === 'up') {
          winControl.mouseButton(action, msg.button);
        } else if (action === 'scroll') {
          winControl.mouseScroll(msg.dy);
        }
      } else if (msg.type === 'keyboard') {
        const action = String(msg.action || '');
        if (action === 'text') {
          winControl.typeText(msg.text);
        } else if (action === 'key') {
          winControl.sendSpecialKey(msg.key);
        }
      }
    } catch {
      // Ignore malformed client frames
    }
  });

  ws.on('close', () => {
    liveSockets.delete(ws);
    broadcastState(false);
  });
});

// Periodically push live telemetry & media state only while clients are connected
let tickCount = 0;
const syncInterval = setInterval(() => {
  if (liveSockets.size === 0) return;
  tickCount += 1;
  broadcastState(tickCount % 2 === 0);
}, 4000);
if (syncInterval.unref) syncInterval.unref();

const PORT = configStore.get().port;
server.listen(PORT, '0.0.0.0', () => {
  winControl.start();
  mediaService.start();

  const lanUrl = systemService.getPrimaryLanUrl(PORT);
  console.log('\n======================================================');
  console.log('  Unified Control System is LIVE');
  console.log('======================================================');
  console.log(`  Laptop (Local):  http://localhost:${PORT}`);
  console.log(`  Phone / iPad:    ${lanUrl}`);
  console.log(`  Pairing PIN:     ${authManager.pin}`);
  console.log('------------------------------------------------------');
  console.log('  Tip: Open http://localhost:' + PORT + ' on your laptop');
  console.log('       and tap the QR icon to pair your phone instantly.');
  console.log('======================================================\n');
});

function shutdownGracefully() {
  clearInterval(syncInterval);
  winControl.stop();
  mediaService.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
}

process.on('SIGINT', shutdownGracefully);
process.on('SIGTERM', shutdownGracefully);
