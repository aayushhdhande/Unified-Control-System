import type {
  AppItem,
  DeviceType,
  PairingBundle,
  PowerAction,
  PublicConfig,
  RunningAppItem,
  SessionInfo,
  UnifiedState,
} from './types';

const TOKEN_KEY = 'ucs_auth_token';
const DEVICE_ID_KEY = 'ucs_device_id';
const DEVICE_NAME_KEY = 'ucs_device_name';

let activeApiBase = '';

export function getApiBase(): string {
  return activeApiBase;
}

export function setApiBase(origin: string) {
  const clean = String(origin || '').trim().replace(/\/+$/, '');
  if (!clean || clean === window.location.origin) {
    activeApiBase = '';
    return;
  }
  activeApiBase = clean;
}

export function getWsBase(): string {
  const base = activeApiBase || window.location.origin;
  const parsed = new URL(base);
  const proto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${parsed.host}`;
}

export async function probeEndpoint(
  origin: string,
  timeoutMs = 1400
): Promise<{ ok: boolean; latencyMs: number; hostname?: string }> {
  const start = performance.now();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const clean = origin.replace(/\/+$/, '');
    const res = await fetch(`${clean}/api/ping`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, latencyMs: Math.round(performance.now() - start) };
    const data = await res.json().catch(() => null);
    return {
      ok: Boolean(data?.ok),
      latencyMs: Math.round(performance.now() - start),
      hostname: typeof data?.hostname === 'string' ? data.hostname : undefined,
    };
  } catch {
    return { ok: false, latencyMs: Math.round(performance.now() - start) };
  } finally {
    window.clearTimeout(timer);
  }
}

export function getStoredToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token: string) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getLocalDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = `dev-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'dev-ephemeral';
  }
}

export function detectDeviceInfo(): { type: DeviceType; defaultName: string } {
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const isIpad = /iPad/i.test(ua) || (platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIpad) return { type: 'ipad', defaultName: 'My iPad' };
  if (/iPhone/i.test(ua)) return { type: 'iphone', defaultName: 'My iPhone' };
  if (/Android/i.test(ua)) return { type: 'android', defaultName: 'Android Phone' };
  if (/Windows|Macintosh|Linux/i.test(ua)) return { type: 'laptop', defaultName: 'Laptop Browser' };
  return { type: 'phone', defaultName: 'Controller Device' };
}

export function getLocalDeviceName(): string {
  try {
    return localStorage.getItem(DEVICE_NAME_KEY) || detectDeviceInfo().defaultName;
  } catch {
    return detectDeviceInfo().defaultName;
  }
}

export function setLocalDeviceName(name: string) {
  try {
    localStorage.setItem(DEVICE_NAME_KEY, name.trim().slice(0, 48));
  } catch {
    // Ignore storage errors
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const targetUrl = activeApiBase ? `${activeApiBase}${path}` : path;
  const res = await fetch(targetUrl, { ...options, headers });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const api = {
  getSession: () => request<SessionInfo>('/api/session'),
  pair: (payload: { pin?: string; pairToken?: string; deviceName: string; deviceType: DeviceType; deviceId: string }) =>
    request<{ ok: boolean; token: string; client: { id: string; name: string; type: DeviceType } }>('/api/pair', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getState: () => request<{ ok: boolean; state: UnifiedState }>('/api/state'),
  getPairing: () => request<{ ok: boolean } & PairingBundle>('/api/pairing'),
  rotatePairing: () => request<{ ok: boolean } & PairingBundle>('/api/pairing/rotate', { method: 'POST' }),
  revokeClient: (id: string) => request<{ ok: boolean }>(`/api/clients/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  updateSettings: (patch: {
    homeName?: string;
    theme?: string;
    shutdownDelaySec?: number;
    instantLock?: boolean;
    laptopName?: string;
    relayUrl?: string;
  }) => request<{ ok: boolean; config: PublicConfig }>('/api/settings', { method: 'PATCH', body: JSON.stringify(patch) }),
  completeSetup: (payload: {
    ownerName: string;
    roomName: string;
    laptopName: string;
    companionType: 'iphone' | 'ipad' | 'android';
    companionName?: string;
  }) => request<{ ok: boolean; config: PublicConfig }>('/api/setup', { method: 'POST', body: JSON.stringify(payload) }),

  media: (action: 'play' | 'pause' | 'toggle' | 'next' | 'previous' | 'stop' | 'seek', positionSec?: number) =>
    request<{ ok: boolean; method?: string }>(`/api/devices/laptop/media/${action}`, {
      method: 'POST',
      body: JSON.stringify(positionSec !== undefined ? { positionSec } : {}),
    }),
  setVolume: (level: number) =>
    request<{ ok: boolean; volume?: number; muted?: boolean }>('/api/devices/laptop/volume', {
      method: 'POST',
      body: JSON.stringify({ level }),
    }),
  setMute: (mode: boolean | 'toggle') =>
    request<{ ok: boolean; volume?: number; muted?: boolean }>('/api/devices/laptop/mute', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    }),
  setBrightness: (level: number) =>
    request<{ ok: boolean; supported: boolean; level: number; error?: string }>('/api/devices/laptop/brightness', {
      method: 'POST',
      body: JSON.stringify({ level }),
    }),
  power: (action: PowerAction, delaySec?: number) =>
    request<{ ok: boolean; action: string; message?: string }>(`/api/devices/laptop/power/${action}`, {
      method: 'POST',
      body: JSON.stringify(delaySec !== undefined ? { delaySec } : {}),
    }),
  openUrlOnLaptop: (url: string, options?: { newWindow?: boolean; fullscreen?: boolean }) =>
    request<{ ok: boolean; opened: string; browser?: string }>('/api/devices/laptop/open-url', {
      method: 'POST',
      body: JSON.stringify({ url, ...(options || {}) }),
    }),

  getApps: (refresh = false, includeAll = false) => {
    const params = new URLSearchParams();
    if (refresh) params.set('refresh', '1');
    if (includeAll) params.set('all', '1');
    const qs = params.toString();
    return request<{ ok: boolean; apps: AppItem[]; running: RunningAppItem[] }>(
      `/api/devices/laptop/apps${qs ? `?${qs}` : ''}`
    );
  },
  searchApps: (query: string, refresh = false) =>
    request<{ ok: boolean; apps: AppItem[] }>(
      `/api/devices/laptop/apps/search?q=${encodeURIComponent(query)}${refresh ? '&refresh=1' : ''}`
    ),
  getRunningWindows: () =>
    request<{ ok: boolean; running: RunningAppItem[] }>('/api/devices/laptop/running'),
  launchApp: (appId: string) =>
    request<{ ok: boolean; name: string }>('/api/devices/laptop/apps/launch', {
      method: 'POST',
      body: JSON.stringify({ appId }),
    }),
  toggleFavorite: (appId: string) =>
    request<{ ok: boolean; isFavorite: boolean; pinnedToMenu?: boolean; favoriteAppIds: string[]; apps: AppItem[] }>('/api/devices/laptop/apps/favorite', {
      method: 'POST',
      body: JSON.stringify({ appId }),
    }),
  addCustomApp: (payload: { name: string; target: string; kind?: string; category?: string; color?: string }) =>
    request<{ ok: boolean; app: AppItem }>('/api/devices/laptop/apps/custom', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  removeCustomApp: (id: string) =>
    request<{ ok: boolean }>(`/api/devices/laptop/apps/custom/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  focusProcess: (hwnd: string) =>
    request<{ ok: boolean }>(`/api/devices/laptop/running/${encodeURIComponent(hwnd)}/focus`, { method: 'POST' }),
  closeProcess: (hwnd: string) =>
    request<{ ok: boolean; mode?: string; processName?: string }>(`/api/devices/laptop/running/${encodeURIComponent(hwnd)}/close`, { method: 'POST' }),
  switchDesktop: (index: number) =>
    request<{ ok: boolean; count: number; current: number }>('/api/devices/laptop/desktops/switch', {
      method: 'POST',
      body: JSON.stringify({ index }),
    }),
  showDesktop: () =>
    request<{ ok: boolean }>('/api/devices/laptop/desktops/show', { method: 'POST' }),
  closeAllApps: (includeTray = true) =>
    request<{ ok: boolean; closedCount: number; names: string[]; message: string }>('/api/devices/laptop/apps/close-all', {
      method: 'POST',
      body: JSON.stringify({ includeTray }),
    }),

  createScene: (payload: {
    name: string;
    icon: string;
    color: string;
    description?: string;
    actions: unknown[];
  }) => request<{ ok: boolean; scene: { id: string; name: string } }>('/api/scenes', { method: 'POST', body: JSON.stringify(payload) }),
  updateScene: (
    sceneId: string,
    payload: { name: string; icon: string; color: string; description?: string; actions: unknown[] }
  ) =>
    request<{ ok: boolean; scene: { id: string; name: string } }>(`/api/scenes/${encodeURIComponent(sceneId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteScene: (sceneId: string) =>
    request<{ ok: boolean }>(`/api/scenes/${encodeURIComponent(sceneId)}`, { method: 'DELETE' }),
  runScene: (sceneId: string) =>
    request<{ ok: boolean; scene: { name: string } }>(`/api/scenes/${encodeURIComponent(sceneId)}/run`, {
      method: 'POST',
    }),
  updateCompanion: (id: string, patch: { name?: string; room?: string; webhookUrl?: string }) =>
    request<{ ok: boolean }>(`/api/companions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  triggerWebhook: (id: string, action: string, payload?: unknown) =>
    request<{ ok: boolean; status: number }>(`/api/companions/${encodeURIComponent(id)}/webhook`, {
      method: 'POST',
      body: JSON.stringify({ action, payload }),
    }),
  sendHandoff: (payload: {
    targetType: string;
    targetId?: string;
    kind: 'ping' | 'url' | 'note';
    text?: string;
    url?: string;
    fromName?: string;
  }) => request<{ ok: boolean; deliveredTo: number }>('/api/handoff', { method: 'POST', body: JSON.stringify(payload) }),
};
