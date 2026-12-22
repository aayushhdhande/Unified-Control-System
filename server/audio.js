import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const NATIVE_DIR = path.resolve(process.cwd(), 'server', 'native');
const EXE_PATH = path.join(NATIVE_DIR, 'WinControl.exe');
const BUILD_SCRIPT = path.join(NATIVE_DIR, 'build-native.ps1');

class WinControlBridge {
  constructor() {
    this.proc = null;
    this.rl = null;
    this.queue = [];
    this.inFlight = null;
    this.ready = false;
    this.brightnessCache = { supported: false, level: 80, lastChecked: 0 };
  }

  ensureBinary() {
    if (fs.existsSync(EXE_PATH)) return true;
    try {
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', BUILD_SCRIPT],
        { stdio: 'pipe', timeout: 20000, windowsHide: true }
      );
      return fs.existsSync(EXE_PATH);
    } catch (err) {
      console.warn('[WinControl] Native helper compile failed:', err.message);
      return false;
    }
  }

  start() {
    if (this.proc) return;
    if (!this.ensureBinary()) return;

    this.proc = spawn(EXE_PATH, ['--daemon'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.ready = true;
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
      this.ready = false;
      this.proc = null;
      if (this.inFlight) {
        clearTimeout(this.inFlight.timer);
        this.inFlight.resolve({ ok: false, error: 'daemon_exited' });
        this.inFlight = null;
      }
      while (this.queue.length > 0) {
        const job = this.queue.shift();
        clearTimeout(job.timer);
        job.resolve({ ok: false, error: 'daemon_exited' });
      }
    });
  }

  send(command, timeoutMs = 4000) {
    if (!this.proc) this.start();
    if (!this.proc || !this.proc.stdin.writable) {
      return Promise.resolve({ ok: false, error: 'native_unavailable' });
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.inFlight && this.inFlight.resolve === resolve) {
          this.inFlight = null;
          this.flush();
        }
        resolve({ ok: false, error: 'timeout' });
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
      job.resolve({ ok: false, error: 'write_failed' });
    }
  }

  getStatus() {
    return this.send('status');
  }

  setVolume(level) {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
    return this.send(`setvol ${clamped}`);
  }

  setMute(mode) {
    const normalized = mode === 'toggle' ? 'toggle' : mode ? 'true' : 'false';
    return this.send(`mute ${normalized}`);
  }

  sendMediaKey(key) {
    return this.send(`key ${key}`);
  }

  displayOff() {
    return this.send('displayoff');
  }

  lockWorkstation() {
    return this.send('lock');
  }

  sleep() {
    return this.send('sleep');
  }

  hibernate() {
    return this.send('hibernate');
  }

  listWindows() {
    return this.send('windows', 3000);
  }

  focusWindow(hwnd) {
    return this.send(`focus ${String(hwnd).trim()}`, 3000);
  }

  closeWindow(hwnd) {
    return this.send(`endwindow ${String(hwnd).trim()}`, 6000);
  }

  getDesktops() {
    return this.send('desktops', 2000);
  }

  switchDesktop(index) {
    const idx = Math.max(1, Math.round(Number(index) || 1));
    return this.send(`switchdesktop ${idx}`, 4000);
  }

  mouseMove(dx, dy) {
    const x = Math.max(-500, Math.min(500, Math.round(Number(dx) || 0)));
    const y = Math.max(-500, Math.min(500, Math.round(Number(dy) || 0)));
    if (x === 0 && y === 0) return Promise.resolve({ ok: true });
    return this.send(`mousemove ${x} ${y}`, 1500);
  }

  mouseButton(action, button = 'left') {
    const act = action === 'down' ? 'mousedown' : action === 'up' ? 'mouseup' : 'mouseclick';
    const btn = button === 'right' ? 'right' : button === 'middle' ? 'middle' : 'left';
    return this.send(`${act} ${btn}`, 1500);
  }

  mouseScroll(delta) {
    const d = Math.max(-1200, Math.min(1200, Math.round(Number(delta) || 0)));
    if (d === 0) return Promise.resolve({ ok: true });
    return this.send(`mousescroll ${d}`, 1500);
  }

  showDesktop() {
    return this.send('showdesktop', 2000);
  }

  typeText(rawText) {
    const str = String(rawText ?? '').slice(0, 1000);
    if (!str) return Promise.resolve({ ok: true });
    const b64 = Buffer.from(str, 'utf8').toString('base64');
    return this.send(`typetext ${b64}`, 4000);
  }

  sendSpecialKey(name) {
    const allowed = new Set([
      'enter', 'backspace', 'tab', 'esc', 'space', 'delete',
      'left', 'right', 'up', 'down',
      'selectall', 'copy', 'paste', 'undo', 'alttab',
    ]);
    const key = String(name || '').toLowerCase();
    if (!allowed.has(key)) return Promise.resolve({ ok: false, error: 'invalid_key' });
    return this.send(`sendkey ${key}`, 2000);
  }

  ensureFullscreenBrave(titleHint = '') {
    const clean = String(titleHint || '').replace(/[\r\n]/g, ' ').trim();
    return this.send(`ensurefullscreen ${clean}`.trim(), 3500);
  }

  closeAllApps(includeTray = true) {
    return this.send(includeTray ? 'closeall' : 'closeall notray', 20000);
  }

  async getBrightness(force = false) {
    if (!force && Date.now() - this.brightnessCache.lastChecked < 10_000) {
      return this.brightnessCache;
    }
    const res = await this.send('getbrightness', 2500);
    if (res && typeof res.supported === 'boolean') {
      this.brightnessCache = {
        supported: Boolean(res.supported),
        level: Number.isFinite(res.level) ? res.level : 0,
        lastChecked: Date.now(),
      };
    } else {
      this.brightnessCache = { ...this.brightnessCache, supported: false, lastChecked: Date.now() };
    }
    return this.brightnessCache;
  }

  async setBrightness(level) {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
    const res = await this.send(`setbrightness ${clamped}`, 2500);
    if (res?.ok) {
      this.brightnessCache = { supported: true, level: clamped, lastChecked: Date.now() };
      return res;
    }
    return {
      ok: false,
      supported: Boolean(res?.supported),
      level: this.brightnessCache.level,
      error: res?.error || 'brightness_unavailable',
    };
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

export const winControl = new WinControlBridge();
