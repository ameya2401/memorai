import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUrl, isPrivateIp, assertSafeUrl } from '../api/_lib/url.js';
import { extractHtmlSignals } from '../api/_lib/extractor.js';
import { parseSearchIntentDeterministic, normalizeVector } from '../api/_lib/gemini.js';
import { runLocalHybridRank, cosineSimilarity } from '../api/_lib/searchEngine.js';

test('normalizeUrl canonicalizes tracking params, scheme, www, and trailing slash', () => {
  const res = normalizeUrl('http://www.Example.com/tools/app/?utm_source=x&b=2&a=1&fbclid=999');
  assert.equal(res.valid, true);
  assert.equal(res.domain, 'example.com');
  assert.equal(res.canonicalUrl, 'https://example.com/tools/app?a=1&b=2');

  const root = normalizeUrl('https://coolify.io/');
  assert.equal(root.valid, true);
  assert.equal(root.canonicalUrl, 'https://coolify.io');

  const rootQueryA = normalizeUrl('https://example.com?a=1');
  const rootQueryB = normalizeUrl('https://example.com/?a=1&utm_medium=cpc');
  assert.equal(rootQueryA.canonicalUrl, rootQueryB.canonicalUrl);
});

test('normalizeUrl rejects non-http protocols', () => {
  const jsUrl = normalizeUrl('javascript:alert(1)');
  assert.equal(jsUrl.valid, false);
});

test('isPrivateIp and assertSafeUrl block SSRF targets', async () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('10.0.0.5'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('192.168.1.10'), true);
  assert.equal(isPrivateIp('172.16.5.4'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);

  await assert.rejects(() => assertSafeUrl('http://127.0.0.1:8080/admin'), /Blocked/);
  await assert.rejects(() => assertSafeUrl('http://169.254.169.254/latest/meta-data'), /Blocked/);
  await assert.rejects(() => assertSafeUrl('http://localhost:3000'), /Blocked/);
});

test('extractHtmlSignals parses title, meta tags in any order, JSON-LD, headings, and strips scripts', () => {
  const html = `
    <html>
      <head>
        <title>Coolify &amp; Self-Hosting</title>
        <meta content="An open-source self-hostable Heroku alternative" name="description" />
        <meta property="og:site_name" content="Coolify" />
        <script type="application/ld+json">{"@type":"SoftwareApplication","description":"Deploy Docker apps"}</script>
      </head>
      <body>
        <nav>Pricing Login Sign up</nav>
        <h1>Self-host with confidence</h1>
        <h2>One-click databases</h2>
        <script>window.__SECRET__ = "ignore me";</script>
        <p>Deploy Next.js, Postgres, and Redis on your own VPS.</p>
        <footer>Copyright 2026</footer>
      </body>
    </html>
  `;

  const signals = extractHtmlSignals(html);
  assert.equal(signals.title, 'Coolify & Self-Hosting');
  assert.equal(signals.description, 'An open-source self-hostable Heroku alternative');
  assert.equal(signals.siteName, 'Coolify');
  assert.deepEqual(signals.jsonLdTypes, ['SoftwareApplication']);
  assert.ok(signals.headings.includes('Self-host with confidence'));
  assert.ok(signals.bodyText.includes('Deploy Next.js'));
  assert.equal(signals.bodyText.includes('ignore me'), false);
  assert.equal(signals.bodyText.includes('Copyright 2026'), false);
});

test('parseSearchIntentDeterministic extracts constraints and alternative targets', () => {
  const parsed = parseSearchIntentDeterministic('I need a free open-source alternative to Vercel that I can self-host');
  assert.ok(parsed.constraints.pricingModel.includes('open_source'));
  assert.ok(parsed.constraints.pricingModel.includes('free'));
  assert.ok(parsed.constraints.hostingType.includes('self_hosted'));
  assert.deepEqual(parsed.constraints.alternativesTo, ['vercel']);
  assert.equal(parsed.semanticQuery.includes('need'), false);

  const browserTesting = parseSearchIntentDeterministic('end to end browser testing automation framework');
  assert.equal(browserTesting.constraints.hostingType.includes('browser_app'), false);

  const inBrowser = parseSearchIntentDeterministic('sketch diagrams in the browser');
  assert.ok(inBrowser.constraints.hostingType.includes('browser_app'));
});

test('runLocalHybridRank surfaces semantic & alternative matches ahead of stray keyword overlap', () => {
  const queryVec = normalizeVector([1, 0, 0, 0]);
  const websites = [
    {
      id: 'unrelated-blog',
      title: 'How I built a free app in 2024',
      url: 'https://blog.example.com/free-app',
      category: 'Blogs',
      description: 'Personal story about building an app',
      primary_purpose: 'Personal engineering essay',
      alternatives_to: [],
      pricing_model: 'free',
      hosting_type: 'content',
      purpose_embedding: normalizeVector([0, 1, 0, 0]),
    },
    {
      id: 'coolify',
      title: 'Coolify',
      url: 'https://coolify.io',
      domain: 'coolify.io',
      category: 'Recently Added',
      description: null,
      primary_purpose: 'Self-hosted PaaS for deploying Docker apps and databases on your own server.',
      use_cases: ['deploy web apps on vps', 'self-host nextjs'],
      alternatives_to: ['vercel', 'heroku', 'netlify'],
      pricing_model: 'open_source',
      hosting_type: 'self_hosted',
      purpose_embedding: normalizeVector([0.98, 0.1, 0, 0]),
    },
  ];

  const intent = parseSearchIntentDeterministic('open-source self-hosted alternative to vercel');
  const ranked = runLocalHybridRank(intent.rawQuery, intent, websites, queryVec, 5);
  assert.equal(ranked[0].id, 'coolify');
  assert.ok(cosineSimilarity(queryVec, websites[1].purpose_embedding) > 0.9);
});
