import dns from 'node:dns/promises';
import net from 'node:net';

export const PROXY_HEADERS = [
  'x-forwarded-for',
  'forwarded',
  'cf-connecting-ip',
  'x-real-ip',
];

export function hasProxyHeaders(headers) {
  if (!headers || typeof headers !== 'object') return false;
  for (const name of PROXY_HEADERS) {
    const val = headers[name];
    if (typeof val === 'string' && val.trim().length > 0) return true;
    if (Array.isArray(val) && val.some((v) => String(v).trim().length > 0)) return true;
  }
  return false;
}

export function normalizeIp(rawIp) {
  const s = String(rawIp || '').trim().toLowerCase();
  if (!s) return '';
  if (s.startsWith('::ffff:')) {
    const mapped = s.slice(7);
    if (net.isIPv4(mapped)) return mapped;
  }
  return s;
}

export function isLoopbackIp(rawIp) {
  const ip = normalizeIp(rawIp);
  if (!ip) return false;
  if (ip === '::1' || ip === 'localhost') return true;
  if (net.isIPv4(ip)) return ip.startsWith('127.');
  return false;
}

export function isPrivateOrReservedIp(rawIp) {
  const ip = normalizeIp(rawIp);
  if (!ip) return true;

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8 unspecified
    if (a === 10) return true; // 10.0.0.0/8 RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1' || ip === '0:0:0:0:0:0:0:1') return true;
    // fc00::/7 Unique Local Address (fc.. or fd..)
    if (/^f[cd][0-9a-f]{2}:/i.test(ip)) return true;
    // fe80::/10 Link-local
    if (/^fe[89ab][0-9a-f]:/i.test(ip)) return true;
    // ff00::/8 Multicast
    if (/^ff[0-9a-f]{2}:/i.test(ip)) return true;
    // Embedded IPv4 hex tail check (e.g. ::ffff:7f00:1)
    if (ip.includes('::ffff:')) {
      const tail = ip.split('::ffff:').pop() || '';
      if (tail.includes(':')) {
        const segs = tail.split(':');
        if (segs.length === 2) {
          const hi = parseInt(segs[0], 16);
          const lo = parseInt(segs[1], 16);
          if (Number.isFinite(hi) && Number.isFinite(lo)) {
            const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
            return isPrivateOrReservedIp(v4);
          }
        }
      }
    }
    return false;
  }

  return true;
}

export function isHostAllowlisted(parsedUrl, allowlist = []) {
  if (!Array.isArray(allowlist) || allowlist.length === 0) return false;
  const host = parsedUrl.hostname.toLowerCase();
  const origin = parsedUrl.origin.toLowerCase();
  for (const rawEntry of allowlist) {
    const entry = String(rawEntry || '').trim().toLowerCase();
    if (!entry) continue;
    if (entry === host || entry === origin) return true;
    if (entry.startsWith('*.') && host.endsWith(entry.slice(1))) return true;
  }
  return false;
}

export async function validateSafeWebhookUrl(rawUrl, allowlist = [], dnsLookup = dns.lookup) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { ok: true, url: '' };

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid webhook URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Webhook URL must use http:// or https://' };
  }

  if (isHostAllowlisted(parsed, allowlist)) {
    return { ok: true, url: parsed.toString() };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    return { ok: false, error: 'Webhook target blocked: localhost and .local addresses require webhookAllowlist in config.json.' };
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      return { ok: false, error: 'Webhook target blocked: private, loopback, or link-local IP addresses are not allowed.' };
    }
    return { ok: true, url: parsed.toString() };
  }

  let addresses = [];
  try {
    addresses = await dnsLookup(hostname, { all: true });
  } catch {
    return { ok: false, error: 'Webhook hostname could not be resolved.' };
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    return { ok: false, error: 'Webhook hostname did not resolve to any address.' };
  }

  for (const entry of addresses) {
    const addr = typeof entry === 'string' ? entry : entry?.address;
    if (isPrivateOrReservedIp(addr)) {
      return {
        ok: false,
        error: `Webhook target blocked: ${hostname} resolves to a private or reserved IP address.`,
      };
    }
  }

  return { ok: true, url: parsed.toString() };
}

export function sanitizeUploadFilename(rawName) {
  const base = String(rawName || 'file')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || 'file';
  const cleaned = base
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 140);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return `upload-${Date.now()}.bin`;
  }
  return cleaned;
}
