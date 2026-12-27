import dns from 'node:dns/promises';
import net from 'node:net';

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'fbclid',
  'gclid',
  'yclid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'si',
  'ref_src',
  '_hsenc',
  '_hsmi',
]);

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
]);

export function extractDomain(rawUrl) {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function normalizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, error: 'URL is required' };
  }

  let candidate = rawUrl.trim();
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, error: 'Invalid URL format' };
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { valid: false, error: 'URL must use http:// or https://' };
  }

  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    // Allow single-label hosts to fail normalization cleanly unless valid public domain
    if (parsed.hostname !== 'localhost') {
      return { valid: false, error: 'URL must include a valid domain' };
    }
  }

  const normalized = new URL(parsed.toString());
  normalized.hostname = normalized.hostname.toLowerCase();

  for (const key of [...normalized.searchParams.keys()]) {
    if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
      normalized.searchParams.delete(key);
    }
  }
  normalized.searchParams.sort();

  if ((normalized.protocol === 'https:' && normalized.port === '443') ||
      (normalized.protocol === 'http:' && normalized.port === '80')) {
    normalized.port = '';
  }

  if (normalized.pathname.length > 1 && normalized.pathname.endsWith('/')) {
    normalized.pathname = normalized.pathname.slice(0, -1);
  }
  if (normalized.hash === '#') {
    normalized.hash = '';
  }

  const canonicalHost = normalized.hostname.replace(/^www\./, '');
  const canonical = new URL(normalized.toString());
  canonical.hostname = canonicalHost;
  canonical.protocol = 'https:';

  return {
    valid: true,
    url: parsed.toString(),
    canonicalUrl:
      canonical.pathname === '/' && !canonical.search && !canonical.hash
        ? canonical.toString().replace(/\/$/, '')
        : canonical.toString(),
    domain: canonicalHost,
  };
}

export function isPrivateIp(ip) {
  if (!ip) return true;
  let clean = ip.toLowerCase().trim();
  if (clean.startsWith('::ffff:')) {
    clean = clean.slice(7);
  }

  const ipType = net.isIP(clean);
  if (ipType === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (ipType === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA fc00::/7
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    return false;
  }

  return true;
}

export async function assertSafeUrl(rawUrl) {
  const norm = normalizeUrl(rawUrl);
  if (!norm.valid) {
    throw new Error(norm.error || 'Invalid URL');
  }

  const parsed = new URL(norm.url);
  const host = parsed.hostname.toLowerCase();

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error(`Blocked internal hostname: ${host}`);
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error(`Blocked private IP target: ${host}`);
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) {
      throw new Error(`Host could not be resolved: ${host}`);
    }
    for (const rec of records) {
      if (isPrivateIp(rec.address)) {
        throw new Error(`Blocked private DNS resolution for ${host}`);
      }
    }
  } catch (err) {
    if (err?.message?.startsWith('Blocked')) throw err;
    throw new Error(`DNS lookup failed for ${host}: ${err?.message || 'unknown'}`);
  }

  return parsed;
}
