import { spawn } from 'node:child_process';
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
    this.queue = [];
    this.inFlight = null;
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
      const current = this.inFlight;
      this.inFlight = null;
      if (current) {
        clearTimeout(current.timer);
        try {
          current.resolve(JSON.parse(line));
        } catch {
          current.resolve({ ok: false, error: 'bad_json' });
        }
      }
      this.flush();
    });

    this.proc.on('exit', () => {
      this.proc = null;
      if (this.inFlight) {
        clearTimeout(this.inFlight.timer);
        this.inFlight.resolve({ ok: false, error: 'bridge_exited' });
        this.inFlight = null;
      }
      while (this.queue.length > 0) {
        const job = this.queue.shift();
        clearTimeout(job.timer);
        job.resolve({ ok: false, error: 'bridge_exited' });
      }
    });
  }

  send(command, timeoutMs = 6000) {
    if (!this.proc) this.start();
    if (!this.proc?.stdin.writable) {
      return Promise.resolve({ ok: false, fallback: true, error: 'bridge_unavailable' });
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.inFlight && this.inFlight.resolve === resolve) {
          this.inFlight = null;
          this.flush();
        }
        resolve({ ok: false, fallback: true, error: 'timeout' });
      }, timeoutMs);
      this.queue.push({ command, resolve, timer });
      this.flush();
    });
  }

  flush() {
    if (this.inFlight || this.queue.length === 0 || !this.proc?.stdin.writable) return;
    const job = this.queue.shift();
    this.inFlight = job;
    try {
      this.proc.stdin.write(`${job.command}\n`);
    } catch {
      clearTimeout(job.timer);
      this.inFlight = null;
      job.resolve({ ok: false, fallback: true, error: 'write_failed' });
    }
  }

  async getSnapshot(includeArt = true) {
    const res = await this.send(includeArt ? 'status' : 'quick', 5500);
    if (!res || !res.ok) {
      return this.lastSnapshot;
    }
    const merged = {
      ...EMPTY_MEDIA,
      ...res,
      appLabel: friendlyAppName(res.app),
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
