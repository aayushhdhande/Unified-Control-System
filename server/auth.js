import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { configStore } from './configStore.js';

const LOCAL_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

class AuthManager {
  constructor() {
    this.pin = this.generatePin();
    this.oneTimeToken = crypto.randomBytes(18).toString('base64url');
    this.failedAttempts = new Map();
  }

  generatePin() {
    return String(crypto.randomInt(100000, 1000000));
  }

  rotatePairingCode() {
    this.pin = this.generatePin();
    this.oneTimeToken = crypto.randomBytes(18).toString('base64url');
    return { pin: this.pin, oneTimeToken: this.oneTimeToken };
  }

  isLocalRequest(req) {
    const remote = req.socket?.remoteAddress || '';
    return LOCAL_ADDRESSES.has(remote);
  }

  extractToken(req) {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) return header.slice(7).trim();
    const custom = req.headers['x-ucs-token'];
    if (typeof custom === 'string' && custom.trim()) return custom.trim();
    return '';
  }

  findClientByToken(token) {
    if (!token) return null;
    const hash = this.hashToken(token);
    return configStore.get().pairedClients.find((c) => c.tokenHash === hash) || null;
  }

  hashToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  checkRateLimit(ip) {
    const entry = this.failedAttempts.get(ip);
    if (!entry) return { allowed: true };
    if (entry.lockUntil && Date.now() < entry.lockUntil) {
      const waitSec = Math.ceil((entry.lockUntil - Date.now()) / 1000);
      return { allowed: false, waitSec };
    }
    return { allowed: true };
  }

  recordFailure(ip) {
    const entry = this.failedAttempts.get(ip) || { count: 0, lockUntil: 0 };
    entry.count += 1;
    if (entry.count >= 5) {
      entry.lockUntil = Date.now() + 30_000;
      entry.count = 0;
    }
    this.failedAttempts.set(ip, entry);
  }

  clearFailures(ip) {
    this.failedAttempts.delete(ip);
  }

  verifyAuth(req) {
    if (this.isLocalRequest(req)) {
      return { ok: true, isHost: true, client: null };
    }
    const token = this.extractToken(req);
    const client = this.findClientByToken(token);
    if (!client) {
      return { ok: false, isHost: false, client: null };
    }
    client.lastSeen = new Date().toISOString();
    return { ok: true, isHost: false, client };
  }

  verifyTokenString(token, remoteAddress = '') {
    if (LOCAL_ADDRESSES.has(remoteAddress)) {
      return { ok: true, isHost: true, client: null };
    }
    const client = this.findClientByToken(token);
    if (!client) return { ok: false, isHost: false, client: null };
    client.lastSeen = new Date().toISOString();
    return { ok: true, isHost: false, client };
  }

  pairWithPinOrToken({ pin, pairToken, deviceName, deviceType, deviceId, ip }) {
    const limit = this.checkRateLimit(ip);
    if (!limit.allowed) {
      return { ok: false, status: 429, error: `Too many attempts. Try again in ${limit.waitSec}s.` };
    }

    const pinMatch =
      typeof pin === 'string' &&
      pin.replace(/\s+/g, '') === this.pin;
    const tokenMatch =
      typeof pairToken === 'string' &&
      pairToken.length >= 16 &&
      pairToken === this.oneTimeToken;

    if (!pinMatch && !tokenMatch) {
      this.recordFailure(ip);
      return { ok: false, status: 401, error: 'Invalid pairing code or expired QR link.' };
    }

    this.clearFailures(ip);

    const rawToken = crypto.randomBytes(28).toString('base64url');
    const tokenHash = this.hashToken(rawToken);
    const cleanName = String(deviceName || 'Controller Device').trim().slice(0, 48) || 'Controller Device';
    const cleanType = ['iphone', 'ipad', 'android', 'laptop', 'desktop'].includes(deviceType)
      ? deviceType
      : 'phone';
    const id = typeof deviceId === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(deviceId)
      ? deviceId
      : `client-${crypto.randomBytes(6).toString('hex')}`;

    const cfg = configStore.get();
    const existingIdx = cfg.pairedClients.findIndex((c) => c.id === id);
    const record = {
      id,
      name: cleanName,
      type: cleanType,
      tokenHash,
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
