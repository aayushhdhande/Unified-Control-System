import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { winControl } from './audio.js';

const NATIVE_DIR = path.resolve(process.cwd(), 'server', 'native');
const NATIVE_EXE = path.join(NATIVE_DIR, 'MediaBridge.exe');
const BRIDGE_SCRIPT = path.join(NATIVE_DIR, 'media-bridge.ps1');

const EMPTY_MEDIA = {
  ok: true,
  hasSession: false,
  status: 'stopped',
  title: '',
  artist: '',
  album: '',
  app: '',
  positionSec: 0,
  durationSec: 0,
  artworkHash: '',
  artworkUrl: '',
  artwork: '',
  canPlayPause: true,
  canNext: true,
  canPrevious: true,
};

function friendlyAppName(rawId) {
  if (!rawId) return 'System Media';
  const low = rawId.toLowerCase();
  if (low.includes('spotify')) return 'Spotify';
  if (low.includes('chrome')) return 'Google Chrome';
  if (low.includes('msedge') || low.includes('edge')) return 'Microsoft Edge';
  if (low.includes('firefox')) return 'Firefox';
  if (low.includes('brave')) return 'Brave';
  if (low.includes('applemusic') || low.includes('itunes')) return 'Apple Music';
  if (low.includes('vlc')) return 'VLC Media Player';
  if (low.includes('zunevideo') || low.includes('zunemusic') || low.includes('mediaplayer')) return 'Windows Media Player';
  if (low.includes('netflix')) return 'Netflix';
  const cleaned = rawId.replace(/\.exe$/i, '').split('!')[0].split('.').pop() || rawId;
  return cleaned.length > 28 ? `${cleaned.slice(0, 28)}...` : cleaned;
}

class MediaService {
  constructor() {
    this.proc = null;
    this.rl = null;
    this.nextId = 1;
    this.pending = new Map(); // id -> { resolve, timer }
    this.artworkCache = new Map(); // hash -> { buffer, mime }
    this.lastSnapshot = { ...EMPTY_MEDIA, appLabel: '' };
  }

  start() {
    if (this.proc) return;
    if (fs.existsSync(NATIVE_EXE)) {
      this.proc = spawn(NATIVE_EXE, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } else {
      this.proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', BRIDGE_SCRIPT],
        { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
      );
    }
    this.rl = readline.createInterface({ input: this.proc.stdout });

    this.rl.on('line', (line) => {
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        return;
      }
      if (parsed && typeof parsed.id === 'number' && this.pending.has(parsed.id)) {
        const entry = this.pending.get(parsed.id);
        this.pending.delete(parsed.id);
        clearTimeout(entry.timer);
        entry.resolve(parsed);
      }
    });

    this.proc.on('exit', () => {
      this.proc = null;
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.resolve({ ok: false, fallback: true, error: 'bridge_exited' });
      }
      this.pending.clear();
    });
  }

  send(command, timeoutMs = 6000) {
    if (!this.proc) this.start();
    if (!this.proc?.stdin.writable) {
      return Promise.resolve({ ok: false, fallback: true, error: 'bridge_unavailable' });
    }
    const id = this.nextId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          resolve({ ok: false, fallback: true, error: 'timeout' });
        }
      }, timeoutMs);
      this.pending.set(id, { resolve, timer });
      try {
        this.proc.stdin.write(`${id} ${command}\n`);
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok: false, fallback: true, error: 'write_failed' });
      }
    });
  }

  cacheArtwork(hash, mime, buffer) {
    if (!hash || !buffer || buffer.length === 0) return;
    if (this.artworkCache.size >= 12) {
      const oldest = this.artworkCache.keys().next().value;
      if (oldest) this.artworkCache.delete(oldest);
    }
    this.artworkCache.set(hash, { buffer, mime: mime || 'image/jpeg' });
  }

  async getArtwork(hash) {
    const clean = String(hash || '').trim().toLowerCase();
    if (!/^[a-f0-9]{8,64}$/.test(clean)) return null;
    if (this.artworkCache.has(clean)) {
      return this.artworkCache.get(clean);
    }
    const res = await this.send(`getart ${clean}`, 4500);
    if (!res?.ok || !res.data) return null;
    const buffer = Buffer.from(res.data, 'base64');
    const mime = res.mime || 'image/jpeg';
    this.cacheArtwork(clean, mime, buffer);
    return { buffer, mime };
  }

  async getSnapshot(includeArt = true) {
    const res = await this.send(includeArt ? 'status' : 'quick', 5500);
    if (!res || !res.ok) {
      return this.lastSnapshot;
    }

    let artworkHash = typeof res.artworkHash === 'string' ? res.artworkHash : '';

    // Compatibility with legacy media-bridge.ps1 returning base64 data URL directly
    if (!artworkHash && typeof res.artwork === 'string' && res.artwork.startsWith('data:')) {
      const m = res.artwork.match(/^data:([^;]+);base64,(.+)$/);
      if (m) {
        const buffer = Buffer.from(m[2], 'base64');
        artworkHash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
        this.cacheArtwork(artworkHash, m[1], buffer);
      }
    }

    const artworkUrl = artworkHash ? `/api/devices/laptop/media/artwork/${artworkHash}` : '';
    const merged = {
      ...EMPTY_MEDIA,
      hasSession: Boolean(res.hasSession),
      status: res.status || 'stopped',
      title: res.title || '',
      artist: res.artist || '',
      album: res.album || '',
      app: res.app || '',
      appLabel: friendlyAppName(res.app),
      positionSec: Number(res.positionSec) || 0,
      durationSec: Number(res.durationSec) || 0,
      artworkHash,
      artworkUrl,
      // Never re-send raw base64 blobs over periodic WebSocket state frames!
      artwork: artworkUrl,
      canPlayPause: res.canPlayPause !== false,
      canNext: res.canNext !== false,
      canPrevious: res.canPrevious !== false,
    };
    this.lastSnapshot = merged;
    return merged;
  }

  async control(action, arg) {
    const allowed = new Set(['play', 'pause', 'toggle', 'next', 'previous', 'stop', 'seek']);
    const verb = String(action || '').toLowerCase();
    if (!allowed.has(verb)) {
      return { ok: false, error: `Unsupported media command: ${verb}` };
    }

    const command = verb === 'seek' ? `seek ${Math.max(0, Number(arg) || 0)}` : verb;
    const res = await this.send(command, 4000);

    // Fall back to virtual hardware media keys if no SMTC session handled it
    if ((!res || !res.ok || res.fallback) && verb !== 'seek') {
      const keyMap = {
        play: 'playpause',
        pause: 'playpause',
        toggle: 'playpause',
        next: 'next',
        previous: 'previous',
        stop: 'stop',
      };
      const keyRes = await winControl.sendMediaKey(keyMap[verb]);
      const snapshot = await this.getSnapshot(false);
      return { ok: Boolean(keyRes?.ok), method: 'media-key', media: snapshot };
    }

    const snapshot = await this.getSnapshot(false);
    return { ok: Boolean(res?.ok), method: 'smtc', media: snapshot };
  }

  stop() {
    if (this.proc?.stdin.writable) {
      try {
        this.proc.stdin.write('exit\n');
      } catch {
        this.proc.kill();
      }
    }
    this.proc = null;
  }
}

export const mediaService = new MediaService();
