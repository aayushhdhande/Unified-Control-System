import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { configStore } from './configStore.js';
import { hasProxyHeaders, isLoopbackIp } from './security.js';

export const CLIENT_ROLES = new Set(['admin', 'full', 'media_only']);
const PER_IP_MAX_FAILS = 5;
const PER_IP_LOCK_MS = 30_000;
const GLOBAL_MAX_FAILS = 20;
const GLOBAL_WINDOW_MS = 60_000;
const GLOBAL_LOCK_MS = 60_000;

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value ?? '')).digest('hex');
}

function timingSafeEqualStr(a, b) {
  const ha = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const hb = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(ha, hb);
}

class AuthManager {
  constructor() {
    this.pin = this.generatePin();
    this.oneTimeToken = crypto.randomBytes(18).toString('base64url');
    this.failedAttempts = new Map();
    this.globalFailures = { count: 0, windowStart: 0, lockUntil: 0 };
  }

  generatePin() {
    return String(crypto.randomInt(100000, 1000000));
  }

  rotatePairingCode() {
    this.pin = this.generatePin();
    this.oneTimeToken = crypto.randomBytes(18).toString('base64url');
    return { pin: this.pin, oneTimeToken: this.oneTimeToken };
  }

  getClientIp(req) {
    const remote = req?.socket?.remoteAddress || 'unknown';
    const trustProxy = Boolean(configStore.get().trustProxy);
    if (trustProxy) {
      const fwd = req?.headers?.['x-forwarded-for'];
      if (typeof fwd === 'string' && fwd.trim()) {
        return fwd.split(',')[0].trim();
      }
    }
    return remote;
  }

  isLocalAddressWithHeaders(remoteAddress, headers) {
    if (!isLoopbackIp(remoteAddress)) return false;
    // Strictly deny loopback auto-trust whenever ANY reverse-proxy header is present
    // (prevents unauthenticated host takeover through cloudflared, tailscale serve, nginx, etc.).
    if (hasProxyHeaders(headers)) return false;
    return true;
  }

  isLocalRequest(req) {
    return this.isLocalAddressWithHeaders(req?.socket?.remoteAddress || '', req?.headers);
  }

  extractToken(req) {
    const header = req?.headers?.authorization || '';
    if (header.startsWith('Bearer ')) return header.slice(7).trim();
    const custom = req?.headers?.['x-ucs-token'];
    if (typeof custom === 'string' && custom.trim()) return custom.trim();
    return '';
  }

  hashToken(token, algo = 'hmac') {
    const raw = String(token ?? '');
    if (algo === 'sha256') {
      return sha256Hex(raw);
    }
    const secret = configStore.get().pairingSecret || 'ucs-default-secret';
    return crypto.createHmac('sha256', secret).update(raw).digest('hex');
  }

  tokenMatchesRecord(rawToken, record) {
    if (!rawToken || !record?.tokenHash) return false;
    const hmac = this.hashToken(rawToken, 'hmac');
    if (timingSafeEqualStr(hmac, record.tokenHash)) return true;
    // Backward compatibility with v1.x plain SHA-256 token hashes
    const legacy = this.hashToken(rawToken, 'sha256');
    return timingSafeEqualStr(legacy, record.tokenHash);
  }

  findClientByToken(token) {
    if (!token) return null;
    const clients = configStore.get().pairedClients || [];
    for (const c of clients) {
      if (this.tokenMatchesRecord(token, c)) {
        if (!CLIENT_ROLES.has(c.role)) c.role = 'full';
        return c;
      }
    }
    return null;
  }

  findApiKeyByToken(token) {
    if (!token || !token.startsWith('ucs_k_')) return null;
    const keys = configStore.get().apiKeys || [];
    for (const k of keys) {
      if (k.revoked) continue;
      if (this.tokenMatchesRecord(token, k)) {
        return k;
      }
    }
    return null;
  }

  hasRole(auth, allowedRoles) {
    if (!auth?.ok) return false;
    if (auth.isHost) return true;
    const role = auth.client?.role || auth.apiKey?.role || 'full';
    return allowedRoles.includes(role);
  }

  canAccessRoute(auth, method, pathname, body = {}) {
    if (!auth?.ok) return { allowed: false, status: 401, error: 'Pairing required.' };
    if (auth.isHost) return { allowed: true };

    const role = auth.client?.role || auth.apiKey?.role || 'full';
    const isMediaOnly = role === 'media_only';
    const isAdmin = role === 'admin';

    if (isMediaOnly) {
      const m = String(method || '').toUpperCase();
      const p = String(pathname || '');
      const allowedRead =
        m === 'GET' &&
        (p === '/state' ||
          p === '/endpoints' ||
          p === '/devices/laptop/media' ||
          p.startsWith('/devices/laptop/media/artwork/') ||
          p === '/devices/laptop/audio/sessions' ||
          p === '/devices/laptop/audio/outputs');
      const allowedWrite =
        m === 'POST' &&
        (p.startsWith('/devices/laptop/media/') ||
          p === '/devices/laptop/volume' ||
          p === '/devices/laptop/mute' ||
          p === '/devices/laptop/audio/sessions/volume' ||
          p === '/devices/laptop/audio/sessions/mute');
      if (!allowedRead && !allowedWrite) {
        return { allowed: false, status: 403, error: 'This controller is restricted to media & volume controls.' };
      }
      return { allowed: true };
    }

    const m = String(method || '').toUpperCase();
    const p = String(pathname || '');
    const requiresAdmin =
      (m === 'DELETE' && p.startsWith('/clients/')) ||
      (m === 'PATCH' && p.endsWith('/role') && p.startsWith('/clients/')) ||
      (m === 'POST' && p === '/devices/laptop/apps/custom' && body?.kind === 'path') ||
      (m === 'PATCH' && p.startsWith('/companions/')) ||
      (m === 'PATCH' && p === '/settings') ||
      p.startsWith('/apikeys');

    if (requiresAdmin && !isAdmin) {
      return { allowed: false, status: 403, error: 'Admin role or host laptop access is required for this action.' };
    }

    return { allowed: true };
  }

  pruneExpiredAttempts(now = Date.now()) {
    for (const [ip, entry] of this.failedAttempts.entries()) {
      const lockExpired = !entry.lockUntil || now >= entry.lockUntil;
      const stale = now - (entry.lastAttempt || 0) > GLOBAL_WINDOW_MS * 2;
      if (lockExpired && stale) {
        this.failedAttempts.delete(ip);
      }
    }
    if (this.globalFailures.lockUntil && now >= this.globalFailures.lockUntil) {
      this.globalFailures = { count: 0, windowStart: 0, lockUntil: 0 };
    } else if (
      this.globalFailures.windowStart &&
      now - this.globalFailures.windowStart > GLOBAL_WINDOW_MS
    ) {
      this.globalFailures.count = 0;
      this.globalFailures.windowStart = now;
    }
  }

  checkRateLimit(ip, now = Date.now()) {
    this.pruneExpiredAttempts(now);
    if (this.globalFailures.lockUntil && now < this.globalFailures.lockUntil) {
      const waitSec = Math.ceil((this.globalFailures.lockUntil - now) / 1000);
      return { allowed: false, waitSec, global: true };
    }
    const entry = this.failedAttempts.get(ip);
    if (!entry) return { allowed: true };
    if (entry.lockUntil && now < entry.lockUntil) {
      const waitSec = Math.ceil((entry.lockUntil - now) / 1000);
      return { allowed: false, waitSec, global: false };
    }
    return { allowed: true };
  }

  recordFailure(ip, now = Date.now()) {
    this.pruneExpiredAttempts(now);
    const entry = this.failedAttempts.get(ip) || { count: 0, lockUntil: 0, lastAttempt: now };
    entry.count += 1;
    entry.lastAttempt = now;
    if (entry.count >= PER_IP_MAX_FAILS) {
      entry.lockUntil = now + PER_IP_LOCK_MS;
      entry.count = 0;
    }
    this.failedAttempts.set(ip, entry);

    if (!this.globalFailures.windowStart || now - this.globalFailures.windowStart > GLOBAL_WINDOW_MS) {
      this.globalFailures.windowStart = now;
      this.globalFailures.count = 0;
    }
    this.globalFailures.count += 1;
    if (this.globalFailures.count >= GLOBAL_MAX_FAILS) {
      this.globalFailures.lockUntil = now + GLOBAL_LOCK_MS;
      this.globalFailures.count = 0;
    }
  }

  clearFailures(ip) {
    this.failedAttempts.delete(ip);
  }

  verifyAuth(req) {
    if (this.isLocalRequest(req)) {
      return { ok: true, isHost: true, role: 'admin', client: null, apiKey: null };
    }
    const token = this.extractToken(req);
    const client = this.findClientByToken(token);
    if (client) {
      client.lastSeen = new Date().toISOString();
      return { ok: true, isHost: false, role: client.role || 'full', client, apiKey: null };
    }
    const apiKey = this.findApiKeyByToken(token);
    if (apiKey) {
      apiKey.lastUsed = new Date().toISOString();
      return { ok: true, isHost: false, role: apiKey.role || 'media_only', client: null, apiKey };
    }
    return { ok: false, isHost: false, role: null, client: null, apiKey: null };
  }

  verifyTokenString(token, remoteAddress = '', headers = {}) {
    if (this.isLocalAddressWithHeaders(remoteAddress, headers)) {
      return { ok: true, isHost: true, role: 'admin', client: null, apiKey: null };
    }
    const client = this.findClientByToken(token);
    if (client) {
      client.lastSeen = new Date().toISOString();
      return { ok: true, isHost: false, role: client.role || 'full', client, apiKey: null };
    }
    const apiKey = this.findApiKeyByToken(token);
    if (apiKey) {
      apiKey.lastUsed = new Date().toISOString();
      return { ok: true, isHost: false, role: apiKey.role || 'media_only', client: null, apiKey };
    }
    return { ok: false, isHost: false, role: null, client: null, apiKey: null };
  }

  pairWithPinOrToken({ pin, pairToken, deviceName, deviceType, deviceId, ip }) {
    const limit = this.checkRateLimit(ip);
    if (!limit.allowed) {
      return { ok: false, status: 429, error: `Too many attempts. Try again in ${limit.waitSec}s.` };
    }

    const pinMatch =
      typeof pin === 'string' &&
      pin.replace(/\s+/g, '').length === this.pin.length &&
      timingSafeEqualStr(pin.replace(/\s+/g, ''), this.pin);
    const tokenMatch =
      typeof pairToken === 'string' &&
      pairToken.length >= 16 &&
      timingSafeEqualStr(pairToken, this.oneTimeToken);

    if (!pinMatch && !tokenMatch) {
      this.recordFailure(ip);
      return { ok: false, status: 401, error: 'Invalid pairing code or expired QR link.' };
    }

    this.clearFailures(ip);

    const rawToken = crypto.randomBytes(28).toString('base64url');
    const tokenHash = this.hashToken(rawToken, 'hmac');
    const cleanName = String(deviceName || 'Controller Device').trim().slice(0, 48) || 'Controller Device';
    const cleanType = ['iphone', 'ipad', 'android', 'laptop', 'desktop'].includes(deviceType)
      ? deviceType
      : 'phone';
    const id = typeof deviceId === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(deviceId)
      ? deviceId
      : `client-${crypto.randomBytes(6).toString('hex')}`;

    const cfg = configStore.get();
    const existingIdx = cfg.pairedClients.findIndex((c) => c.id === id);
    const existingRole = existingIdx >= 0 && CLIENT_ROLES.has(cfg.pairedClients[existingIdx].role)
      ? cfg.pairedClients[existingIdx].role
      : 'full';
    const record = {
      id,
      name: cleanName,
      type: cleanType,
      role: existingRole,
      tokenHash,
      hashAlgo: 'hmac',
      pairedAt: new Date().toISOString(),
      lastSeen: new Date().toISOString(),
      lastIp: ip,
    };

    if (existingIdx >= 0) {
      cfg.pairedClients[existingIdx] = record;
    } else {
      cfg.pairedClients.push(record);
    }
    configStore.save();

    if (tokenMatch) {
      this.oneTimeToken = crypto.randomBytes(18).toString('base64url');
    }

    return {
      ok: true,
      token: rawToken,
      client: this.sanitizeClient(record),
    };
  }

  setClientRole(clientId, nextRole) {
    if (!CLIENT_ROLES.has(nextRole)) {
      return { ok: false, error: 'Invalid role. Use admin, full, or media_only.' };
    }
    const cfg = configStore.get();
    const client = (cfg.pairedClients || []).find((c) => c.id === clientId);
    if (!client) return { ok: false, status: 404, error: 'Paired device not found.' };
    client.role = nextRole;
    configStore.save();
    return { ok: true, client: this.sanitizeClient(client) };
  }

  createApiKey({ label, role = 'media_only' }) {
    const cleanLabel = String(label || 'Shortcut Key').trim().slice(0, 48) || 'Shortcut Key';
    const safeRole = CLIENT_ROLES.has(role) ? role : 'media_only';
    const rawKey = `ucs_k_${crypto.randomBytes(24).toString('base64url')}`;
    const record = {
      id: `key-${crypto.randomBytes(5).toString('hex')}`,
      label: cleanLabel,
      role: safeRole,
      prefix: rawKey.slice(0, 12),
      tokenHash: this.hashToken(rawKey, 'hmac'),
      hashAlgo: 'hmac',
      createdAt: new Date().toISOString(),
      lastUsed: '',
    };
    const cfg = configStore.get();
    if (!Array.isArray(cfg.apiKeys)) cfg.apiKeys = [];
    cfg.apiKeys.push(record);
    configStore.save();
    return { ok: true, key: rawKey, apiKey: this.sanitizeApiKey(record) };
  }

  revokeApiKey(keyId) {
    const cfg = configStore.get();
    const before = (cfg.apiKeys || []).length;
    cfg.apiKeys = (cfg.apiKeys || []).filter((k) => k.id !== keyId);
    configStore.save();
    return cfg.apiKeys.length < before;
  }

  sanitizeApiKey(k) {
    return {
      id: k.id,
      label: k.label,
      role: k.role || 'media_only',
      prefix: k.prefix || 'ucs_k_',
      createdAt: k.createdAt,
      lastUsed: k.lastUsed || '',
    };
  }

  listApiKeys() {
    return (configStore.get().apiKeys || []).map((k) => this.sanitizeApiKey(k));
  }

  revokeClient(clientId) {
    const cfg = configStore.get();
    const before = cfg.pairedClients.length;
    cfg.pairedClients = cfg.pairedClients.filter((c) => c.id !== clientId);
    configStore.save();
    return cfg.pairedClients.length < before;
  }

  sanitizeClient(client) {
    return {
      id: client.id,
      name: client.name,
      type: client.type,
      role: CLIENT_ROLES.has(client.role) ? client.role : 'full',
      pairedAt: client.pairedAt,
      lastSeen: client.lastSeen,
      lastIp: client.lastIp,
    };
  }

  listClients() {
    return configStore.get().pairedClients.map((c) => this.sanitizeClient(c));
  }

  async getPairingBundle(lanUrl) {
    const pairUrl = `${lanUrl}/?pair=${encodeURIComponent(this.oneTimeToken)}`;
    const qrDataUrl = await QRCode.toDataURL(pairUrl, {
      margin: 1,
      width: 280,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
    return {
      pin: this.pin,
      lanUrl,
      pairUrl,
      qrDataUrl,
    };
  }
}

export const authManager = new AuthManager();
