import os from 'node:os';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import { execFile } from 'node:child_process';
import { winControl } from './audio.js';
import { mediaService } from './media.js';
import { appsService } from './apps.js';
import { configStore } from './configStore.js';

const ALLOWED_SCENE_ICONS = new Set([
  'sparkles', 'lock', 'moon', 'clock', 'gamepad', 'film', 'music', 'power', 'globe', 'monitor-off', 'volume-x',
]);
const ALLOWED_MEDIA_COMMANDS = new Set(['play', 'pause', 'toggle', 'next', 'previous', 'stop']);
const ALLOWED_POWER_COMMANDS = new Set(['lock', 'displayoff', 'sleep', 'hibernate', 'restart', 'shutdown']);
const ALLOWED_MODIFIERS = new Set(['ctrl', 'control', 'alt', 'shift', 'win', 'meta', 'cmd']);
const ALLOWED_SPECIAL_KEYS = new Set([
  'enter', 'return', 'backspace', 'bksp', 'tab', 'esc', 'escape', 'space',
  'delete', 'del', 'left', 'up', 'right', 'down',
  'pageup', 'pgup', 'pagedown', 'pgdn', 'home', 'end',
  'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10', 'f11', 'f12',
]);

const KEY_ALIASES = {
  arrowleft: 'left',
  arrowup: 'up',
  arrowright: 'right',
  arrowdown: 'down',
  '←': 'left',
  '↑': 'up',
  '→': 'right',
  '↓': 'down',
  escape: 'esc',
  return: 'enter',
  delete: 'del',
  bksp: 'backspace',
  pgup: 'pageup',
  pgdn: 'pagedown',
};

function normalizeShortcutCombo(raw) {
  const parts = String(raw || '')
    .trim()
    .toLowerCase()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 4) {
    return { ok: false, error: 'Use 1 to 4 keys joined by + (e.g., ctrl+shift+s, win+right, or f11).' };
  }
  const normalized = [];
  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i];
    if (i < parts.length - 1) {
      if (!ALLOWED_MODIFIERS.has(p)) {
        return { ok: false, error: `Invalid modifier "${p}". Use ctrl, alt, shift, or win before the final key.` };
      }
      normalized.push(p === 'control' ? 'ctrl' : p === 'meta' || p === 'cmd' ? 'win' : p);
    } else {
      const mapped = KEY_ALIASES[p] || p;
      const isSingleAlnum = /^[a-z0-9]$/.test(mapped);
      if (!isSingleAlnum && !ALLOWED_SPECIAL_KEYS.has(mapped)) {
        return { ok: false, error: `Unsupported key "${p}". Use A-Z, 0-9, F1-F12, Enter, Esc, Tab, Space, arrows, Home/End, PgUp/PgDn, or Del.` };
      }
      normalized.push(mapped);
    }
  }
  const combo = normalized.join('+');
  if (!/^[a-z0-9+]{1,32}$/.test(combo)) {
    return { ok: false, error: 'Shortcut format is invalid.' };
  }
  return { ok: true, combo };
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class SystemService {
  constructor() {
    this.pendingPower = null;
  }

  sendWakeOnLan(rawMac, broadcastIp = '255.255.255.255', port = 9) {
    const hex = String(rawMac || '').replace(/[^0-9a-fA-F]/g, '');
    if (hex.length !== 12) {
      return Promise.resolve({ ok: false, error: 'Invalid MAC address. Use format AA:BB:CC:DD:EE:FF.' });
    }
    const macBytes = Buffer.from(hex, 'hex');
    const packet = Buffer.alloc(6 + 16 * 6, 0xff);
    for (let i = 0; i < 16; i += 1) {
      macBytes.copy(packet, 6 + i * 6);
    }
    return new Promise((resolve) => {
      const socket = dgram.createSocket('udp4');
      socket.on('error', (err) => {
        socket.close();
        resolve({ ok: false, error: err.message });
      });
      socket.bind(() => {
        socket.setBroadcast(true);
        socket.send(packet, 0, packet.length, port, broadcastIp, (err) => {
          socket.close();
          if (err) return resolve({ ok: false, error: err.message });
          resolve({ ok: true, mac: hex.match(/.{2}/g).join(':').toUpperCase(), broadcast: broadcastIp });
        });
      });
    });
  }

  classifyInterface(name, address) {
    const low = String(name || '').toLowerCase();
    if (/vethernet|hyper-v|wsl|docker|virtualbox|vmware|loopback|tailscale|zerotier|hamachi|nordlynx|wireguard|tun|tap/i.test(low)) {
      return { transport: 'virtual', label: 'Virtual Network', priority: 6 };
    }
    if (/bluetooth|bnep|pan\b/i.test(low)) {
      return { transport: 'bluetooth', label: 'Bluetooth Tether', priority: 1 };
    }
    if (/hotspot|local area connection\*|tether|rndis|apple mobile|iphone/i.test(low) || /^172\.20\.10\./.test(address)) {
      return { transport: 'hotspot', label: 'Hotspot / Tether', priority: 2 };
    }
    if (/wi-?fi|wireless|wlan/i.test(low)) {
      return { transport: 'wifi', label: 'Direct Wi-Fi', priority: 0 };
    }
    if (/usb/i.test(low)) {
      return { transport: 'usb', label: 'USB Tether', priority: 3 };
    }
    if (/ethernet|eth\d|lan/i.test(low)) {
      return { transport: 'ethernet', label: 'Ethernet', priority: 4 };
    }
    return { transport: 'other', label: 'Local Network', priority: 5 };
  }

  getLanAddresses() {
    const nets = os.networkInterfaces();
    const list = [];
    for (const [name, entries] of Object.entries(nets)) {
      for (const entry of entries || []) {
        if (entry.family === 'IPv4' && !entry.internal) {
          const meta = this.classifyInterface(name, entry.address);
          list.push({
            interface: name,
            address: entry.address,
            transport: meta.transport,
            label: meta.label,
            priority: meta.priority,
          });
        }
      }
    }
    list.sort((a, b) => a.priority - b.priority || a.address.localeCompare(b.address));
    return list;
  }

  getPrimaryLanUrl(port) {
    const list = this.getLanAddresses().filter((a) => a.transport !== 'virtual');
    const ip = list[0]?.address || this.getLanAddresses()[0]?.address || '127.0.0.1';
    return `http://${ip}:${port}`;
  }

  getConnectionEndpoints(port, relayUrl = '') {
    const seen = new Set();
    const endpoints = [];
    const push = (ep) => {
      const normalized = String(ep.url || '').replace(/\/+$/, '');
      if (!normalized || seen.has(normalized)) return;
      seen.add(normalized);
      endpoints.push({ ...ep, url: normalized });
    };

    for (const net of this.getLanAddresses()) {
      if (net.transport === 'virtual') continue;
      push({
        url: `http://${net.address}:${port}`,
        host: net.address,
        interface: net.interface,
        transport: net.transport,
        label: net.label,
        priority: net.priority,
      });
    }

    const host = (os.hostname() || '').trim();
    if (host && /^[a-zA-Z0-9-]+$/.test(host)) {
      push({
        url: `http://${host}.local:${port}`,
        host: `${host}.local`,
        interface: 'mDNS',
        transport: 'mdns',
        label: 'Local Hostname',
        priority: 5,
      });
    }

    const cleanRelay = String(relayUrl || '').trim().replace(/\/+$/, '');
    if (cleanRelay) {
      try {
        const parsed = new URL(cleanRelay);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          push({
            url: parsed.origin,
            host: parsed.host,
            interface: 'Relay',
            transport: 'relay',
            label: 'Cloud Relay',
            priority: 10,
          });
        }
      } catch {
        // Ignore invalid saved relay URL
      }
    }

    endpoints.sort((a, b) => a.priority - b.priority);
    return endpoints;
  }

  async getTelemetry() {
    const [audio, brightness, desktops] = await Promise.all([
      winControl.getStatus(),
      winControl.getBrightness(false),
      winControl.getDesktops(),
    ]);

    return {
      hostname: os.hostname(),
      platform: os.platform(),
      release: os.release(),
      audio: {
        volume: audio?.ok && audio.volume >= 0 ? audio.volume : 50,
        muted: Boolean(audio?.muted),
        available: Boolean(audio?.ok && audio.volume >= 0),
      },
      battery: {
        hasBattery: Boolean(audio?.hasBattery),
        percent: audio?.hasBattery ? audio.batteryPercent : null,
        charging: Boolean(audio?.charging),
      },
      brightness: {
        supported: Boolean(brightness?.supported),
        level: brightness?.level ?? 0,
      },
      desktops: {
        count: desktops?.ok && desktops.count >= 1 ? desktops.count : 1,
        current: desktops?.ok && desktops.current >= 1 ? desktops.current : 1,
      },
      pendingPower: this.getActivePendingPower(),
      lanAddresses: this.getLanAddresses(),
    };
  }

  getActivePendingPower() {
    if (!this.pendingPower) return null;
    if (Date.now() >= this.pendingPower.executesAt) {
      this.pendingPower = null;
      return null;
    }
    return {
      ...this.pendingPower,
      remainingSec: Math.max(0, Math.ceil((this.pendingPower.executesAt - Date.now()) / 1000)),
    };
  }

  runShutdownExe(args) {
    return new Promise((resolve) => {
      execFile('shutdown.exe', args, { windowsHide: true, timeout: 5000 }, (err, _stdout, stderr) => {
        if (err) return resolve({ ok: false, error: (stderr || err.message || 'Command failed').trim() });
        resolve({ ok: true });
      });
    });
  }

  async executePower(action, options = {}) {
    const verb = String(action || '').toLowerCase();
    const cfg = configStore.get();
    const delaySec = Math.max(5, Math.min(120, Math.round(Number(options.delaySec ?? cfg.shutdownDelaySec) || 15)));

    if (verb === 'abort' || verb === 'cancel') {
      const res = await this.runShutdownExe(['/a']);
      this.pendingPower = null;
      return { ok: true, action: 'abort', message: 'Scheduled power action canceled.', nativeOk: res.ok };
    }

    if (verb === 'displayoff' || verb === 'screenoff') {
      const res = await winControl.displayOff();
      return { ...res, action: 'displayoff', message: 'Laptop display turned off (PC stays awake).' };
    }

    if (verb === 'lock') {
      const res = await winControl.lockWorkstation();
      return { ...res, action: 'lock', message: res.ok ? 'Laptop locked.' : 'Unable to lock laptop.' };
    }

    if (verb === 'sleep') {
      setTimeout(() => winControl.sleep(), 450);
      return { ok: true, action: 'sleep', message: 'Putting laptop to sleep...' };
    }

    if (verb === 'hibernate') {
      setTimeout(() => winControl.hibernate(), 450);
      return { ok: true, action: 'hibernate', message: 'Hibernating laptop...' };
    }

    if (verb === 'shutdown') {
      const res = await this.runShutdownExe([
        '/s',
        '/t',
        String(delaySec),
        '/c',
        'Shutdown requested from Unified Control System.',
      ]);
      if (res.ok) {
        this.pendingPower = {
          action: 'shutdown',
          delaySec,
          executesAt: Date.now() + delaySec * 1000,
        };
      }
      return {
        ...res,
        action: 'shutdown',
        pendingPower: this.getActivePendingPower(),
        message: res.ok ? `Shutting down in ${delaySec}s. Tap Cancel to abort.` : res.error,
      };
    }

    if (verb === 'restart') {
      const res = await this.runShutdownExe([
        '/r',
        '/t',
        String(delaySec),
        '/c',
        'Restart requested from Unified Control System.',
      ]);
      if (res.ok) {
        this.pendingPower = {
          action: 'restart',
          delaySec,
          executesAt: Date.now() + delaySec * 1000,
        };
      }
      return {
        ...res,
        action: 'restart',
        pendingPower: this.getActivePendingPower(),
        message: res.ok ? `Restarting in ${delaySec}s. Tap Cancel to abort.` : res.error,
      };
    }

    return { ok: false, error: `Unknown power action "${verb}".` };
  }

  validateSceneActions(rawActions) {
    if (!Array.isArray(rawActions) || rawActions.length === 0) {
      return { ok: false, error: 'Add at least one action step to the scene.' };
    }
    if (rawActions.length > 20) {
      return { ok: false, error: 'Scenes support up to 20 sequential steps.' };
    }

    const actions = [];
    for (const step of rawActions) {
      const type = String(step?.type || '');
      if (type === 'launchApp') {
        const target = String(step.target || '').trim();
        if (!target) return { ok: false, error: 'Select an app for the Launch App step.' };
        actions.push({ type: 'launchApp', target });
      } else if (type === 'openBrave' || type === 'openUrl') {
        const check = appsService.validateCustomTarget(step.url, 'url');
        if (!check.ok) return check;
        const parsed = new URL(check.target);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return { ok: false, error: 'Open URL only supports http:// or https:// websites.' };
        }
        actions.push({
          type: type === 'openBrave' ? 'openBrave' : 'openUrl',
          url: check.target,
          newWindow: Boolean(step.newWindow),
          fullscreen: Boolean(step.fullscreen),
        });
      } else if (type === 'wait') {
        const sec = Math.max(0.5, Math.min(30, Number(step.seconds) || 1));
        actions.push({ type: 'wait', seconds: sec });
      } else if (type === 'volume') {
        const val = Math.max(0, Math.min(100, Math.round(Number(step.value) || 0)));
        actions.push({ type: 'volume', value: val });
      } else if (type === 'mute') {
        actions.push({ type: 'mute', value: Boolean(step.value) });
      } else if (type === 'brightness') {
        const val = Math.max(0, Math.min(100, Math.round(Number(step.value) || 0)));
        actions.push({ type: 'brightness', value: val });
      } else if (type === 'media') {
        const cmd = String(step.command || '').toLowerCase();
        if (!ALLOWED_MEDIA_COMMANDS.has(cmd)) return { ok: false, error: 'Invalid media command step.' };
        actions.push({ type: 'media', command: cmd });
      } else if (type === 'shortcut') {
        const check = normalizeShortcutCombo(step.combo);
        if (!check.ok) return check;
        actions.push({ type: 'shortcut', combo: check.combo });
      } else if (type === 'desktop') {
        const idx = Math.max(1, Math.min(20, Math.round(Number(step.value) || 1)));
        actions.push({ type: 'desktop', value: idx });
      } else if (type === 'power') {
        const cmd = String(step.command || '').toLowerCase();
        if (!ALLOWED_POWER_COMMANDS.has(cmd)) return { ok: false, error: 'Invalid power action step.' };
        actions.push({ type: 'power', command: cmd });
      } else {
        return { ok: false, error: `Unsupported action step type "${type}".` };
      }
    }

    return { ok: true, actions };
  }

  createScene(payload) {
    const name = String(payload?.name || '').trim().slice(0, 40);
    if (!name) return { ok: false, error: 'Scene name is required.' };
    const validated = this.validateSceneActions(payload?.actions);
    if (!validated.ok) return validated;

    const icon = ALLOWED_SCENE_ICONS.has(payload?.icon) ? payload.icon : 'sparkles';
    const color = /^#[0-9a-fA-F]{6}$/.test(payload?.color) ? payload.color : '#6366f1';
    const description = String(payload?.description || '').trim().slice(0, 120);

    const scene = {
      id: `scene-${crypto.randomBytes(5).toString('hex')}`,
      name,
      icon,
      color,
      description,
      actions: validated.actions,
    };

    const cfg = configStore.get();
    cfg.scenes.push(scene);
    configStore.save();
    return { ok: true, scene };
  }

  updateScene(sceneId, payload) {
    const cfg = configStore.get();
    const scene = (cfg.scenes || []).find((s) => s.id === sceneId);
    if (!scene) return { ok: false, error: 'Scene not found.' };

    const name = String(payload?.name ?? scene.name).trim().slice(0, 40);
    if (!name) return { ok: false, error: 'Scene name is required.' };
    const validated = this.validateSceneActions(payload?.actions ?? scene.actions);
    if (!validated.ok) return validated;

    scene.name = name;
    scene.icon = ALLOWED_SCENE_ICONS.has(payload?.icon) ? payload.icon : scene.icon;
    scene.color = /^#[0-9a-fA-F]{6}$/.test(payload?.color) ? payload.color : scene.color;
    scene.description = String(payload?.description ?? scene.description ?? '').trim().slice(0, 120);
    scene.actions = validated.actions;
    configStore.save();
    return { ok: true, scene };
  }

  deleteScene(sceneId) {
    const cfg = configStore.get();
    const before = cfg.scenes.length;
    cfg.scenes = cfg.scenes.filter((s) => s.id !== sceneId);
    configStore.save();
    return cfg.scenes.length < before;
  }

  async runScene(sceneId) {
    const cfg = configStore.get();
    const scene = (cfg.scenes || []).find((s) => s.id === sceneId);
    if (!scene) return { ok: false, error: 'Scene not found.' };

    const results = [];
    for (const step of scene.actions || []) {
      if (step.type === 'wait') {
        await sleepMs(Math.max(500, Math.min(30000, Number(step.seconds || 1) * 1000)));
        results.push({ step: 'wait', ok: true });
      } else if (step.type === 'volume') {
        results.push({ step: 'volume', ...(await winControl.setVolume(step.value)) });
      } else if (step.type === 'mute') {
        results.push({ step: 'mute', ...(await winControl.setMute(Boolean(step.value))) });
      } else if (step.type === 'brightness') {
        results.push({ step: 'brightness', ...(await winControl.setBrightness(step.value)) });
      } else if (step.type === 'media') {
        results.push({ step: 'media', ...(await mediaService.control(step.command)) });
      } else if (step.type === 'shortcut') {
        results.push({ step: 'shortcut', ...(await winControl.sendMacro(step.combo)) });
      } else if (step.type === 'desktop') {
        results.push({ step: 'desktop', ...(await winControl.switchDesktop(Number(step.value) || 1)) });
      } else if (step.type === 'launchApp') {
        results.push({ step: 'launchApp', ...(await appsService.launchById(step.target)) });
      } else if (step.type === 'openBrave' || step.type === 'openUrl') {
        results.push({
          step: step.type,
          ...appsService.openUrl(step.url, {
            newWindow: Boolean(step.newWindow),
            fullscreen: Boolean(step.fullscreen),
          }),
        });
      } else if (step.type === 'power') {
        results.push({ step: 'power', ...(await this.executePower(step.command)) });
      }
    }

    return { ok: true, scene, results };
  }
}

export const systemService = new SystemService();
