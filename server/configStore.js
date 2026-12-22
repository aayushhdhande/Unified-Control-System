import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

export function createDefaultConfig() {
  const hostname = os.hostname() || 'Windows Laptop';
  return {
    setupComplete: false,
    homeName: 'My Room',
    theme: 'midnight',
    port: Number(process.env.PORT) || 3847,
    relayUrl: '',
    shutdownDelaySec: 15,
    instantLock: false,
    laptopDevice: {
      id: 'laptop-primary',
      name: hostname,
      type: 'laptop',
      room: 'Desk & Workspace',
      platform: 'Windows 11',
    },
    pairedClients: [],
    companionDevices: [
      {
        id: 'companion-primary',
        name: 'iPhone',
        type: 'iphone',
        room: 'Mobile Devices',
        platform: 'iOS',
        optional: false,
        statusLabel: 'Web Companion',
        webhookUrl: '',
        webhookLabel: 'iOS Shortcut Webhook',
        notes: 'Open the web app in Safari and tap Share -> Add to Home Screen for instant control and live presence.',
      },
    ],
    favoriteAppIds: [],
    customApps: [
      {
        id: 'app-brave',
        name: 'Brave',
        appId: 'Brave',
        kind: 'startapp',
        category: 'Browser',
        color: '#fb542b',
      },
    ],
    scenes: [
      {
        id: 'scene-lock-desk',
        name: 'Lock Desk',
        icon: 'lock',
        color: '#c97834',
        description: 'Lock your Windows laptop',
        actions: [{ type: 'power', command: 'lock' }],
      },
      {
        id: 'scene-good-night',
        name: 'Good Night',
        icon: 'moon',
        color: '#5e64b8',
        description: 'Shut down your Windows laptop',
        actions: [{ type: 'power', command: 'shutdown' }],
      },
      {
        id: 'scene-standby-mode',
        name: 'Standby Mode',
        icon: 'clock',
        color: '#3a88a8',
        description: 'Open a fullscreen clock in Brave Browser',
        actions: [
          {
            type: 'openBrave',
            url: 'https://time.is/',
            newWindow: true,
            fullscreen: true,
          },
        ],
      },
      {
        id: 'scene-music',
        name: 'Music',
        icon: 'music',
        color: '#b85a64',
        description: 'Open YouTube Music in Brave Browser',
        actions: [
          {
            type: 'openBrave',
            url: 'https://music.youtube.com',
            newWindow: false,
            fullscreen: false,
          },
        ],
      },
    ],
    pairingSecret: crypto.randomBytes(24).toString('hex'),
  };
}

class ConfigStore {
  constructor() {
    this.data = null;
    this.load();
  }

  load() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(CONFIG_PATH)) {
      this.data = createDefaultConfig();
      this.save();
      return;
    }
    try {
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      const defaults = createDefaultConfig();
      // Preserve existing configured installs without re-showing first-run setup.
      const existingSetupComplete =
        typeof raw.setupComplete === 'boolean' ? raw.setupComplete : true;
      this.data = {
        ...defaults,
        ...raw,
        setupComplete: existingSetupComplete,
        laptopDevice: { ...defaults.laptopDevice, ...(raw.laptopDevice || {}) },
        companionDevices: Array.isArray(raw.companionDevices) ? raw.companionDevices : defaults.companionDevices,
        customApps: Array.isArray(raw.customApps) ? raw.customApps : defaults.customApps,
        favoriteAppIds: Array.isArray(raw.favoriteAppIds) ? raw.favoriteAppIds : defaults.favoriteAppIds,
        pairedClients: Array.isArray(raw.pairedClients) ? raw.pairedClients : [],
        scenes: Array.isArray(raw.scenes) ? raw.scenes : defaults.scenes,
      };
    } catch {
      this.data = createDefaultConfig();
      this.save();
    }
  }

  save() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${CONFIG_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, CONFIG_PATH);
  }

  get() {
    return this.data;
  }

  patch(partial) {
    this.data = { ...this.data, ...partial };
    this.save();
    return this.data;
  }
}

export const configStore = new ConfigStore();
