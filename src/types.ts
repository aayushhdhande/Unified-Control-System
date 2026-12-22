export type ThemeId = 'twilight' | 'aurora' | 'dusk' | 'midnight' | 'morning';
export type DeviceType = 'laptop' | 'desktop' | 'iphone' | 'ipad' | 'android' | 'phone';
export type NavTab = 'home' | 'devices' | 'settings';

export interface LaptopDeviceConfig {
  id: string;
  name: string;
  type: 'laptop' | 'desktop';
  room: string;
  platform: string;
}

export interface CompanionDevice {
  id: string;
  name: string;
  type: 'iphone' | 'ipad' | 'android';
  room: string;
  platform: string;
  optional?: boolean;
  statusLabel: string;
  webhookUrl: string;
  webhookLabel: string;
  notes: string;
}

export type SceneActionType =
  | 'launchApp'
  | 'openBrave'
  | 'wait'
  | 'volume'
  | 'mute'
  | 'brightness'
  | 'media'
  | 'power';

export interface SceneAction {
  type: SceneActionType;
  value?: number | boolean;
  command?: string;
  target?: string;
  url?: string;
  newWindow?: boolean;
  fullscreen?: boolean;
  seconds?: number;
}

export interface SceneItem {
  id: string;
  name: string;
  icon: string;
  color: string;
  description: string;
  actions: SceneAction[];
}

export type ConnectionTransport =
  | 'wifi'
  | 'bluetooth'
  | 'hotspot'
  | 'usb'
  | 'ethernet'
  | 'mdns'
  | 'relay'
  | 'origin'
  | 'other'
  | 'virtual';

export interface ConnectionEndpoint {
  url: string;
  host: string;
  interface: string;
  transport: ConnectionTransport;
  label: string;
  priority: number;
  latencyMs?: number | null;
  reachable?: boolean;
}

export interface PublicConfig {
  setupComplete?: boolean;
  detectedHostname?: string;
  homeName: string;
  theme: ThemeId;
  shutdownDelaySec: number;
  instantLock: boolean;
  laptopDevice: LaptopDeviceConfig;
  companionDevices: CompanionDevice[];
  favoriteAppIds: string[];
  scenes: SceneItem[];
  lanUrl: string;
  lanAddresses: { interface: string; address: string; transport?: ConnectionTransport; label?: string }[];
  relayUrl?: string;
  endpoints?: ConnectionEndpoint[];
  port: number;
}

export interface PendingPower {
  action: 'shutdown' | 'restart';
  delaySec: number;
  executesAt: number;
  remainingSec: number;
}

export interface TelemetryState {
  hostname: string;
  platform: string;
  release: string;
  audio: {
    volume: number;
    muted: boolean;
    available: boolean;
  };
  battery: {
    hasBattery: boolean;
    percent: number | null;
    charging: boolean;
  };
  brightness: {
    supported: boolean;
    level: number;
  };
  desktops: {
    count: number;
    current: number;
  };
  pendingPower: PendingPower | null;
  lanAddresses: { interface: string; address: string }[];
}

export interface MediaState {
  ok: boolean;
  hasSession: boolean;
  status: 'playing' | 'paused' | 'stopped';
  title: string;
  artist: string;
  album: string;
  app: string;
  appLabel: string;
  positionSec: number;
  durationSec: number;
  artwork: string;
  canPlayPause: boolean;
  canNext: boolean;
  canPrevious: boolean;
}

export interface PresenceItem {
  id: string;
  name: string;
  type: DeviceType;
  isHost: boolean;
  battery: { percent: number | null; charging: boolean } | null;
  connectedAt: string;
  online: boolean;
}

export interface PairedClient {
  id: string;
  name: string;
  type: DeviceType;
  pairedAt: string;
  lastSeen: string;
  lastIp: string;
}

export interface UnifiedState {
  config: PublicConfig;
  telemetry: TelemetryState;
  media: MediaState;
  presence: PresenceItem[];
  pairedClients: PairedClient[];
  timestamp: number;
}

export interface AppItem {
  id: string;
  name: string;
  kind: string;
  category: string;
  color: string;
  target?: string;
  isCustom: boolean;
  isFavorite: boolean;
}

export interface RunningAppItem {
  hwnd: string;
  pid: number;
  processName: string;
  title: string;
  color: string;
}

export interface HandoffEvent {
  id: string;
  targetType: string;
  targetId: string;
  kind: 'ping' | 'url' | 'note';
  text: string;
  url: string;
  fromName: string;
  timestamp: number;
}

export interface PairingBundle {
  pin: string;
  lanUrl: string;
  pairUrl: string;
  qrDataUrl: string;
}

export interface SessionInfo {
  authenticated: boolean;
  isHost: boolean;
  client: PairedClient | null;
  setupComplete?: boolean;
  detectedHostname?: string;
  homeName: string;
  theme: ThemeId;
  laptopName: string;
}

export type PowerAction = 'lock' | 'sleep' | 'hibernate' | 'restart' | 'shutdown' | 'displayoff' | 'abort';
