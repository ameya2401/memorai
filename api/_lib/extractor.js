import { assertSafeUrl, extractDomain } from './url.js';

const FETCH_TIMEOUT_MS = 6500;
const MAX_BODY_BYTES = 1_500_000;
const MAX_SNAPSHOT_CHARS = 6000;
const MAX_REDIRECTS = 4;

const BROWSER_UA =
  'Mozilla/5.0 (compatible; MemoraiBot/1.0; +https://memorai.app) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 1114111 ? String.fromCodePoint(code) : ' ';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 1114111 ? String.fromCodePoint(code) : ' ';
    });
}

function cleanText(str = '') {
  return decodeHtmlEntities(str).replace(/\s+/g, ' ').trim();
}

function parseMetaAttributes(tag) {
  const attrs = {};
  const regex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;
  while ((match = regex.exec(tag)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeHtmlEntities(val.trim());
  }
  return attrs;
}

export function extractHtmlSignals(html) {
  if (!html || typeof html !== 'string') {
    return {
      title: '',
      description: '',
      ogTitle: '',
      ogDescription: '',
      siteName: '',
      keywords: [],
      headings: [],
      jsonLdTypes: [],
      jsonLdDescriptions: [],
      bodyText: '',
    };
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? cleanText(titleMatch[1]) : '';

  let description = '';
  let ogTitle = '';
  let ogDescription = '';
  let siteName = '';
  let keywords = [];

  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const attrs = parseMetaAttributes(tag);
    const name = (attrs.name || '').toLowerCase();
    const prop = (attrs.property || '').toLowerCase();
    const content = attrs.content || '';
    if (!content) continue;

    if (name === 'description' && !description) description = cleanText(content);
    if (name === 'twitter:description' && !description) description = cleanText(content);
    if (prop === 'og:description' && !ogDescription) ogDescription = cleanText(content);
    if (prop === 'og:title' && !ogTitle) ogTitle = cleanText(content);
    if (prop === 'og:site_name' && !siteName) siteName = cleanText(content);
    if (name === 'keywords' && keywords.length === 0) {
      keywords = content
        .split(',')
        .map((k) => cleanText(k))
        .filter(Boolean)
        .slice(0, 12);
    }
  }

  const jsonLdTypes = [];
  const jsonLdDescriptions = [];
  const ldRegex = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch;
  while ((ldMatch = ldRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(ldMatch[1].trim());
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        if (item['@type']) {
          const types = Array.isArray(item['@type']) ? item['@type'] : [item['@type']];
          jsonLdTypes.push(...types.map(String));
        }
        if (typeof item.description === 'string') {
          jsonLdDescriptions.push(cleanText(item.description));
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  const headings = [];
  const headingRegex = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  let hMatch;
  while ((hMatch = headingRegex.exec(html)) !== null && headings.length < 18) {
    const text = cleanText(hMatch[1].replace(/<[^>]+>/g, ' '));
    if (text && text.length >= 3 && text.length <= 180) {
      headings.push(text);
    }
  }

  const stripped = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(nav|footer)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

  const bodyText = cleanText(stripped).slice(0, 4500);

  return {
    title,
    description: ogDescription || description,
    ogTitle,
    ogDescription,
    siteName,
    keywords,
    headings,
    jsonLdTypes: [...new Set(jsonLdTypes)].slice(0, 6),
    jsonLdDescriptions: jsonLdDescriptions.slice(0, 3),
    bodyText,
  };
}

async function safeFetch(rawUrl, options = {}) {
  let currentUrl = rawUrl;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const safeParsed = await assertSafeUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs || FETCH_TIMEOUT_MS);

    try {
      const res = await fetch(safeParsed.toString(), {
        method: options.method || 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: options.accept || 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          ...(options.headers || {}),
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) return { res, finalUrl: safeParsed.toString() };
        currentUrl = new URL(location, safeParsed).toString();
        continue;
      }

      return { res, finalUrl: safeParsed.toString() };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects');
}

async function readLimitedText(res, maxBytes = MAX_BODY_BYTES) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      const keep = value.byteLength - (total - maxBytes);
      if (keep > 0) chunks.push(value.subarray(0, keep));
      try {
        await reader.cancel();
      } catch {
        // Ignore stream cancel error
      }
      break;
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(chunks.reduce((sum, c) => sum + c.byteLength, 0));
  let offset = 0;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

async function tryExtractGitHub(parsedUrl) {
  const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'github.com') return null;

  const segments = parsedUrl.pathname.split('/').filter(Boolean);
  if (segments.length < 2) return null;

  const [owner, repoRaw] = segments;
  const repo = repoRaw.replace(/\.git$/, '');
  const reserved = new Set(['features', 'explore', 'topics', 'trending', 'settings', 'orgs', 'marketplace']);
  if (reserved.has(owner.toLowerCase())) return null;

  try {
    const { res } = await safeFetch(`https://api.github.com/repos/${owner}/${repo}`, {
      accept: 'application/vnd.github+json',
    });
    if (!res.ok) return null;

    const repoData = await res.json();
    let readmeSnippet = '';
    try {
      const readmeRes = await safeFetch(`https://api.github.com/repos/${owner}/${repo}/readme`, {
        accept: 'application/vnd.github.raw+json',
      });
      if (readmeRes.res.ok) {
        const rawReadme = await readLimitedText(readmeRes.res, 100_000);
        readmeSnippet = rawReadme
          .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 3500);
      }
    } catch {
      // Optional README enrichment
    }

    const parts = [
      `GitHub Repository: ${repoData.full_name}`,
      repoData.description ? `Description: ${repoData.description}` : '',
      repoData.language ? `Primary Language: ${repoData.language}` : '',
      Array.isArray(repoData.topics) && repoData.topics.length ? `Topics: ${repoData.topics.join(', ')}` : '',
      repoData.license?.spdx_id ? `License: ${repoData.license.spdx_id}` : '',
      repoData.homepage ? `Homepage: ${repoData.homepage}` : '',
      typeof repoData.stargazers_count === 'number' ? `Stars: ${repoData.stargazers_count}` : '',
      readmeSnippet ? `README: ${readmeSnippet}` : '',
    ].filter(Boolean);

    return {
      ok: true,
      httpStatus: 200,
      finalUrl: parsedUrl.toString(),
      source: 'github_api',
      title: repoData.full_name,
      description: repoData.description || '',
      keywords: Array.isArray(repoData.topics) ? repoData.topics : [],
      license: repoData.license?.spdx_id || null,
      language: repoData.language || null,
      contentSnapshot: parts.join('\n').slice(0, MAX_SNAPSHOT_CHARS),
    };
  } catch {
    return null;
  }
}

async function tryExtractYouTube(parsedUrl) {
  const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
  if (!['youtube.com', 'm.youtube.com', 'youtu.be'].includes(host)) return null;

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(parsedUrl.toString())}&format=json`;
    const { res } = await safeFetch(oembedUrl, { accept: 'application/json' });
    if (!res.ok) return null;

    const data = await res.json();
    const parts = [
      `YouTube Video: ${data.title || ''}`,
      data.author_name ? `Channel: ${data.author_name}` : '',
    ].filter(Boolean);

    return {
      ok: true,
      httpStatus: 200,
      finalUrl: parsedUrl.toString(),
      source: 'youtube_oembed',
      title: data.title || '',
      description: data.author_name ? `YouTube video by ${data.author_name}` : 'YouTube video',
      keywords: [],
      contentSnapshot: parts.join('\n').slice(0, MAX_SNAPSHOT_CHARS),
    };
  } catch {
    return null;
  }
}

export async function extractWebsiteContent(rawUrl) {
  const domain = extractDomain(rawUrl);

  let parsedUrl;
  try {
    parsedUrl = await assertSafeUrl(rawUrl);
  } catch (err) {
    return {
      ok: false,
      httpStatus: null,
      finalUrl: rawUrl,
      domain,
      source: 'blocked',
      error: err?.message || 'Unsafe or invalid URL',
      title: '',
      description: '',
      contentSnapshot: '',
    };
  }

  const gh = await tryExtractGitHub(parsedUrl);
  if (gh) return { ...gh, domain };

  const yt = await tryExtractYouTube(parsedUrl);
  if (yt) return { ...yt, domain };

  try {
    const { res, finalUrl } = await safeFetch(parsedUrl.toString());
    const contentType = (res.headers.get('content-type') || '').toLowerCase();

    if (!res.ok) {
      return {
        ok: false,
        httpStatus: res.status,
        finalUrl,
        domain: extractDomain(finalUrl) || domain,
        source: 'http_error',
        error: `HTTP ${res.status}`,
        title: '',
        description: '',
        contentSnapshot: '',
      };
    }

    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml') && !contentType.includes('text/plain')) {
      return {
        ok: true,
        httpStatus: res.status,
        finalUrl,
        domain: extractDomain(finalUrl) || domain,
        source: 'non_html',
        title: '',
        description: '',
        contentSnapshot: `Content-Type: ${contentType}`,
      };
    }

    const rawBody = await readLimitedText(res);
    const signals = extractHtmlSignals(rawBody);

    const snapshotParts = [
      signals.siteName ? `Site: ${signals.siteName}` : '',
      signals.title || signals.ogTitle ? `Title: ${signals.ogTitle || signals.title}` : '',
      signals.description ? `Meta Description: ${signals.description}` : '',
      signals.jsonLdTypes.length ? `Schema Types: ${signals.jsonLdTypes.join(', ')}` : '',
      signals.jsonLdDescriptions.length ? `Structured Description: ${signals.jsonLdDescriptions.join(' | ')}` : '',
      signals.keywords.length ? `Keywords: ${signals.keywords.join(', ')}` : '',
      signals.headings.length ? `Headings: ${signals.headings.join(' | ')}` : '',
      signals.bodyText ? `Page Text: ${signals.bodyText}` : '',
    ].filter(Boolean);

    const snapshot = snapshotParts.join('\n').slice(0, MAX_SNAPSHOT_CHARS);
    const hasMeaningfulContent = snapshot.length >= 60;

    return {
      ok: hasMeaningfulContent,
      httpStatus: res.status,
      finalUrl,
      domain: extractDomain(finalUrl) || domain,
      source: hasMeaningfulContent ? 'html' : 'html_sparse',
      error: hasMeaningfulContent ? null : 'Page returned minimal text (likely JS-rendered shell)',
      title: signals.ogTitle || signals.title || '',
      description: signals.description || '',
      keywords: signals.keywords,
      contentSnapshot: snapshot,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: null,
      finalUrl: rawUrl,
      domain,
      source: 'fetch_error',
      error: err?.name === 'AbortError' ? 'Request timed out' : (err?.message || 'Fetch failed'),
      title: '',
      description: '',
      contentSnapshot: '',
    };
  }
}

export async function checkLinkHealth(rawUrl) {
  let parsedUrl;
  try {
    parsedUrl = await assertSafeUrl(rawUrl);
  } catch (err) {
    return { httpStatus: null, error: err?.message || 'Blocked URL' };
  }

  try {
    let { res } = await safeFetch(parsedUrl.toString(), { method: 'HEAD', timeoutMs: 4500 });
    if (res.status === 405 || res.status === 403 || res.status === 501) {
      ({ res } = await safeFetch(parsedUrl.toString(), { method: 'GET', timeoutMs: 5000 }));
    }
    return { httpStatus: res.status, error: null };
  } catch (err) {
    return {
      httpStatus: null,
      error: err?.name === 'AbortError' ? 'Timeout' : (err?.message || 'Unreachable'),
    };
  }
}
