import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  inferOriginEndpoint,
  isLocalhostOrigin,
  isMixedContentBlocked,
  mergeEndpoints,
  probeAllEndpoints,
} from './connectionManager';
import * as api from '../api';

describe('connectionManager', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('detects localhost origins', () => {
    expect(isLocalhostOrigin('http://localhost:3847')).toBe(true);
    expect(isLocalhostOrigin('http://127.0.0.1:3847')).toBe(true);
    expect(isLocalhostOrigin('http://[::1]:3847')).toBe(true);
    expect(isLocalhostOrigin('http://192.168.1.10:3847')).toBe(false);
    expect(isLocalhostOrigin('https://room.example.com')).toBe(false);
  });

  it('infers transport type and priority from origin URL', () => {
    expect(inferOriginEndpoint('http://127.0.0.1:3847').transport).toBe('origin');
    expect(inferOriginEndpoint('http://192.168.1.42:3847').transport).toBe('wifi');
    expect(inferOriginEndpoint('http://172.20.10.3:3847').transport).toBe('hotspot');
    expect(inferOriginEndpoint('http://mylaptop.local:3847').transport).toBe('mdns');
    expect(inferOriginEndpoint('https://relay.example.com').transport).toBe('relay');
  });

  it('merges endpoints deduplicating trailing slashes and sorting by priority', () => {
    const merged = mergeEndpoints(
      [
        { url: 'https://relay.example.com/', host: 'relay.example.com', interface: 'Relay', transport: 'relay', label: 'Relay', priority: 10 },
      ],
      [
        { url: 'http://192.168.1.5:3847/', host: '192.168.1.5:3847', interface: 'Wi-Fi', transport: 'wifi', label: 'Wi-Fi', priority: 0 },
        { url: 'https://relay.example.com', host: 'relay.example.com', interface: 'Relay', transport: 'relay', label: 'Cloud Relay', priority: 10 },
      ]
    );
    expect(merged).toHaveLength(2);
    expect(merged[0].url).toBe('http://192.168.1.5:3847');
    expect(merged[1].url).toBe('https://relay.example.com');
    expect(merged[1].label).toBe('Cloud Relay');
  });

  it('blocks mixed-content HTTP endpoints when running under HTTPS', () => {
    vi.stubGlobal('window', { location: { protocol: 'https:', origin: 'https://relay.example.com' } });
    expect(isMixedContentBlocked('http://192.168.1.5:3847')).toBe(true);
    expect(isMixedContentBlocked('https://192.168.1.5:3847')).toBe(false);
  });

  it('prefers local Wi-Fi endpoint over a faster cloud relay', async () => {
    vi.stubGlobal('window', { location: { protocol: 'http:', origin: 'http://192.168.1.5:3847' } });
    vi.spyOn(api, 'probeEndpoint').mockImplementation(async (url: string) => {
      if (url.includes('relay')) return { ok: true, latencyMs: 12 };
      if (url.includes('192.168.1.5')) return { ok: true, latencyMs: 45 };
      return { ok: false, latencyMs: 0 };
    });

    const probe = await probeAllEndpoints([
      { url: 'https://relay.example.com', host: 'relay.example.com', interface: 'Relay', transport: 'relay', label: 'Cloud Relay', priority: 10 },
      { url: 'http://192.168.1.5:3847', host: '192.168.1.5:3847', interface: 'Wi-Fi', transport: 'wifi', label: 'Direct Wi-Fi', priority: 0 },
      { url: 'http://172.20.10.3:3847', host: '172.20.10.3:3847', interface: 'Hotspot', transport: 'hotspot', label: 'Hotspot', priority: 2 },
    ]);

    expect(probe.best?.url).toBe('http://192.168.1.5:3847');
    expect(probe.best?.transport).toBe('wifi');
    expect(probe.blockedLocalUrls).toHaveLength(0);
  });
});
