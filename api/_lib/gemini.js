import { GoogleGenerativeAI } from '@google/generative-ai';

export const RESOURCE_TYPES = [
  'saas_tool',
  'web_app',
  'developer_library',
  'documentation',
  'tutorial_video',
  'article_guide',
  'design_asset',
  'template_starter',
  'ai_playground',
  'dataset_api',
  'community_forum',
  'other',
];

export const PRICING_MODELS = ['free', 'open_source', 'freemium', 'paid', 'one_time', 'unknown'];
export const HOSTING_TYPES = ['cloud_saas', 'self_hosted', 'browser_app', 'cli_desktop', 'api_sdk', 'content', 'unknown'];

const DEFAULT_PROFILE_MODELS = ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-3.8-flash'];
const DEFAULT_SEARCH_MODELS = ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'];
const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001';
const EMBEDDING_DIM = 768;

export function getGeminiApiKey() {
  return process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '';
}

function getModelList(overrideEnv, defaults) {
  const override = process.env[overrideEnv];
  if (!override) return defaults;
  return [override.trim(), ...defaults.filter((m) => m !== override.trim())];
}

function parseJsonResponse(text) {
  let clean = String(text || '').trim();
  if (clean.startsWith('```')) {
    clean = clean.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  }
  const match = clean.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (match) clean = match[0];
  return JSON.parse(clean.trim());
}

async function generateStructuredJson({ prompt, models, maxOutputTokens = 1024, temperature = 0, responseSchema }) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server');
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  let lastError = null;

  for (const modelName of models) {
    try {
      const model = genAI.getGenerativeModel({ model: modelName });
      const generationConfig = {
        temperature,
        topK: 32,
        topP: 0.85,
        maxOutputTokens,
        responseMimeType: 'application/json',
      };
      if (responseSchema) {
        generationConfig.responseSchema = responseSchema;
      }

      const result = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig,
      });
      const text = result.response.text();
      return { data: parseJsonResponse(text), model: modelName };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error('All Gemini model attempts failed');
}

export function normalizeVector(values) {
  if (!Array.isArray(values) || values.length === 0) return [];
  let sumSq = 0;
  for (const v of values) sumSq += v * v;
  const norm = Math.sqrt(sumSq);
  if (norm === 0) return values;
  return values.map((v) => Number((v / norm).toFixed(6)));
}

export function vectorToPgLiteral(values) {
  if (!Array.isArray(values) || values.length === 0) return null;
  return `[${values.map((v) => Number(v).toFixed(6)).join(',')}]`;
}

export async function generateEmbedding(text, taskType = 'RETRIEVAL_DOCUMENT') {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server');
  }

  const clean = String(text || '').trim();
  if (!clean) return null;

  const model = process.env.GEMINI_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: `models/${model}`,
      content: { parts: [{ text: clean.slice(0, 6000) }] },
      taskType,
      outputDimensionality: EMBEDDING_DIM,
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Embedding API ${res.status}: ${errBody.slice(0, 200)}`);
  }

  const data = await res.json();
  const values = data?.embedding?.values;
  if (!Array.isArray(values) || values.length !== EMBEDDING_DIM) {
    throw new Error(`Unexpected embedding vector dimension: ${values?.length}`);
  }

  return normalizeVector(values);
}

const sanitizeStringArray = (arr, maxLen = 8) => {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().toLowerCase().slice(0, 120);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxLen) break;
  }
  return out;
};

export async function profileWebsite({
  url,
  domain,
  currentTitle,
  userCategory,
  userDescription,
  extracted,
}) {
  const prompt = `You are a technical cataloger building a precise functional profile of a saved website so a user can later retrieve it by describing what problem they want to solve.

INPUT WEBSITE DATA:
- URL: ${url}
- Domain: ${domain}
- Saved Title: ${currentTitle || ''}
- User Category: ${userCategory || 'Uncategorized'}
- User Notes: ${userDescription || '(none)'}
- Extracted Page Title: ${extracted?.title || '(unavailable)'}
- Extracted Description: ${extracted?.description || '(unavailable)'}
- Content Snapshot:
${(extracted?.contentSnapshot || '(no page body extracted; infer carefully from URL, domain, title, and user notes without inventing fake features)').slice(0, 3800)}

INSTRUCTIONS:
1. Ignore marketing slogans ("build faster", "next-gen", "AI-powered"). Describe what the website ACTUALLY DOES in concrete functional terms.
2. Fill every field accurately. If the page could not be fetched and you are relying on URL/domain knowledge, stay conservative and factual.
3. "alternatives_to": list 0-6 well-known competing products or tools this site replaces or is directly compared to (lowercase names, e.g. ["vercel", "heroku"]).
4. "search_intents": write 5-8 realistic natural-language search queries a person would type when trying to remember or find this specific website.
5. "pricing_model" MUST be one of: ${PRICING_MODELS.join(', ')}.
6. "hosting_type" MUST be one of: ${HOSTING_TYPES.join(', ')}.
7. "resource_type" MUST be one of: ${RESOURCE_TYPES.join(', ')}.

Return strictly valid JSON with keys:
{
  "clean_title": "concise human-readable title",
  "resource_type": "one of allowed enum",
  "primary_purpose": "1-2 clear objective sentences explaining what this site is and does",
  "use_cases": ["concrete job to be done 1", "..."],
  "capabilities": ["feature or technical noun 1", "..."],
  "alternatives_to": ["competitor 1", "..."],
  "search_intents": ["natural query 1", "..."],
  "tech_stack": ["tech/ecosystem 1", "..."],
  "target_audience": ["audience 1", "..."],
  "ai_tags": ["tag1", "..."],
  "pricing_model": "enum",
  "hosting_type": "enum",
  "requires_signup": true | false | null
}`;

  const models = getModelList('GEMINI_PROFILE_MODEL', DEFAULT_PROFILE_MODELS);
  const { data, model } = await generateStructuredJson({
    prompt,
    models,
    maxOutputTokens: 1024,
    temperature: 0,
  });

  const resourceType = RESOURCE_TYPES.includes(data?.resource_type) ? data.resource_type : 'other';
  const pricingModel = PRICING_MODELS.includes(data?.pricing_model) ? data.pricing_model : 'unknown';
  const hostingType = HOSTING_TYPES.includes(data?.hosting_type) ? data.hosting_type : 'unknown';

  return {
    model,
    cleanTitle: typeof data?.clean_title === 'string' && data.clean_title.trim() ? data.clean_title.trim().slice(0, 200) : '',
    resourceType,
    primaryPurpose: typeof data?.primary_purpose === 'string' ? data.primary_purpose.trim().slice(0, 500) : '',
    useCases: sanitizeStringArray(data?.use_cases, 6),
    capabilities: sanitizeStringArray(data?.capabilities, 8),
    alternativesTo: sanitizeStringArray(data?.alternatives_to, 6),
    searchIntents: Array.isArray(data?.search_intents)
      ? data.search_intents.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim().slice(0, 180)).slice(0, 8)
      : [],
    techStack: sanitizeStringArray(data?.tech_stack, 8),
    targetAudience: sanitizeStringArray(data?.target_audience, 4),
    aiTags: sanitizeStringArray(data?.ai_tags, 8),
    pricingModel,
    hostingType,
    requiresSignup: typeof data?.requires_signup === 'boolean' ? data.requires_signup : null,
  };
}

export function buildProfileDocument(website, profile) {
  const lines = [
    `Title: ${profile.cleanTitle || website.title || ''}`,
    `Domain: ${website.domain || ''}`,
    `Type: ${profile.resourceType || 'other'}`,
    `Pricing: ${profile.pricingModel || 'unknown'} | Hosting: ${profile.hostingType || 'unknown'}`,
    profile.primaryPurpose ? `Purpose: ${profile.primaryPurpose}` : '',
    profile.useCases?.length ? `Use Cases: ${profile.useCases.join('; ')}` : '',
    profile.capabilities?.length ? `Capabilities: ${profile.capabilities.join(', ')}` : '',
    profile.alternativesTo?.length ? `Alternatives To: ${profile.alternativesTo.join(', ')}` : '',
    profile.techStack?.length ? `Tech Stack: ${profile.techStack.join(', ')}` : '',
    profile.targetAudience?.length ? `Audience: ${profile.targetAudience.join(', ')}` : '',
    profile.aiTags?.length ? `Tags: ${profile.aiTags.join(', ')}` : '',
    profile.searchIntents?.length ? `Search Intents: ${profile.searchIntents.join(' | ')}` : '',
    website.category && website.category !== 'Uncategorized' && website.category !== 'Recently Added'
      ? `Category: ${website.category}`
      : '',
    website.description ? `User Notes: ${website.description}` : '',
  ].filter(Boolean);

  return lines.join('\n');
}

export function parseSearchIntentDeterministic(rawQuery) {
  const query = String(rawQuery || '').trim();
  const lower = query.toLowerCase();

  const pricing = [];
  if (/\b(open[- ]source|oss|mit licensed|apache)\b/i.test(lower)) pricing.push('open_source');
  if (/\bfree\b/i.test(lower)) pricing.push('free', 'open_source');

  const hosting = [];
  if (/\b(self[- ]host(?:ed|ing)?|on[- ]prem|own server|vps|docker)\b/i.test(lower)) hosting.push('self_hosted');
  if (/\b(in[- ]browser|in the browser|browser[- ]based|online tool|no install|web[- ]based)\b/i.test(lower)) {
    hosting.push('browser_app', 'cloud_saas');
  }
  if (/\b(cli|terminal tool|command[- ]line|desktop app)\b/i.test(lower)) hosting.push('cli_desktop');

  const resourceTypes = [];
  if (/\b(library|package|npm|sdk|framework)\b/i.test(lower)) resourceTypes.push('developer_library');
  if (/\b(docs|documentation|reference|api spec)\b/i.test(lower)) resourceTypes.push('documentation');
  if (/\b(tutorial|course|video|youtube|learn|guide)\b/i.test(lower)) resourceTypes.push('tutorial_video', 'article_guide');
  if (/\b(icon|icons|illustration|font|palette|color|ui kit|design asset|svg)\b/i.test(lower)) resourceTypes.push('design_asset');
  if (/\b(template|starter|boilerplate)\b/i.test(lower)) resourceTypes.push('template_starter');

  const alternatives = [];
  const altPatterns = [
    /\b(?:alternative|alternatives|similar|replacement|substitute)\s+(?:to|for)\s+([a-z0-9.+-]{2,30})/gi,
    /\blike\s+([a-z0-9.+-]{2,30})(?:\s+(?:but|that|for|with|without)|$)/gi,
  ];
  const stopTargets = new Set(['the', 'this', 'that', 'something', 'anything', 'what', 'which', 'best', 'good']);
  for (const regex of altPatterns) {
    let m;
    while ((m = regex.exec(lower)) !== null) {
      const target = m[1].replace(/[^a-z0-9.+-]/g, '');
      if (target && !stopTargets.has(target)) alternatives.push(target);
    }
  }

  const fillerWords = new Set([
    'i', 'me', 'my', 'need', 'want', 'looking', 'for', 'find', 'give', 'show', 'website', 'site',
    'sites', 'tool', 'tools', 'app', 'apps', 'that', 'which', 'can', 'help', 'saved', 'bookmark',
    'please', 'the', 'a', 'an', 'to', 'of', 'in', 'with', 'without', 'something', 'anything',
  ]);
  const tokens = lower
    .replace(/[^a-z0-9.+-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !fillerWords.has(t));

  return {
    rawQuery: query,
    semanticQuery: tokens.length >= 2 ? tokens.join(' ') : query,
    lexicalTerms: [...new Set(tokens)],
    constraints: {
      pricingModel: [...new Set(pricing)],
      hostingType: [...new Set(hosting)],
      resourceType: [...new Set(resourceTypes)],
      alternativesTo: [...new Set(alternatives)],
    },
  };
}

export async function rerankSearchCandidates({ query, parsedIntent, candidates, maxResults = 8 }) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { matches: [], alternatives: [], model: null };
  }

  const compactCandidates = candidates.slice(0, 28).map((c) => ({
    id: c.id,
    title: c.title,
    url: c.url,
    domain: c.domain,
    category: c.category,
    resource_type: c.resource_type || null,
    pricing_model: c.pricing_model || 'unknown',
    hosting_type: c.hosting_type || 'unknown',
    primary_purpose: c.primary_purpose || c.description || '',
    use_cases: Array.isArray(c.use_cases) ? c.use_cases.slice(0, 5) : [],
    capabilities: Array.isArray(c.capabilities) ? c.capabilities.slice(0, 6) : [],
    alternatives_to: Array.isArray(c.alternatives_to) ? c.alternatives_to.slice(0, 5) : [],
    tech_stack: Array.isArray(c.tech_stack) ? c.tech_stack.slice(0, 5) : [],
    user_notes: c.description ? String(c.description).slice(0, 250) : '',
  }));

  const prompt = `You are a precision search reranker for Memorai, a personal web resource archive.
Evaluate ONLY the provided candidate websites from the user's own database and rank the ones that genuinely satisfy the user's request.

USER REQUEST: "${query}"
EXTRACTED CONSTRAINTS: ${JSON.stringify(parsedIntent?.constraints || {})}

CANDIDATE WEBSITES:
${JSON.stringify(compactCandidates, null, 2)}

RULES:
1. Evaluate what each website ACTUALLY DOES (primary_purpose, use_cases, capabilities, alternatives_to, tech_stack, user_notes).
2. Put true task matches into "matches" (up to ${maxResults}, best first):
   - "exact_match": satisfies both the core task AND key constraints (e.g. open_source / self_hosted / stack).
   - "strong_alternative": satisfies the core task directly, even if a secondary constraint differs or is unverified.
3. Put adjacent or partial fits into "alternatives" (up to 4) ONLY when they are genuinely useful fallbacks; otherwise leave [].
4. If NONE of the candidates solve the user's request, return {"matches": [], "alternatives": []}. Never force unrelated keyword matches.
5. For every item in "matches" and "alternatives":
   - "id": MUST be an exact ID from the candidates above.
   - "fit_tier": "exact_match" | "strong_alternative" | "partial_fit"
   - "why_it_matches": 1 concise factual sentence grounded in the candidate's fields (no fluff).
   - "caveat": optional short string noting an unmet or unverified constraint (e.g. "Paid SaaS, not free"), or null.

Return strictly valid JSON:
{
  "matches": [{"id": "...", "fit_tier": "exact_match", "why_it_matches": "...", "caveat": null}],
  "alternatives": [{"id": "...", "fit_tier": "partial_fit", "why_it_matches": "...", "caveat": "..."}]
}`;

  const models = getModelList('GEMINI_SEARCH_MODEL', DEFAULT_SEARCH_MODELS);
  const { data, model } = await generateStructuredJson({
    prompt,
    models,
    maxOutputTokens: 1200,
    temperature: 0,
  });

  const validIds = new Set(compactCandidates.map((c) => c.id));
  const normalizeList = (list, limit) => {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
      if (!item || typeof item.id !== 'string' || !validIds.has(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      const fitTier = ['exact_match', 'strong_alternative', 'partial_fit'].includes(item.fit_tier)
        ? item.fit_tier
        : 'strong_alternative';
      out.push({
        id: item.id,
        fitTier,
        whyItMatches: typeof item.why_it_matches === 'string' ? item.why_it_matches.trim().slice(0, 220) : '',
        caveat: typeof item.caveat === 'string' && item.caveat.trim() ? item.caveat.trim().slice(0, 140) : null,
      });
      if (out.length >= limit) break;
    }
    return out;
  };

  return {
    model,
    matches: normalizeList(data?.matches, maxResults),
    alternatives: normalizeList(data?.alternatives, 4),
  };
}
