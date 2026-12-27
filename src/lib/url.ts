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

export interface NormalizedUrlResult {
  valid: boolean;
  url: string;
  canonicalUrl: string;
  domain: string;
  error?: string;
}

export function extractClientDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function normalizeClientUrl(rawUrl: string): NormalizedUrlResult {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, url: '', canonicalUrl: '', domain: '', error: 'URL is required' };
  }

  let candidate = rawUrl.trim();
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, url: '', canonicalUrl: '', domain: '', error: 'Invalid URL format' };
  }

  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname.includes('.')) {
    return { valid: false, url: '', canonicalUrl: '', domain: '', error: 'Enter a valid http(s) URL with a domain' };
  }

  const canonical = new URL(parsed.toString());
  canonical.hostname = canonical.hostname.toLowerCase().replace(/^www\./, '');
  canonical.protocol = 'https:';

  for (const key of [...canonical.searchParams.keys()]) {
    if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
      canonical.searchParams.delete(key);
    }
  }
  canonical.searchParams.sort();

  if (canonical.pathname.length > 1 && canonical.pathname.endsWith('/')) {
    canonical.pathname = canonical.pathname.slice(0, -1);
  }
  if (canonical.hash === '#') {
    canonical.hash = '';
  }

  const canonicalStr =
    canonical.pathname === '/' && !canonical.search && !canonical.hash
      ? canonical.toString().replace(/\/$/, '')
      : canonical.toString();

  return {
    valid: true,
    url: parsed.toString(),
    canonicalUrl: canonicalStr,
    domain: canonical.hostname,
  };
}
