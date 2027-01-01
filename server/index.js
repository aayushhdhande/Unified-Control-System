import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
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
import { updaterService } from './updater.js';
import { sanitizeUploadFilename, validateSafeWebhookUrl } from './security.js';

const app = express();
const initialCfg = configStore.get();
let usingTls = false;

function createServerInstance() {
  const certPath = String(initialCfg.tlsCertPath || '').trim();
  const keyPath = String(initialCfg.tlsKeyPath || '').trim();
  if (certPath && keyPath && fs.existsSync(certPath) && fs.existsSync(keyPath)) {
    try {
      const cert = fs.readFileSync(certPath);
      const key = fs.readFileSync(keyPath);
      usingTls = true;
      return https.createServer({ cert, key }, app);
    } catch (err) {
      console.warn('[TLS] Failed to load certificate/key, falling back to HTTP:', err.message);
    }
  }
  return http.createServer(app);
}

const server = createServerInstance();
const wss = new WebSocketServer({ noServer: true });
const UPLOAD_DIR = path.join(os.homedir(), 'Downloads', 'UnifiedControlSystem');
const OUTBOX_DIR = path.join(os.tmpdir(), 'ucs-outbox');
const MAX_UPLOAD_BYTES = 250 * 1024 * 1024; // 250 MB
const OUTBOX_TTL_MS = 30 * 60 * 1000; // 30 minutes
const outgoingFiles = new Map(); // id -> { id, filename, filePath, size, mime, key, targetIds, fromName, deleteOnFinish, expiresAt }

function cleanupOutgoingEntry(id) {
  const entry = outgoingFiles.get(id);
  if (!entry) return;
  outgoingFiles.delete(id);
  if (entry.deleteOnFinish && entry.filePath) {
    try { if (fs.existsSync(entry.filePath)) fs.unlinkSync(entry.filePath); } catch { /* ignore */ }
  }
}

const outboxSweep = setInterval(() => {
  const now = Date.now();
  for (const [id, entry] of outgoingFiles.entries()) {
    if (now >= entry.expiresAt) cleanupOutgoingEntry(id);
  }
}, 60_000);
if (outboxSweep.unref) outboxSweep.unref();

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

// Never cache API responses (except immutable artwork) & allow safe LAN/relay CORS failover probes
app.use('/api', (req, res, next) => {
  if (!req.path.startsWith('/devices/laptop/media/artwork/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
  }
  const origin = req.headers.origin;
  if (origin && (req.path === '/ping' || isTrustedCorsOrigin(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-UCS-Token, X-File-Name');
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
    tls: usingTls,
    ts: Date.now(),
  });
});

// Content-addressed album artwork endpoint (serves immutable binary bytes instead of WS base64 blobs)
app.get('/api/devices/laptop/media/artwork/:hash', async (req, res) => {
  const art = await mediaService.getArtwork(req.params.hash);
  if (!art) return res.status(404).end();
  res.setHeader('Content-Type', art.mime || 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
  res.end(art.buffer);
});

// One-time keyed download endpoint for Laptop -> Phone file offers (before requireAuth so native <a> download streams cleanly on iOS/Android)
app.get('/api/files/outgoing/:id/download', (req, res) => {
  const entry = outgoingFiles.get(String(req.params.id || ''));
  if (!entry || Date.now() >= entry.expiresAt) {
    if (entry) cleanupOutgoingEntry(entry.id);
    return res.status(404).json({ ok: false, error: 'File offer expired or not found.' });
  }
  const provided = String(req.query.key || '');
  const a = Buffer.from(provided);
  const b = Buffer.from(entry.key);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ ok: false, error: 'Invalid download key.' });
  }
  if (!fs.existsSync(entry.filePath)) {
    cleanupOutgoingEntry(entry.id);
    return res.status(404).json({ ok: false, error: 'File no longer exists on laptop.' });
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', entry.mime || 'application/octet-stream');
  res.download(entry.filePath, entry.filename, (err) => {
    if (!err && entry.targetIds.size <= 1 && entry.deleteOnFinish) {
      const t = setTimeout(() => cleanupOutgoingEntry(entry.id), 15_000);
      if (t.unref) t.unref();
    }
  });
});

// Track live connected WebSocket clients (phones, tablets, laptop browser)
const liveSockets = new Map(); // ws -> { clientId, deviceName, deviceType, isHost, role, battery, connectedAt, isAlive }
let lastBatteryAlertState = null;

function getPublicConfig() {
  const cfg = configStore.get();
  const proto = usingTls ? 'https' : 'http';
  const rawLan = systemService.getPrimaryLanUrl(cfg.port);
  const lanUrl = usingTls ? rawLan.replace(/^http:/, 'https:') : rawLan;
  const endpoints = systemService.getConnectionEndpoints(cfg.port, cfg.relayUrl).map((ep) =>
    usingTls && ep.transport !== 'relay'
      ? { ...ep, url: ep.url.replace(/^http:/, 'https:') }
      : ep
  );
  return {
    setupComplete: Boolean(cfg.setupComplete),
    detectedHostname: os.hostname() || 'Windows Laptop',
    homeName: cfg.homeName,
    theme: cfg.theme,
    shutdownDelaySec: cfg.shutdownDelaySec,
    instantLock: cfg.instantLock,
    trustProxy: Boolean(cfg.trustProxy),
    tlsEnabled: usingTls,
    preferredBrowser: cfg.preferredBrowser || 'brave',
    protectedProcesses: cfg.protectedProcesses || [],
    knownTrayProcesses: cfg.knownTrayProcesses || [],
    batteryAlerts: cfg.batteryAlerts || { enabled: false, lowThreshold: 20, highThreshold: 100 },
    wakeDevices: cfg.wakeDevices || [],
    laptopDevice: cfg.laptopDevice,
    companionDevices: cfg.companionDevices,
    favoriteAppIds: cfg.favoriteAppIds,
    scenes: cfg.scenes,
    lanUrl,
    lanAddresses: systemService.getLanAddresses(),
    relayUrl: cfg.relayUrl || '',
    endpoints,
    port: cfg.port,
  };
}

function getPresenceList() {
  const byId = new Map();
  for (const meta of liveSockets.values()) {
    if (!meta.authenticated) continue;
    const id = meta.clientId || (meta.isHost ? 'host-browser' : 'guest');
    byId.set(id, {
      id,
      name: meta.deviceName || (meta.isHost ? 'Laptop Browser' : 'Paired Device'),
      type: meta.deviceType || (meta.isHost ? 'laptop' : 'phone'),
      isHost: meta.isHost,
      role: meta.role || 'full',
      battery: meta.battery || null,
      receiving: Boolean(meta.receiving),
      connectedAt: meta.connectedAt,
      online: true,
    });
  }
  return Array.from(byId.values());
}

function maybeSendBatteryAlert(telemetry) {
  const alertsCfg = configStore.get().batteryAlerts;
  if (!alertsCfg?.enabled || !telemetry?.battery?.hasBattery || telemetry.battery.percent === null) return;
  const pct = telemetry.battery.percent;
  const charging = Boolean(telemetry.battery.charging);
  const low = Math.max(5, Math.min(50, Number(alertsCfg.lowThreshold) || 20));
  const high = Math.max(60, Math.min(100, Number(alertsCfg.highThreshold) || 100));

  let state = 'normal';
  let text = '';
  if (!charging && pct <= low) {
    state = 'low';
    text = `Laptop battery is low (${pct}%). Plug in soon.`;
  } else if (charging && pct >= high) {
    state = 'high';
    text = `Laptop battery reached ${pct}%.`;
  }

  if (state !== 'normal' && state !== lastBatteryAlertState) {
    lastBatteryAlertState = state;
    broadcast({
      type: 'alert',
      payload: {
        id: `bat-${Date.now()}`,
        kind: 'battery',
        level: state === 'low' ? 'warn' : 'info',
        title: state === 'low' ? 'Low Battery' : 'Battery Charged',
        text,
        percent: pct,
        timestamp: Date.now(),
      },
    });
  } else if (state === 'normal') {
    lastBatteryAlertState = null;
  }
}

async function buildFullState(includeArt = false) {
  const [telemetry, media] = await Promise.all([
    systemService.getTelemetry(),
    mediaService.getSnapshot(includeArt),
  ]);
  maybeSendBatteryAlert(telemetry);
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
  for (const [ws, meta] of liveSockets.entries()) {
    if (meta.authenticated && ws.readyState === 1) {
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
    role: auth.role || null,
    client: auth.client ? authManager.sanitizeClient(auth.client) : null,
    setupComplete: Boolean(cfg.setupComplete),
    detectedHostname: os.hostname() || 'Windows Laptop',
    homeName: cfg.homeName,
    theme: cfg.theme,
    laptopName: cfg.laptopDevice.name,
  });
});

app.post('/api/pair', (req, res) => {
  const ip = authManager.getClientIp(req);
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

// Require auth + enforce role permissions on all remaining API routes
function requireAuth(req, res, next) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  const auth = authManager.verifyAuth(req);
  if (!auth.ok) {
    return res.status(401).json({ ok: false, error: 'Pairing required. Enter the 6-digit PIN from your laptop.' });
  }
  const access = authManager.canAccessRoute(auth, req.method, req.path, req.body);
  if (!access.allowed) {
    return res.status(access.status || 403).json({ ok: false, error: access.error || 'Forbidden.' });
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
    tls: usingTls,
    relayUrl: cfg.relayUrl || '',
    endpoints: systemService.getConnectionEndpoints(cfg.port, cfg.relayUrl),
  });
});

// Host pairing QR / PIN management
app.get('/api/pairing', async (req, res) => {
  if (!req.auth.isHost) {
    return res.status(403).json({ ok: false, error: 'Open this app directly on your laptop to view the pairing QR code and PIN.' });
  }
  const rawLan = systemService.getPrimaryLanUrl(configStore.get().port);
  const lanUrl = usingTls ? rawLan.replace(/^http:/, 'https:') : rawLan;
  const bundle = await authManager.getPairingBundle(lanUrl);
  res.json({ ok: true, ...bundle });
});

app.post('/api/pairing/rotate', async (req, res) => {
  if (!req.auth.isHost) {
    return res.status(403).json({ ok: false, error: 'Only the host laptop can rotate the pairing code.' });
  }
  authManager.rotatePairingCode();
  const rawLan = systemService.getPrimaryLanUrl(configStore.get().port);
  const lanUrl = usingTls ? rawLan.replace(/^http:/, 'https:') : rawLan;
  const bundle = await authManager.getPairingBundle(lanUrl);
  res.json({ ok: true, ...bundle });
});

app.get('/api/clients', (_req, res) => {
  res.json({ ok: true, clients: authManager.listClients(), presence: getPresenceList() });
});

app.patch('/api/clients/:id/role', (req, res) => {
  const result = authManager.setClientRole(req.params.id, req.body?.role);
  if (!result.ok) {
    return res.status(result.status || 400).json(result);
  }
  for (const meta of liveSockets.values()) {
    if (meta.clientId === req.params.id) meta.role = result.client.role;
  }
  broadcastState(false);
  res.json(result);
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

// Scoped API keys (for iOS Shortcuts / Android Tasker)
app.get('/api/apikeys', (_req, res) => {
  res.json({ ok: true, apiKeys: authManager.listApiKeys() });
});

app.post('/api/apikeys', (req, res) => {
  const result = authManager.createApiKey({ label: req.body?.label, role: req.body?.role });
  res.status(201).json(result);
});

app.delete('/api/apikeys/:id', (req, res) => {
  const removed = authManager.revokeApiKey(req.params.id);
  res.status(removed ? 200 : 404).json({ ok: removed });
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
  const preferredBrowser = ['default', 'brave', 'chrome', 'edge', 'firefox'].includes(req.body?.preferredBrowser)
    ? req.body.preferredBrowser
    : 'brave';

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
    preferredBrowser,
    laptopDevice: { ...cfg.laptopDevice, name: finalLaptop },
    companionDevices: [nextCompanion],
  });
  broadcastState(false);
  res.json({ ok: true, config: getPublicConfig() });
});

// Config updates
app.patch('/api/settings', (req, res) => {
  const cfg = configStore.get();
  const patch = {};
  let syncWinControl = false;

  if (typeof req.body?.homeName === 'string' && req.body.homeName.trim()) {
    patch.homeName = req.body.homeName.trim().slice(0, 48);
  }
  if (['oled', 'twilight', 'aurora', 'dusk', 'midnight', 'morning'].includes(req.body?.theme)) {
    patch.theme = req.body.theme;
  }
  if (Number.isFinite(Number(req.body?.shutdownDelaySec))) {
    patch.shutdownDelaySec = Math.max(5, Math.min(120, Math.round(Number(req.body.shutdownDelaySec))));
  }
  if (typeof req.body?.instantLock === 'boolean') {
    patch.instantLock = req.body.instantLock;
  }
  if (typeof req.body?.trustProxy === 'boolean') {
    patch.trustProxy = req.body.trustProxy;
  }
  if (['default', 'brave', 'chrome', 'edge', 'firefox'].includes(req.body?.preferredBrowser)) {
    patch.preferredBrowser = req.body.preferredBrowser;
  }
  if (typeof req.body?.laptopName === 'string' && req.body.laptopName.trim()) {
    patch.laptopDevice = { ...cfg.laptopDevice, name: req.body.laptopName.trim().slice(0, 48) };
  }
  if (Array.isArray(req.body?.protectedProcesses)) {
    patch.protectedProcesses = req.body.protectedProcesses
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .slice(0, 120);
    syncWinControl = true;
  }
  if (Array.isArray(req.body?.knownTrayProcesses)) {
    patch.knownTrayProcesses = req.body.knownTrayProcesses
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .slice(0, 120);
    syncWinControl = true;
  }
  if (Array.isArray(req.body?.webhookAllowlist)) {
    patch.webhookAllowlist = req.body.webhookAllowlist
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .slice(0, 40);
  }
  if (req.body?.batteryAlerts && typeof req.body.batteryAlerts === 'object') {
    const b = req.body.batteryAlerts;
    patch.batteryAlerts = {
      enabled: Boolean(b.enabled),
      lowThreshold: Math.max(5, Math.min(50, Math.round(Number(b.lowThreshold) || 20))),
      highThreshold: Math.max(60, Math.min(100, Math.round(Number(b.highThreshold) || 100))),
    };
  }
  if (Array.isArray(req.body?.wakeDevices)) {
    patch.wakeDevices = req.body.wakeDevices
      .filter((d) => d && typeof d.name === 'string' && typeof d.mac === 'string')
      .map((d) => ({
        id: String(d.id || `wol-${Date.now()}`),
        name: String(d.name).trim().slice(0, 40),
        mac: String(d.mac).trim().slice(0, 24),
        broadcast: String(d.broadcast || '255.255.255.255').trim().slice(0, 32),
      }))
      .slice(0, 16);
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
    if (syncWinControl) winControl.syncConfig().catch(() => {});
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

// Audio, per-app volume mixer & output switching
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

app.get('/api/devices/laptop/audio/sessions', async (_req, res) => {
  const result = await winControl.getAudioSessions();
  res.json(result);
});

app.post('/api/devices/laptop/audio/sessions/volume', async (req, res) => {
  const result = await winControl.setSessionVolume(req.body?.pid, req.body?.level);
  res.status(result?.ok ? 200 : 400).json(result);
});

app.post('/api/devices/laptop/audio/sessions/mute', async (req, res) => {
  const result = await winControl.setSessionMute(req.body?.pid, req.body?.mode ?? 'toggle');
  res.status(result?.ok ? 200 : 400).json(result);
});

app.get('/api/devices/laptop/audio/outputs', async (_req, res) => {
  const result = await winControl.getAudioOutputs();
  res.json(result);
});

app.post('/api/devices/laptop/audio/output', async (req, res) => {
  const result = await winControl.setAudioOutput(req.body?.deviceId);
  broadcastState(false);
  res.status(result?.ok ? 200 : 400).json(result);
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

// Two-way native clipboard sync
app.get('/api/devices/laptop/clipboard', async (_req, res) => {
  const result = await winControl.getClipboard();
  res.status(result?.ok ? 200 : 500).json(result);
});

app.post('/api/devices/laptop/clipboard', async (req, res) => {
  const result = await winControl.setClipboard(req.body?.text ?? '');
  res.status(result?.ok ? 200 : 500).json(result);
});

// Quick File Drop (streamed directly to disk with size cap & filename sanitization)
app.post('/api/devices/laptop/files/upload', (req, res) => {
  const rawName = req.headers['x-file-name'] || req.query.name || `upload-${Date.now()}.bin`;
  const safeName = sanitizeUploadFilename(decodeURIComponent(String(rawName)));
  try {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: `Cannot access upload folder: ${err.message}` });
  }

  let targetPath = path.join(UPLOAD_DIR, safeName);
  if (fs.existsSync(targetPath)) {
    const ext = path.extname(safeName);
    const stem = path.basename(safeName, ext);
    targetPath = path.join(UPLOAD_DIR, `${stem}-${Date.now()}${ext}`);
  }

  const out = fs.createWriteStream(targetPath);
  let bytes = 0;
  let aborted = false;

  const cleanup = () => {
    out.destroy();
    try { if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath); } catch { /* ignore */ }
  };

  req.on('data', (chunk) => {
    if (aborted) return;
    bytes += chunk.length;
    if (bytes > MAX_UPLOAD_BYTES) {
      aborted = true;
      cleanup();
      if (!res.headersSent) {
        res.status(413).json({ ok: false, error: 'File exceeds 250 MB upload limit.' });
      }
      req.destroy();
    }
  });

  req.on('aborted', () => {
    if (!aborted) {
      aborted = true;
      cleanup();
    }
  });

  out.on('error', (err) => {
    if (!aborted) {
      aborted = true;
      cleanup();
      if (!res.headersSent) res.status(500).json({ ok: false, error: err.message });
    }
  });

  out.on('finish', () => {
    if (aborted) return;
    res.status(201).json({
      ok: true,
      filename: path.basename(targetPath),
      bytes,
      folder: UPLOAD_DIR,
    });
  });

  req.pipe(out);
});

app.get('/api/devices/laptop/files', (_req, res) => {
  try {
    if (!fs.existsSync(UPLOAD_DIR)) return res.json({ ok: true, folder: UPLOAD_DIR, files: [] });
    const entries = fs.readdirSync(UPLOAD_DIR, { withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => {
        const stat = fs.statSync(path.join(UPLOAD_DIR, d.name));
        return { name: d.name, size: stat.size, modifiedAt: stat.mtime.toISOString() };
      })
      .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
      .slice(0, 30);
    res.json({ ok: true, folder: UPLOAD_DIR, files: entries });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message, files: [] });
  }
});

app.get('/api/devices/laptop/files/:name', (req, res) => {
  const safe = path.basename(String(req.params.name || ''));
  if (!safe || safe === '.' || safe === '..') return res.status(400).end();
  const full = path.join(UPLOAD_DIR, safe);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.download(full, safe);
});

function getReadyReceivers(targetId = '') {
  const cleanTarget = String(targetId || '').trim();
  const sockets = [];
  for (const [ws, meta] of liveSockets.entries()) {
    if (!meta.authenticated || !meta.receiving || ws.readyState !== 1) continue;
    if (cleanTarget && cleanTarget !== 'all' && meta.clientId !== cleanTarget) continue;
    sockets.push([ws, meta]);
  }
  return sockets;
}

function dispatchFileOffer({ filename, filePath, size, mime, fromName, deleteOnFinish, targetId }) {
  const ready = getReadyReceivers(targetId);
  if (ready.length === 0) {
    if (deleteOnFinish && filePath) {
      try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch { /* ignore */ }
    }
    return {
      ok: false,
      status: 409,
      error: 'No device is Ready to Receive. Open this site on your phone and tap Ready to Receive first.',
    };
  }

  const id = crypto.randomBytes(10).toString('base64url');
  const key = crypto.randomBytes(18).toString('base64url');
  const expiresAt = Date.now() + OUTBOX_TTL_MS;
  const targetIds = new Set(ready.map(([, m]) => m.clientId));

  outgoingFiles.set(id, {
    id,
    filename,
    filePath,
    size,
    mime: mime || 'application/octet-stream',
    key,
    targetIds,
    fromName,
    deleteOnFinish: Boolean(deleteOnFinish),
    expiresAt,
  });

  const payload = {
    id,
    filename,
    size,
    mime: mime || 'application/octet-stream',
    fromName,
    downloadUrl: `/api/files/outgoing/${encodeURIComponent(id)}/download?key=${encodeURIComponent(key)}`,
    expiresAt,
  };

  for (const [ws] of ready) {
    try {
      ws.send(JSON.stringify({ type: 'file_offer', payload }));
    } catch { /* ignore broken socket */ }
  }

  return {
    ok: true,
    offer: { id, filename, size, sentTo: ready.map(([, m]) => ({ id: m.clientId, name: m.deviceName })) },
  };
}

// Laptop -> Phone file transfer (streamed to temp outbox, pushed ONLY to Ready-to-Receive devices)
app.post('/api/devices/laptop/files/send', (req, res) => {
  const targetId = String(req.headers['x-target-id'] || req.query.targetId || '').trim();
  if (getReadyReceivers(targetId).length === 0) {
    req.resume();
    return res.status(409).json({
      ok: false,
      error: 'No device is Ready to Receive. Open this site on your phone and tap Ready to Receive first.',
    });
  }

  const rawName = req.headers['x-file-name'] || req.query.name || `file-${Date.now()}.bin`;
  const safeName = sanitizeUploadFilename(decodeURIComponent(String(rawName)));
  const mime = String(req.headers['x-file-mime'] || 'application/octet-stream').slice(0, 120);
  const fromName = req.auth.isHost
    ? (configStore.get().laptopDevice?.name || 'Laptop')
    : (req.auth.client?.name || 'Device');

  try {
    fs.mkdirSync(OUTBOX_DIR, { recursive: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: `Cannot access temp outbox: ${err.message}` });
  }

  const tempPath = path.join(OUTBOX_DIR, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeName}`);
  const out = fs.createWriteStream(tempPath);
  let bytes = 0;
  let aborted = false;

  const cleanup = () => {
    out.destroy();
    try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch { /* ignore */ }
  };

  req.on('data', (chunk) => {
    if (aborted) return;
    bytes += chunk.length;
    if (bytes > MAX_UPLOAD_BYTES) {
      aborted = true;
      cleanup();
      if (!res.headersSent) res.status(413).json({ ok: false, error: 'File exceeds 250 MB limit.' });
      req.destroy();
    }
  });

  req.on('aborted', () => {
    if (!aborted) {
      aborted = true;
      cleanup();
    }
  });

  out.on('error', (err) => {
    if (!aborted) {
      aborted = true;
      cleanup();
      if (!res.headersSent) res.status(500).json({ ok: false, error: err.message });
    }
  });

  out.on('finish', () => {
    if (aborted) return;
    const result = dispatchFileOffer({
      filename: safeName,
      filePath: tempPath,
      size: bytes,
      mime,
      fromName,
      deleteOnFinish: true,
      targetId,
    });
    res.status(result.ok ? 201 : (result.status || 400)).json(result);
  });

  req.pipe(out);
});

app.post('/api/devices/laptop/files/send-existing', (req, res) => {
  const safe = path.basename(String(req.body?.filename || ''));
  if (!safe || safe === '.' || safe === '..') {
    return res.status(400).json({ ok: false, error: 'Invalid filename.' });
  }
  const full = path.join(UPLOAD_DIR, safe);
  if (!fs.existsSync(full)) {
    return res.status(404).json({ ok: false, error: 'File not found.' });
  }
  const stat = fs.statSync(full);
  const fromName = req.auth.isHost
    ? (configStore.get().laptopDevice?.name || 'Laptop')
    : (req.auth.client?.name || 'Device');
  const result = dispatchFileOffer({
    filename: safe,
    filePath: full,
    size: stat.size,
    mime: 'application/octet-stream',
    fromName,
    deleteOnFinish: false,
    targetId: req.body?.targetId,
  });
  res.status(result.ok ? 200 : (result.status || 400)).json(result);
});

app.delete('/api/files/outgoing/:id', (req, res) => {
  const id = String(req.params.id || '');
  const entry = outgoingFiles.get(id);
  if (entry) cleanupOutgoingEntry(id);
  res.json({ ok: true });
});

// Opt-in live System Telemetry & Process Manager Lite
app.get('/api/devices/laptop/sysinfo', async (_req, res) => {
  const result = await winControl.getSysInfo();
  res.status(result?.ok ? 200 : 500).json(result);
});

app.get('/api/devices/laptop/processes', async (_req, res) => {
  const result = await winControl.listProcesses();
  res.status(result?.ok ? 200 : 500).json(result);
});

app.post('/api/devices/laptop/processes/:pid/kill', async (req, res) => {
  const result = await winControl.killPid(req.params.pid);
  res.status(result?.ok ? 200 : 400).json(result);
});

// Keyboard macro endpoint (e.g., presentation keys, Win+Shift+S, Alt+F4)
app.post('/api/devices/laptop/macro', async (req, res) => {
  const result = await winControl.sendMacro(req.body?.combo);
  res.status(result?.ok ? 200 : 400).json(result);
});

// Wake-on-LAN UDP magic packet
app.post('/api/wol', async (req, res) => {
  const result = await systemService.sendWakeOnLan(req.body?.mac, req.body?.broadcast || '255.255.255.255');
  res.status(result?.ok ? 200 : 400).json(result);
});

// Host-only GitHub update check & pull (localhost / desktop exe only)
app.get('/api/system/updates/check', async (req, res) => {
  if (!req.auth.isHost) {
    return res.status(403).json({ ok: false, error: 'Check for updates directly on your laptop.' });
  }
  const result = await updaterService.checkForUpdates();
  res.status(result.ok ? 200 : 502).json(result);
});

app.post('/api/system/updates/pull', async (req, res) => {
  if (!req.auth.isHost) {
    return res.status(403).json({ ok: false, error: 'Install updates directly on your laptop.' });
  }
  const result = await updaterService.applyUpdate();
  res.status(result.ok ? 200 : (result.status || 400)).json(result);
});

// Open URL on laptop (uses preferred browser with automatic fallback to Windows default)
app.post('/api/devices/laptop/open-url', (req, res) => {
  const result = appsService.openUrl(req.body?.url, {
    browser: req.body?.browser,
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

// Companion devices (iPhone, iPad, Android Phone) + SSRF-hardened webhook bridge
app.patch('/api/companions/:id', async (req, res) => {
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
    const check = await validateSafeWebhookUrl(req.body.webhookUrl, cfg.webhookAllowlist);
    if (!check.ok) {
      return res.status(400).json({ ok: false, error: check.error });
    }
    device.webhookUrl = check.url;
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
  // Re-validate DNS right before fetch to defend against DNS rebinding / SSRF
  const check = await validateSafeWebhookUrl(device.webhookUrl, cfg.webhookAllowlist);
  if (!check.ok) {
    return res.status(403).json({ ok: false, error: check.error });
  }
  try {
    const response = await fetch(check.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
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

function extractProtocolToken(req) {
  const header = req.headers['sec-websocket-protocol'];
  if (!header) return '';
  const list = String(header).split(',').map((s) => s.trim());
  for (const item of list) {
    if (item.startsWith('ucs-auth.')) return item.slice('ucs-auth.'.length);
  }
  return '';
}

// WebSocket upgrade — NO query-string tokens accepted!
// Authenticates via Sec-WebSocket-Protocol (ucs-auth.<token>), loopback host, or first-frame { type: 'auth' } handshake.
server.on('upgrade', (req, socket, head) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (reqUrl.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const protoToken = extractProtocolToken(req);
  const initialAuth = authManager.verifyTokenString(protoToken, req.socket?.remoteAddress || '', req.headers);
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, initialAuth);
  });
});

wss.on('connection', (ws, req, initialAuth) => {
  const meta = {
    authenticated: Boolean(initialAuth?.ok),
    clientId: initialAuth?.client?.id || (initialAuth?.isHost ? 'host-browser' : 'pending'),
    deviceName: initialAuth?.client?.name || (initialAuth?.isHost ? 'Laptop Console' : 'Device'),
    deviceType: initialAuth?.client?.type || (initialAuth?.isHost ? 'laptop' : 'phone'),
    isHost: Boolean(initialAuth?.isHost),
    role: initialAuth?.role || null,
    battery: null,
    receiving: false,
    connectedAt: new Date().toISOString(),
    isAlive: true,
  };
  liveSockets.set(ws, meta);

  let authTimer = null;
  const finishAuth = () => {
    if (authTimer) {
      clearTimeout(authTimer);
      authTimer = null;
    }
    buildFullState(true).then((state) => {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'state', payload: state }));
      }
    });
    broadcastState(false);
  };

  if (meta.authenticated) {
    finishAuth();
  } else {
    // Disconnect unauthenticated WebSocket peers after 5 seconds
    authTimer = setTimeout(() => {
      if (!meta.authenticated && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'revoked', error: 'Authentication timeout' }));
        ws.close(4001, 'Auth timeout');
      }
    }, 5000);
  }

  ws.on('pong', () => {
    meta.isAlive = true;
  });

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (!meta.authenticated) {
        if (msg.type === 'auth') {
          const check = authManager.verifyTokenString(
            String(msg.token || ''),
            req.socket?.remoteAddress || '',
            req.headers
          );
          if (!check.ok) {
            ws.send(JSON.stringify({ type: 'revoked', error: 'Invalid token' }));
            ws.close(4003, 'Unauthorized');
            return;
          }
          meta.authenticated = true;
          meta.isHost = check.isHost;
          meta.role = check.role;
          meta.clientId = check.client?.id || (check.isHost ? 'host-browser' : String(msg.deviceId || 'device').slice(0, 64));
          meta.deviceName = String(msg.name || check.client?.name || (check.isHost ? 'Laptop Console' : 'Device')).trim().slice(0, 48);
          meta.deviceType = String(msg.deviceType || check.client?.type || (check.isHost ? 'laptop' : 'phone')).slice(0, 24);
          if (msg.battery && typeof msg.battery === 'object') {
            meta.battery = {
              percent: Number.isFinite(Number(msg.battery.percent)) ? Math.round(Number(msg.battery.percent)) : null,
              charging: Boolean(msg.battery.charging),
            };
          }
          ws.send(JSON.stringify({ type: 'auth_ok', role: meta.role, isHost: meta.isHost }));
          finishAuth();
        }
        return;
      }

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
      } else if (msg.type === 'receive_ready') {
        meta.receiving = Boolean(msg.ready);
        broadcastState(false);
      } else if (msg.type === 'mouse') {
        if (!meta.isHost && meta.role === 'media_only') return;
        const action = String(msg.action || '');
        if (action === 'move') {
          winControl.mouseMove(msg.dx, msg.dy);
        } else if (action === 'click' || action === 'down' || action === 'up') {
          winControl.mouseButton(action, msg.button);
        } else if (action === 'scroll') {
          winControl.mouseScroll(msg.dy);
        } else if (action === 'hscroll') {
          winControl.mouseHScroll(msg.dx);
        }
      } else if (msg.type === 'keyboard') {
        if (!meta.isHost && meta.role === 'media_only') return;
        const action = String(msg.action || '');
        if (action === 'text') {
          winControl.typeText(msg.text);
        } else if (action === 'key') {
          winControl.sendSpecialKey(msg.key);
        } else if (action === 'macro') {
          winControl.sendMacro(msg.combo);
        }
      }
    } catch {
      // Ignore malformed client frames
    }
  });

  ws.on('close', () => {
    if (authTimer) clearTimeout(authTimer);
    liveSockets.delete(ws);
    if (meta.authenticated) broadcastState(false);
  });
});

// Server-side WebSocket ping/pong dead-peer heartbeat (every 20s)
const heartbeatInterval = setInterval(() => {
  for (const [ws, meta] of liveSockets.entries()) {
    if (!meta.isAlive) {
      liveSockets.delete(ws);
      ws.terminate();
      continue;
    }
    meta.isAlive = false;
    try {
      ws.ping();
    } catch {
      liveSockets.delete(ws);
      ws.terminate();
    }
  }
}, 20_000);
if (heartbeatInterval.unref) heartbeatInterval.unref();

// Periodically push live telemetry & media state only while authenticated clients are connected
let tickCount = 0;
const syncInterval = setInterval(() => {
  let hasAuthed = false;
  for (const meta of liveSockets.values()) {
    if (meta.authenticated) { hasAuthed = true; break; }
  }
  if (!hasAuthed) return;
  tickCount += 1;
  broadcastState(tickCount % 2 === 0);
}, 4000);
if (syncInterval.unref) syncInterval.unref();

const PORT = configStore.get().port;
server.listen(PORT, '0.0.0.0', () => {
  winControl.start();
  mediaService.start();

  const proto = usingTls ? 'https' : 'http';
  const rawLan = systemService.getPrimaryLanUrl(PORT);
  const lanUrl = usingTls ? rawLan.replace(/^http:/, 'https:') : rawLan;
  console.log('\n======================================================');
  console.log('  Unified Control System v2.0 is LIVE');
  console.log('======================================================');
  console.log(`  Laptop (Local):  ${proto}://localhost:${PORT}`);
  console.log(`  Phone / iPad:    ${lanUrl}`);
  console.log(`  Pairing PIN:     ${authManager.pin}`);
  console.log('------------------------------------------------------');
  console.log(`  Tip: Open ${proto}://localhost:${PORT} on your laptop`);
  console.log('       and tap the QR icon to pair your phone instantly.');
  console.log('======================================================\n');
});

function shutdownGracefully() {
  clearInterval(syncInterval);
  clearInterval(heartbeatInterval);
  winControl.stop();
  mediaService.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
}

process.on('SIGINT', shutdownGracefully);
process.on('SIGTERM', shutdownGracefully);
