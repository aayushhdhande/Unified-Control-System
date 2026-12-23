import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { configStore } from './configStore.js';

const NATIVE_DIR = path.resolve(process.cwd(), 'server', 'native');
const EXE_PATH = path.join(NATIVE_DIR, 'WinControl.exe');
const BUILD_SCRIPT = path.join(NATIVE_DIR, 'build-native.ps1');

class WinControlBridge {
  constructor() {
    this.proc = null;
    this.rl = null;
    this.nextId = 1;
    this.pending = new Map(); // id -> { resolve, timer }
    this.ready = false;
    this.brightnessCache = { supported: false, level: 80, method: '', lastChecked: 0 };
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
      this.ready = false;
      this.proc = null;
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.resolve({ ok: false, error: 'daemon_exited' });
      }
      this.pending.clear();
    });

    // Push configurable process lists right after launch
    this.syncConfig().catch(() => {});
  }

  send(command, timeoutMs = 4000) {
    if (!this.proc) this.start();
    if (!this.proc || !this.proc.stdin.writable) {
      return Promise.resolve({ ok: false, error: 'native_unavailable' });
    }
    const id = this.nextId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          resolve({ ok: false, error: 'timeout' });
        }
      }, timeoutMs);
      this.pending.set(id, { resolve, timer });
      try {
        this.proc.stdin.write(`${id} ${command}\n`);
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok: false, error: 'write_failed' });
      }
    });
  }

  syncConfig() {
    const cfg = configStore.get();
    const protectedList = Array.isArray(cfg.protectedProcesses) ? cfg.protectedProcesses : [];
    const trayList = Array.isArray(cfg.knownTrayProcesses) ? cfg.knownTrayProcesses : [];
    const payload = `protected=${protectedList.join(',')}\ntray=${trayList.join(',')}`;
    const b64 = Buffer.from(payload, 'utf8').toString('base64');
    return this.send(`setconfig ${b64}`, 3000);
  }

  getStatus() {
    return this.send('status');
  }

  getSysInfo() {
    return this.send('sysinfo', 3000);
  }

  listProcesses() {
    return this.send('processes', 4000);
  }

  killPid(pid) {
    const n = Number(pid);
    if (!Number.isInteger(n) || n <= 4) {
      return Promise.resolve({ ok: false, error: 'invalid_pid' });
    }
    return this.send(`killpid ${n}`, 5000);
  }

  getAudioSessions() {
    return this.send('audiosessions', 3500);
  }

  setSessionVolume(pid, level) {
    const p = Math.round(Number(pid) || 0);
    const clamped = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
    if (p <= 0) return Promise.resolve({ ok: false, error: 'invalid_pid' });
    return this.send(`setsessionvol ${p} ${clamped}`, 3000);
  }

  setSessionMute(pid, mode) {
    const p = Math.round(Number(pid) || 0);
    if (p <= 0) return Promise.resolve({ ok: false, error: 'invalid_pid' });
    const normalized = mode === 'toggle' ? 'toggle' : mode ? 'true' : 'false';
    return this.send(`setsessionmute ${p} ${normalized}`, 3000);
  }

  getAudioOutputs() {
    return this.send('audiooutputs', 3500);
  }

  setAudioOutput(deviceId) {
    const clean = String(deviceId || '').replace(/[\r\n]/g, '').trim();
    if (!clean) return Promise.resolve({ ok: false, error: 'missing_device_id' });
    return this.send(`setaudiooutput ${clean}`, 4000);
  }

  getClipboard() {
    return this.send('getclip', 3500);
  }

  setClipboard(text) {
    const str = String(text ?? '').slice(0, 16000);
    const b64 = Buffer.from(str, 'utf8').toString('base64');
    return this.send(`setclip ${b64}`, 3500);
  }

  captureScreenshot(maxWidth = 960, quality = 60) {
    const w = Math.max(320, Math.min(1920, Math.round(Number(maxWidth) || 960)));
    const q = Math.max(15, Math.min(90, Math.round(Number(quality) || 60)));
    return this.send(`screenshot ${w} ${q}`, 5000);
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

  mouseHScroll(delta) {
    const d = Math.max(-1200, Math.min(1200, Math.round(Number(delta) || 0)));
    if (d === 0) return Promise.resolve({ ok: true });
    return this.send(`mousehscroll ${d}`, 1500);
  }

  mouseZoom(delta) {
    const d = Math.max(-600, Math.min(600, Math.round(Number(delta) || 0)));
    if (d === 0) return Promise.resolve({ ok: true });
    return this.send(`mousezoom ${d}`, 1500);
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
      'left', 'right', 'up', 'down', 'pageup', 'pagedown', 'home', 'end',
      'selectall', 'copy', 'paste', 'undo', 'alttab',
      'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10', 'f11', 'f12',
    ]);
    const key = String(name || '').toLowerCase();
    if (!allowed.has(key)) return Promise.resolve({ ok: false, error: 'invalid_key' });
    return this.send(`sendkey ${key}`, 2000);
  }

  sendMacro(combo) {
    const clean = String(combo || '').trim().toLowerCase();
    if (!/^[a-z0-9+]{1,32}$/.test(clean)) {
      return Promise.resolve({ ok: false, error: 'invalid_macro' });
    }
    return this.send(`sendmacro ${clean}`, 2000);
  }

  ensureFullscreenBrowser(processName = '', titleHint = '') {
    const proc = String(processName || '').replace(/[\r\n|]/g, '').trim();
    const hint = String(titleHint || '').replace(/[\r\n|]/g, ' ').trim();
    const arg = proc ? `${proc}|${hint}` : hint;
    return this.send(`ensurefullscreen ${arg}`.trim(), 3500);
  }

  ensureFullscreenBrave(titleHint = '') {
    return this.ensureFullscreenBrowser('brave', titleHint);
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
        method: String(res.method || ''),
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
      this.brightnessCache = {
        supported: true,
        level: clamped,
        method: String(res.method || this.brightnessCache.method || ''),
        lastChecked: Date.now(),
      };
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
