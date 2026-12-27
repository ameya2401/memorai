import fs from 'node:fs';
import path from 'node:path';
import {
  buildProfileDocument,
  generateEmbedding,
  parseSearchIntentDeterministic,
  profileWebsite,
  rerankSearchCandidates,
} from '../api/_lib/gemini.js';
import { runLocalHybridRank } from '../api/_lib/searchEngine.js';

function loadEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const idx = line.indexOf('=');
    if (idx <= 0 || line.trim().startsWith('#')) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (!(key in process.env)) process.env[key] = val;
  }
}

// Simulate raw bookmarks with minimal metadata (the exact problem before profiling)
const CORPUS = [
  { id: 'coolify', url: 'https://coolify.io', title: 'coolify.io', category: 'Recently Added', description: null },
  { id: 'excalidraw', url: 'https://excalidraw.com', title: 'excalidraw.com', category: 'Recently Added', description: null },
  { id: 'supabase', url: 'https://supabase.com', title: 'supabase.com', category: 'Recently Added', description: null },
  { id: 'lucide', url: 'https://lucide.dev', title: 'lucide.dev', category: 'Recently Added', description: null },
  { id: 'resend', url: 'https://resend.com', title: 'resend.com', category: 'Recently Added', description: null },
  { id: 'posthog', url: 'https://posthog.com', title: 'posthog.com', category: 'Recently Added', description: null },
  { id: 'plausible', url: 'https://plausible.io', title: 'plausible.io', category: 'Recently Added', description: null },
  { id: 'hoppscotch', url: 'https://hoppscotch.io', title: 'hoppscotch.io', category: 'Recently Added', description: null },
  { id: 'n8n', url: 'https://n8n.io', title: 'n8n.io', category: 'Recently Added', description: null },
  { id: 'coolors', url: 'https://coolors.co', title: 'coolors.co', category: 'Recently Added', description: null },
  { id: 'shadcn', url: 'https://ui.shadcn.com', title: 'ui.shadcn.com', category: 'Recently Added', description: null },
  { id: 'playwright', url: 'https://playwright.dev', title: 'playwright.dev', category: 'Recently Added', description: null },
  { id: 'mermaid', url: 'https://mermaid.js.org', title: 'mermaid.js.org', category: 'Recently Added', description: null },
  { id: 'biome', url: 'https://biomejs.dev', title: 'biomejs.dev', category: 'Recently Added', description: null },
  { id: 'tailwindcss', url: 'https://tailwindcss.com', title: 'tailwindcss.com', category: 'Recently Added', description: null },
  { id: 'tanstack', url: 'https://tanstack.com/query', title: 'tanstack.com/query', category: 'Recently Added', description: null },
];

const QUERIES = [
  { q: 'free open source alternative to vercel or heroku I can self host on my own server', expected: ['coolify'] },
  { q: 'sketch hand-drawn system architecture diagrams in the browser', expected: ['excalidraw'] },
  { q: 'generate diagrams and flowcharts directly from markdown text', expected: ['mermaid'] },
  { q: 'open source firebase alternative built on postgres', expected: ['supabase'] },
  { q: 'clean open source postman alternative to test REST and GraphQL APIs', expected: ['hoppscotch'] },
  { q: 'privacy friendly lightweight alternative to google analytics', expected: ['plausible', 'posthog'] },
  { q: 'self hostable workflow automation tool like zapier', expected: ['n8n'] },
  { q: 'developer friendly transactional email API with react templates', expected: ['resend'] },
  { q: 'copy paste accessible react UI components built on tailwind and radix', expected: ['shadcn'] },
  { q: 'generate matching color palettes and check WCAG contrast', expected: ['coolors'] },
  { q: 'fast all in one javascript linter and formatter replacing eslint and prettier', expected: ['biome'] },
  { q: 'end to end browser testing automation framework', expected: ['playwright'] },
  // Negative queries: nothing in CORPUS satisfies these
  { q: 'payroll and tax filing software for UK small businesses', expected: [], negative: true },
  { q: '3D character rigging and animation course for Blender', expected: [], negative: true },
];

// Simple lexical baseline mirroring old pre-upgrade search
function legacyKeywordSearch(query, corpus) {
  const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
  return corpus
    .map((w) => {
      const hay = `${w.title} ${w.url} ${w.category} ${w.description || ''}`.toLowerCase();
      const hits = terms.filter((t) => hay.includes(t)).length;
      return { id: w.id, hits };
    })
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .map((x) => x.id);
}

async function main() {
  loadEnv();
  if (!process.env.GEMINI_API_KEY) {
    console.error('GEMINI_API_KEY required to run live search benchmark.');
    process.exit(1);
  }

  console.log(`Profiling ${CORPUS.length} raw bookmarks (with zero pre-existing descriptions)...`);
  const enrichedCorpus = [];
  for (const site of CORPUS) {
    const domain = new URL(site.url).hostname.replace(/^www\./, '');
    const profile = await profileWebsite({
      url: site.url,
      domain,
      currentTitle: site.title,
      userCategory: site.category,
      userDescription: site.description,
      extracted: { title: site.title, description: '', contentSnapshot: '' },
    });
    const doc = buildProfileDocument({ ...site, domain }, profile);
    const embedding = await generateEmbedding(doc, 'RETRIEVAL_DOCUMENT');
    enrichedCorpus.push({
      ...site,
      domain,
      title: profile.cleanTitle || site.title,
      resource_type: profile.resourceType,
      primary_purpose: profile.primaryPurpose,
      use_cases: profile.useCases,
      capabilities: profile.capabilities,
      alternatives_to: profile.alternativesTo,
      search_intents: profile.searchIntents,
      tech_stack: profile.techStack,
      ai_tags: profile.aiTags,
      pricing_model: profile.pricingModel,
      hosting_type: profile.hostingType,
      purpose_embedding: embedding,
    });
    process.stdout.write('.');
  }
  console.log('\nProfiling complete.\n');

  let oldHitsAt3 = 0;
  let newHitsAt1 = 0;
  let newHitsAt3 = 0;
  let mrrSum = 0;
  let positiveCount = 0;
  let negFalsePositives = 0;
  let negativeCount = 0;

  for (const item of QUERIES) {
    const oldIds = legacyKeywordSearch(item.q, CORPUS).slice(0, 3);
    const intent = parseSearchIntentDeterministic(item.q);
    const qEmb = await generateEmbedding(intent.semanticQuery || item.q, 'RETRIEVAL_QUERY');
    const candidates = runLocalHybridRank(item.q, intent, enrichedCorpus, qEmb, 16);
    const reranked = await rerankSearchCandidates({
      query: item.q,
      parsedIntent: intent,
      candidates,
      maxResults: 5,
    });
    const newIds = reranked.matches.map((m) => m.id);

    if (item.negative) {
      negativeCount++;
      if (newIds.length > 0) negFalsePositives++;
      console.log(`[NEG] "${item.q}" -> matches=${JSON.stringify(newIds)}`);
    } else {
      positiveCount++;
      if (oldIds.some((id) => item.expected.includes(id))) oldHitsAt3++;
      if (item.expected.includes(newIds[0])) newHitsAt1++;
      if (newIds.slice(0, 3).some((id) => item.expected.includes(id))) newHitsAt3++;

      const firstRank = newIds.findIndex((id) => item.expected.includes(id));
      if (firstRank !== -1) mrrSum += 1 / (firstRank + 1);

      const topReason = reranked.matches[0]?.whyItMatches || '(no match)';
      console.log(
        `[POS] "${item.q}"\n      old@3=${JSON.stringify(oldIds)} | new@3=${JSON.stringify(newIds.slice(0, 3))}\n      why: ${topReason}`
      );
    }
  }

  console.log('\n=== Benchmark Summary ===');
  console.log(`Old Raw Keyword Hit@3:      ${oldHitsAt3}/${positiveCount} (${Math.round((oldHitsAt3 / positiveCount) * 100)}%)`);
  console.log(`New Pipeline Hit@1:         ${newHitsAt1}/${positiveCount} (${Math.round((newHitsAt1 / positiveCount) * 100)}%)`);
  console.log(`New Pipeline Hit@3:         ${newHitsAt3}/${positiveCount} (${Math.round((newHitsAt3 / positiveCount) * 100)}%)`);
  console.log(`New Pipeline MRR:           ${(mrrSum / positiveCount).toFixed(3)}`);
  console.log(`Negative False Positives:   ${negFalsePositives}/${negativeCount}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
