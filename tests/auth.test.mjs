import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ORIG_CWD = process.cwd();
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-auth-test-'));
process.chdir(TEMP_DIR);

const { configStore } = await import(new URL('../server/configStore.js', import.meta.url));
const { authManager } = await import(new URL('../server/auth.js', import.meta.url));

function resetConfig() {
  const cfg = configStore.get();
  cfg.trustProxy = false;
  cfg.pairedClients = [];
  cfg.apiKeys = [];
  cfg.pairingSecret = 'test-pairing-secret-0123456789abcdef';
  authManager.failedAttempts.clear();
  authManager.globalFailures = { count: 0, windowStart: 0, lockUntil: 0 };
  authManager.rotatePairingCode();
}

describe('authManager security & roles', () => {
  beforeEach(() => resetConfig());

  after(() => {
    process.chdir(ORIG_CWD);
    fs.rmSync(TEMP_DIR, { recursive: true, force: true });
  });

  it('denies loopback auto-trust when reverse-proxy headers are present', () => {
    assert.equal(authManager.isLocalRequest({ socket: { remoteAddress: '127.0.0.1' }, headers: {} }), true);
    assert.equal(authManager.isLocalRequest({ socket: { remoteAddress: '::1' }, headers: {} }), true);
    assert.equal(authManager.isLocalRequest({ socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: {} }), true);

    for (const hdr of [
      { 'x-forwarded-for': '203.0.113.10' },
      { forwarded: 'for=203.0.113.10' },
      { 'cf-connecting-ip': '203.0.113.10' },
      { 'x-real-ip': '203.0.113.10' },
    ]) {
      assert.equal(
        authManager.isLocalRequest({ socket: { remoteAddress: '127.0.0.1' }, headers: hdr }),
        false,
        `expected denial for header ${JSON.stringify(hdr)}`
      );
      assert.equal(
        authManager.verifyTokenString('', '127.0.0.1', hdr).ok,
        false,
        `expected WS denial for header ${JSON.stringify(hdr)}`
      );
    }
  });

  it('pairs via valid PIN and QR one-time token using HMAC-SHA256', () => {
    const pin = authManager.pin;
    const res = authManager.pairWithPinOrToken({
      pin,
      deviceName: 'Test iPhone',
      deviceType: 'iphone',
      deviceId: 'test-iphone-1',
      ip: '192.168.1.25',
    });
    assert.equal(res.ok, true);
    assert.equal(res.client.role, 'full');
    assert.equal(configStore.get().pairedClients[0].hashAlgo, 'hmac');

    const verified = authManager.verifyTokenString(res.token, '192.168.1.25', {});
    assert.equal(verified.ok, true);
    assert.equal(verified.isHost, false);
    assert.equal(verified.role, 'full');

    // One-time QR token rotates after use
    const qr1 = authManager.oneTimeToken;
    const qrRes = authManager.pairWithPinOrToken({
      pairToken: qr1,
      deviceName: 'Test iPad',
      deviceType: 'ipad',
      deviceId: 'test-ipad-1',
      ip: '192.168.1.26',
    });
    assert.equal(qrRes.ok, true);
    assert.notEqual(authManager.oneTimeToken, qr1);

    const replay = authManager.pairWithPinOrToken({
      pairToken: qr1,
      deviceName: 'Replay',
      deviceType: 'android',
      deviceId: 'replay-1',
      ip: '192.168.1.27',
    });
    assert.equal(replay.ok, false);
    assert.equal(replay.status, 401);
  });

  it('accepts legacy v1.x SHA-256 token hashes for backward compatibility', () => {
    const legacyToken = 'legacy-v1-token-abcdef123456';
    const legacyHash = crypto.createHash('sha256').update(legacyToken).digest('hex');
    configStore.get().pairedClients.push({
      id: 'legacy-phone',
      name: 'Old Phone',
      type: 'iphone',
      tokenHash: legacyHash,
    });
    const verified = authManager.verifyTokenString(legacyToken, '192.168.1.40', {});
    assert.equal(verified.ok, true);
    assert.equal(verified.role, 'full');
  });

  it('enforces admin, full, and media_only role permissions', () => {
    const adminAuth = { ok: true, isHost: false, client: { role: 'admin' } };
    const fullAuth = { ok: true, isHost: false, client: { role: 'full' } };
    const mediaAuth = { ok: true, isHost: false, client: { role: 'media_only' } };

    // Admin routes
    assert.equal(authManager.canAccessRoute(adminAuth, 'DELETE', '/clients/abc').allowed, true);
    assert.equal(authManager.canAccessRoute(fullAuth, 'DELETE', '/clients/abc').allowed, false);
    assert.equal(authManager.canAccessRoute(fullAuth, 'POST', '/devices/laptop/apps/custom', { kind: 'path' }).allowed, false);
    assert.equal(authManager.canAccessRoute(fullAuth, 'PATCH', '/companions/c1').allowed, false);
    assert.equal(authManager.canAccessRoute(fullAuth, 'PATCH', '/settings').allowed, false);
    assert.equal(authManager.canAccessRoute(fullAuth, 'POST', '/apikeys').allowed, false);
    assert.equal(authManager.canAccessRoute(fullAuth, 'POST', '/devices/laptop/apps/custom', { kind: 'url' }).allowed, true);

    // Media-only routes
    assert.equal(authManager.canAccessRoute(mediaAuth, 'GET', '/state').allowed, true);
    assert.equal(authManager.canAccessRoute(mediaAuth, 'POST', '/devices/laptop/media/toggle').allowed, true);
    assert.equal(authManager.canAccessRoute(mediaAuth, 'POST', '/devices/laptop/volume').allowed, true);
    assert.equal(authManager.canAccessRoute(mediaAuth, 'POST', '/devices/laptop/power').allowed, false);
    assert.equal(authManager.canAccessRoute(mediaAuth, 'POST', '/devices/laptop/clipboard').allowed, false);
    assert.equal(authManager.canAccessRoute(mediaAuth, 'GET', '/devices/laptop/screenshot').allowed, false);
  });

  it('creates, verifies, and revokes scoped API keys', () => {
    const created = authManager.createApiKey({ label: 'iOS Shortcut', role: 'media_only' });
    assert.equal(created.ok, true);
    assert.ok(created.key.startsWith('ucs_k_'));

    const verified = authManager.verifyTokenString(created.key, '192.168.1.99', {});
    assert.equal(verified.ok, true);
    assert.equal(verified.role, 'media_only');
    assert.equal(authManager.canAccessRoute(verified, 'POST', '/devices/laptop/power').allowed, false);
    assert.equal(authManager.canAccessRoute(verified, 'POST', '/devices/laptop/mute').allowed, true);

    assert.equal(authManager.revokeApiKey(created.apiKey.id), true);
    assert.equal(authManager.verifyTokenString(created.key, '192.168.1.99', {}).ok, false);
  });

  it('enforces per-IP and global rate limits and prunes stale entries', () => {
    for (let i = 0; i < 5; i += 1) {
      authManager.recordFailure('192.168.1.50', 1000);
    }
    assert.equal(authManager.checkRateLimit('192.168.1.50', 2000).allowed, false);
    assert.equal(authManager.checkRateLimit('192.168.1.51', 2000).allowed, true);

    // After global window * 2 with lock expired, prune deletes stale entry
    authManager.pruneExpiredAttempts(200_000);
    assert.equal(authManager.failedAttempts.has('192.168.1.50'), false);

    // Global lock after 20 total failures across distinct IPs
    for (let i = 0; i < 20; i += 1) {
      authManager.recordFailure(`10.0.0.${i}`, 300_000);
    }
    const g = authManager.checkRateLimit('10.0.0.250', 301_000);
    assert.equal(g.allowed, false);
    assert.equal(g.global, true);
  });
});
