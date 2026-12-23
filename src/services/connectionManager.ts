import { probeEndpoint } from '../api';
import type { ConnectionEndpoint, ConnectionTransport } from '../types';

const ENDPOINTS_STORAGE_KEY = 'ucs_known_endpoints';
const MANUAL_ENDPOINT_KEY = 'ucs_manual_endpoint';

export const SLOW_RELAY_THRESHOLD_MS = 1200;

export function isLocalhostOrigin(origin = window.location.origin): boolean {
  try {
    const host = new URL(origin).hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

export function inferOriginEndpoint(origin = window.location.origin): ConnectionEndpoint {
  const parsed = new URL(origin);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  let transport: ConnectionTransport = 'origin';
  let label = 'Direct Connection';
  let priority = 0;

  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
    transport = 'origin';
    label = 'Localhost';
    priority = -1;
  } else if (/^172\.20\.10\./.test(host)) {
    transport = 'hotspot';
    label = 'Hotspot / Tether';
    priority = 2;
  } else if (host.endsWith('.local')) {
    transport = 'mdns';
    label = 'Local Hostname';
    priority = 5;
  } else if (/^(192\.168|10\.|172\.(1[6-9]|2\d|3[0-1]))\./.test(host)) {
    transport = 'wifi';
    label = 'Direct Wi-Fi';
    priority = 0;
  } else {
    transport = 'relay';
    label = 'Cloud Relay';
    priority = 10;
  }

  return {
    url: parsed.origin,
    host: parsed.host,
    interface: 'Active Origin',
    transport,
    label,
    priority,
  };
}

export function isMixedContentBlocked(targetUrl: string): boolean {
  try {
    if (window.location.protocol !== 'https:') return false;
    return new URL(targetUrl).protocol === 'http:';
  } catch {
    return true;
  }
}

export function loadKnownEndpoints(): ConnectionEndpoint[] {
  const originEp = inferOriginEndpoint();
  try {
    const raw = JSON.parse(localStorage.getItem(ENDPOINTS_STORAGE_KEY) || '[]');
    if (!Array.isArray(raw)) return [originEp];
    return mergeEndpoints([originEp], raw);
  } catch {
    return [originEp];
  }
}

export function mergeEndpoints(
  baseList: ConnectionEndpoint[],
  incoming: ConnectionEndpoint[]
): ConnectionEndpoint[] {
  const map = new Map<string, ConnectionEndpoint>();
  for (const ep of [...baseList, ...incoming]) {
    if (!ep?.url) continue;
    const clean = ep.url.replace(/\/+$/, '');
    if (!clean) continue;
    const prev = map.get(clean);
    map.set(clean, {
      ...prev,
      ...ep,
      url: clean,
    });
  }
  return Array.from(map.values()).sort((a, b) => (a.priority ?? 9) - (b.priority ?? 9));
}

export function saveKnownEndpoints(list: ConnectionEndpoint[]) {
  try {
    // Keep up to 12 most relevant endpoints
    localStorage.setItem(ENDPOINTS_STORAGE_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // Ignore storage errors
  }
}

export function loadManualEndpoint(): string {
  try {
    return localStorage.getItem(MANUAL_ENDPOINT_KEY) || '';
  } catch {
    return '';
  }
}

export function saveManualEndpoint(url: string) {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem(MANUAL_ENDPOINT_KEY, clean);
    else localStorage.removeItem(MANUAL_ENDPOINT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface ProbeResult {
  results: ConnectionEndpoint[];
  best: ConnectionEndpoint | null;
  blockedLocalUrls: ConnectionEndpoint[];
}

export async function probeAllEndpoints(
  candidates: ConnectionEndpoint[],
  timeoutMs = 1300
): Promise<ProbeResult> {
  const blockedLocalUrls: ConnectionEndpoint[] = [];
  const testable: ConnectionEndpoint[] = [];

  for (const ep of candidates) {
    if (isMixedContentBlocked(ep.url)) {
      if (ep.transport !== 'relay') blockedLocalUrls.push(ep);
      continue;
    }
    testable.push(ep);
  }

  const probed = await Promise.all(
    testable.map(async (ep) => {
      const res = await probeEndpoint(ep.url, timeoutMs);
      return {
        ...ep,
        reachable: res.ok,
        latencyMs: res.latencyMs,
      };
    })
  );

  const reachable = probed.filter((ep) => ep.reachable);
  // Local-first sorting: any local transport (priority < 10) beats cloud relay (priority >= 10),
  // then sort by adapter priority and latency!
  reachable.sort((a, b) => {
    const aLocal = a.transport !== 'relay' ? 0 : 1;
    const bLocal = b.transport !== 'relay' ? 0 : 1;
    if (aLocal !== bLocal) return aLocal - bLocal;
    if (a.priority !== b.priority) return a.priority - b.priority;
    return (a.latencyMs ?? 9999) - (b.latencyMs ?? 9999);
  });

  // Return merged view preserving unreachable & blocked-local entries
  const byUrl = new Map(probed.map((p) => [p.url, p]));
  const results = candidates.map((ep) => byUrl.get(ep.url) || { ...ep, reachable: false, latencyMs: null });

  return {
    results,
    best: reachable[0] || null,
    blockedLocalUrls,
  };
}
