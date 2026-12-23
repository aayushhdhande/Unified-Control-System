import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

export const DEFAULT_PROTECTED_PROCESSES = [
  'explorer',
  'dwm',
  'csrss',
  'wininit',
  'winlogon',
  'services',
  'lsass',
  'svchost',
  'smss',
  'System',
  'Idle',
  'Registry',
  'Memory Compression',
  'fontdrvhost',
  'sihost',
  'taskhostw',
  'RuntimeBroker',
  'ShellExperienceHost',
  'StartMenuExperienceHost',
  'SearchHost',
  'SearchApp',
  'TextInputHost',
  'Widgets',
  'WidgetService',
  'LockApp',
  'ctfmon',
  'TabTip',
  'LogonUI',
  'conhost',
  'audiodg',
  'WmiPrvSE',
  'spoolsv',
  'SecurityHealthService',
  'SecurityHealthSystray',
  'MsMpEng',
  'NisSrv',
  'NVDisplay.Container',
  'nvcontainer',
  'NVIDIA Overlay',
  'NVIDIA Share',
  'RtkAudUService',
  'RtkAudUService64',
  'Nahimic',
  'NahimicSvc64',
  'NahimicService',
  'WinControl',
  'MediaBridge',
  'UnifiedControlSystem',
  'dllhost',
  'dasHost',
  'WUDFHost',
];

export const DEFAULT_KNOWN_TRAY_PROCESSES = [
  'EpicGamesLauncher',
  'EpicWebHelper',
  'UnrealCEFSubProcess',
  'steam',
  'steamwebhelper',
  'Discord',
  'Spotify',
  'RiotClientServices',
  'RiotClientUx',
  'RiotClientUxRender',
  'obs64',
  'obs-ffmpeg-mux',
  'Battle.net',
  'EADesktop',
  'EALaunchHelper',
  'UbisoftConnect',
  'upc',
  'Overwolf',
  'brave',
  'chrome',
  'msedge',
  'firefox',
  'vlc',
  'Telegram',
  'WhatsApp',
  'Slack',
  'Teams',
  'ms-teams',
  'Zoom',
];

export function createDefaultConfig() {
  const hostname = os.hostname() || 'Windows Laptop';
  return {
    setupComplete: false,
    homeName: 'My Room',
    theme: 'midnight',
    port: Number(process.env.PORT) || 3847,
    trustProxy: false,
    tlsCertPath: '',
    tlsKeyPath: '',
    webhookAllowlist: [],
    preferredBrowser: 'default',
    relayUrl: '',
    shutdownDelaySec: 15,
    instantLock: false,
    protectedProcesses: [...DEFAULT_PROTECTED_PROCESSES],
    knownTrayProcesses: [...DEFAULT_KNOWN_TRAY_PROCESSES],
    batteryAlerts: {
      enabled: false,
      lowThreshold: 20,
      highThreshold: 100,
    },
    apiKeys: [],
    wakeDevices: [],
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
        description: 'Open a fullscreen clock in your browser',
        actions: [
          {
            type: 'openUrl',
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
        description: 'Open YouTube Music in your browser',
        actions: [
          {
            type: 'openUrl',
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
      const pairedClients = Array.isArray(raw.pairedClients)
        ? raw.pairedClients.map((c) => ({
            ...c,
            role: ['admin', 'full', 'media_only'].includes(c?.role) ? c.role : 'full',
          }))
        : [];
      this.data = {
        ...defaults,
        ...raw,
        setupComplete: existingSetupComplete,
        trustProxy: Boolean(raw.trustProxy),
        tlsCertPath: typeof raw.tlsCertPath === 'string' ? raw.tlsCertPath : '',
        tlsKeyPath: typeof raw.tlsKeyPath === 'string' ? raw.tlsKeyPath : '',
        webhookAllowlist: Array.isArray(raw.webhookAllowlist) ? raw.webhookAllowlist : [],
        preferredBrowser: ['default', 'brave', 'chrome', 'edge', 'firefox'].includes(raw.preferredBrowser)
          ? raw.preferredBrowser
          : 'default',
        protectedProcesses: Array.isArray(raw.protectedProcesses)
          ? raw.protectedProcesses
          : defaults.protectedProcesses,
        knownTrayProcesses: Array.isArray(raw.knownTrayProcesses)
          ? raw.knownTrayProcesses
          : defaults.knownTrayProcesses,
        batteryAlerts: {
          ...defaults.batteryAlerts,
          ...(raw.batteryAlerts && typeof raw.batteryAlerts === 'object' ? raw.batteryAlerts : {}),
        },
        apiKeys: Array.isArray(raw.apiKeys) ? raw.apiKeys : [],
        wakeDevices: Array.isArray(raw.wakeDevices) ? raw.wakeDevices : [],
        laptopDevice: { ...defaults.laptopDevice, ...(raw.laptopDevice || {}) },
        companionDevices: Array.isArray(raw.companionDevices) ? raw.companionDevices : defaults.companionDevices,
        customApps: Array.isArray(raw.customApps) ? raw.customApps : defaults.customApps,
        favoriteAppIds: Array.isArray(raw.favoriteAppIds) ? raw.favoriteAppIds : defaults.favoriteAppIds,
        pairedClients,
        scenes: Array.isArray(raw.scenes) ? raw.scenes : defaults.scenes,
        pairingSecret:
          typeof raw.pairingSecret === 'string' && raw.pairingSecret.length >= 16
            ? raw.pairingSecret
            : defaults.pairingSecret,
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
