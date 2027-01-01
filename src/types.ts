export type ThemeId = 'oled' | 'twilight' | 'aurora' | 'dusk' | 'midnight' | 'morning';
export type DeviceType = 'laptop' | 'desktop' | 'iphone' | 'ipad' | 'android' | 'phone';
export type NavTab = 'home' | 'devices' | 'settings';
export type ClientRole = 'admin' | 'full' | 'media_only';
export type BrowserId = 'default' | 'brave' | 'chrome' | 'edge' | 'firefox';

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
  | 'openUrl'
  | 'openBrave'
  | 'wait'
  | 'volume'
  | 'mute'
  | 'brightness'
  | 'media'
  | 'shortcut'
  | 'desktop'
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
  combo?: string;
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

export interface BatteryAlertsConfig {
  enabled: boolean;
  lowThreshold: number;
  highThreshold: number;
}

export interface WakeDeviceItem {
  id: string;
  name: string;
  mac: string;
  broadcast: string;
}

export interface PublicConfig {
  setupComplete?: boolean;
  detectedHostname?: string;
  homeName: string;
  theme: ThemeId;
  shutdownDelaySec: number;
  instantLock: boolean;
  trustProxy?: boolean;
  tlsEnabled?: boolean;
  preferredBrowser?: BrowserId;
  protectedProcesses?: string[];
  knownTrayProcesses?: string[];
  batteryAlerts?: BatteryAlertsConfig;
  wakeDevices?: WakeDeviceItem[];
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
  artworkHash?: string;
  artworkUrl?: string;
  artwork: string;
  canPlayPause: boolean;
  canNext: boolean;
  canPrevious: boolean;
}

export interface AudioSessionItem {
  pid: number;
  processName: string;
  displayName: string;
  volume: number;
  muted: boolean;
  state: number;
}

export interface AudioOutputDevice {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface SysInfoState {
  ok: boolean;
  cpuPercent: number;
  ramUsedMb: number;
  ramTotalMb: number;
  ramPercent: number;
  diskUsedGb: number;
  diskTotalGb: number;
  diskPercent: number;
  uptimeSec: number;
}

export interface ProcessItem {
  pid: number;
  name: string;
  memoryMb: number;
  hasWindow: boolean;
  isProtected: boolean;
}

export interface DroppedFileItem {
  name: string;
  size: number;
  modifiedAt: string;
}

export interface ApiKeyItem {
  id: string;
  label: string;
  role: ClientRole;
  prefix: string;
  createdAt: string;
  lastUsed: string;
}

export interface AlertEvent {
  id: string;
  kind: 'battery' | 'timer' | 'system';
  level: 'info' | 'warn';
  title: string;
  text: string;
  percent?: number;
  timestamp: number;
}

export interface PresenceItem {
  id: string;
  name: string;
  type: DeviceType;
  isHost: boolean;
  role?: ClientRole;
  battery: { percent: number | null; charging: boolean } | null;
  receiving?: boolean;
  connectedAt: string;
  online: boolean;
}

export interface PairedClient {
  id: string;
  name: string;
  type: DeviceType;
  role: ClientRole;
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

export interface FileOfferEvent {
  id: string;
  filename: string;
  size: number;
  mime: string;
  fromName: string;
  downloadUrl: string;
  expiresAt: number;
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
  role?: ClientRole | null;
  client: PairedClient | null;
  setupComplete?: boolean;
  detectedHostname?: string;
  homeName: string;
  theme: ThemeId;
  laptopName: string;
}

export interface HostProfile {
  id: string;
  name: string;
  url: string;
  token: string;
  mac?: string;
  broadcast?: string;
  endpoints?: ConnectionEndpoint[];
}

export interface UpdateCommitItem {
  sha: string;
  subject: string;
}

export interface UpdateCheckResult {
  ok: boolean;
  mode?: 'git' | 'github-api';
  version?: string;
  branch?: string;
  localCommit?: string;
  remoteCommit?: string;
  behindCount?: number;
  updatesAvailable?: boolean;
  commits?: UpdateCommitItem[];
  dirtyFiles?: string[];
  canPull?: boolean;
  repoUrl?: string;
  message?: string;
  error?: string;
}

export interface UpdatePullResult {
  ok: boolean;
  alreadyUpToDate?: boolean;
  branch?: string;
  previousCommit?: string;
  currentCommit?: string;
  version?: string;
  updatedFiles?: string[];
  depsInstalled?: boolean;
  webRebuilt?: boolean;
  nativeRebuilt?: boolean;
  restartRequired?: boolean;
  launcherChanged?: boolean;
  warnings?: string[];
  message?: string;
  error?: string;
}

export type PowerAction = 'lock' | 'sleep' | 'hibernate' | 'restart' | 'shutdown' | 'displayoff' | 'abort';
