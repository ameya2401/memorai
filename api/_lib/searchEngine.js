import {
  generateEmbedding,
  parseSearchIntentDeterministic,
  rerankSearchCandidates,
  vectorToPgLiteral,
} from './gemini.js';
import { extractDomain } from './url.js';

export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function buildSearchableBlob(site) {
  return [
    site.title || '',
    site.domain || extractDomain(site.url || ''),
    site.category || '',
    site.description || '',
    site.primary_purpose || '',
    ...(Array.isArray(site.use_cases) ? site.use_cases : []),
    ...(Array.isArray(site.capabilities) ? site.capabilities : []),
    ...(Array.isArray(site.alternatives_to) ? site.alternatives_to : []),
    ...(Array.isArray(site.search_intents) ? site.search_intents : []),
    ...(Array.isArray(site.tech_stack) ? site.tech_stack : []),
    ...(Array.isArray(site.ai_tags) ? site.ai_tags : []),
  ]
    .join(' ')
    .toLowerCase();
}

export function scoreWebsiteLocally(query, parsedIntent, site, queryEmbedding = null) {
  const qLower = query.toLowerCase().trim();
  const title = (site.title || '').toLowerCase();
  const domain = (site.domain || extractDomain(site.url || '')).toLowerCase();
  const purpose = (site.primary_purpose || '').toLowerCase();
  const desc = (site.description || '').toLowerCase();
  const alternatives = Array.isArray(site.alternatives_to) ? site.alternatives_to.map((s) => s.toLowerCase()) : [];
  const tags = [
    ...(Array.isArray(site.use_cases) ? site.use_cases : []),
    ...(Array.isArray(site.capabilities) ? site.capabilities : []),
    ...(Array.isArray(site.tech_stack) ? site.tech_stack : []),
    ...(Array.isArray(site.ai_tags) ? site.ai_tags : []),
    ...(Array.isArray(site.search_intents) ? site.search_intents : []),
  ]
    .join(' ')
    .toLowerCase();

  let lexicalScore = 0;
  if (title === qLower || domain === qLower) lexicalScore += 12;
  else if (title.includes(qLower) || domain.includes(qLower)) lexicalScore += 6;
  if (purpose.includes(qLower) || desc.includes(qLower)) lexicalScore += 5;

  const terms = parsedIntent?.lexicalTerms || qLower.split(/\s+/).filter((t) => t.length >= 2);
  let matchedTerms = 0;
  for (const term of terms) {
    let hit = false;
    if (title.includes(term) || domain.includes(term)) {
      lexicalScore += 3.5;
      hit = true;
    }
    if (alternatives.some((a) => a.includes(term) || term.includes(a))) {
      lexicalScore += 4.5;
      hit = true;
    }
    if (purpose.includes(term) || tags.includes(term)) {
      lexicalScore += 2.5;
      hit = true;
    }
    if (desc.includes(term)) {
      lexicalScore += 1.5;
      hit = true;
    }
    if (hit) matchedTerms++;
  }

  if (terms.length > 1 && matchedTerms === terms.length) {
    lexicalScore += 4;
  }

  let facetBoost = 0;
  const constraints = parsedIntent?.constraints || {};
  if (constraints.pricingModel?.length && constraints.pricingModel.includes(site.pricing_model)) {
    facetBoost += 2.0;
  }
  if (constraints.hostingType?.length && constraints.hostingType.includes(site.hosting_type)) {
    facetBoost += 2.0;
  }
  if (constraints.resourceType?.length && constraints.resourceType.includes(site.resource_type)) {
    facetBoost += 1.5;
  }
  if (
    constraints.alternativesTo?.length &&
    alternatives.some((a) => constraints.alternativesTo.some((target) => a.includes(target) || target.includes(a)))
  ) {
    facetBoost += 4.0;
  }

  let semanticScore = 0;
  if (queryEmbedding && Array.isArray(site.purpose_embedding) && site.purpose_embedding.length === queryEmbedding.length) {
    semanticScore = cosineSimilarity(queryEmbedding, site.purpose_embedding);
  }

  return {
    website: site,
    lexicalScore,
    semanticScore,
    facetBoost,
    blobLength: buildSearchableBlob(site).length,
  };
}

export function runLocalHybridRank(query, parsedIntent, websites, queryEmbedding = null, limit = 25, rrfK = 40) {
  const scored = websites.map((site) => scoreWebsiteLocally(query, parsedIntent, site, queryEmbedding));

  const lexicalRanked = [...scored]
    .filter((s) => s.lexicalScore > 0)
    .sort((a, b) => b.lexicalScore - a.lexicalScore);
  const lexRankById = new Map(lexicalRanked.map((s, idx) => [s.website.id, idx + 1]));

  const semanticRanked = queryEmbedding
    ? [...scored]
        .filter((s) => s.semanticScore > 0.15)
        .sort((a, b) => b.semanticScore - a.semanticScore)
    : [];
  const semRankById = new Map(semanticRanked.map((s, idx) => [s.website.id, idx + 1]));

  const fused = scored
    .map((s) => {
      const lr = lexRankById.get(s.website.id);
      const sr = semRankById.get(s.website.id);
      const rrfScore =
        (lr ? 1.0 / (rrfK + lr) : 0) +
        (sr ? 1.4 / (rrfK + sr) : 0) +
        s.facetBoost * 0.01;
      return {
        ...s.website,
        semantic_score: s.semanticScore,
        lexical_score: s.lexicalScore,
        facet_boost: s.facetBoost,
        rrf_score: rrfScore,
      };
    })
    .filter((item) => item.rrf_score > 0)
    .sort((a, b) => b.rrf_score - a.rrf_score);

  if (fused.length > 0) {
    return fused.slice(0, limit);
  }

  // If neither embedding nor lexical overlap matched locally (for instance un-enriched sites),
  // return a bounded slice so specialized rerank can still inspect titles/URLs on small libraries.
  return websites.slice(0, Math.min(websites.length, 40));
}

export async function executeSearch({
  query,
  mode = 'specialized',
  category = null,
  filters = {},
  websites = null,
  supabase = null,
  userId = null,
  limit = 10,
}) {
  const startedAt = Date.now();
  const parsedIntent = parseSearchIntentDeterministic(query);

  const mergedPricing = filters?.pricingModel?.length ? filters.pricingModel : parsedIntent.constraints.pricingModel;
  const mergedHosting = filters?.hostingType?.length ? filters.hostingType : parsedIntent.constraints.hostingType;
  const mergedResource = filters?.resourceType?.length ? filters.resourceType : parsedIntent.constraints.resourceType;
  const mergedAlternatives = parsedIntent.constraints.alternativesTo;

  let queryEmbedding = null;
  let embeddingError = null;
  try {
    queryEmbedding = await generateEmbedding(parsedIntent.semanticQuery || query, 'RETRIEVAL_QUERY');
  } catch (err) {
    embeddingError = err?.message || 'Embedding unavailable';
  }

  let candidates = [];
  let retrievalSource = 'local_fallback';

  if (supabase && userId) {
    try {
      const { data: rpcRows, error: rpcError } = await supabase.rpc('hybrid_website_search', {
        query_text: query,
        query_embedding: queryEmbedding ? vectorToPgLiteral(queryEmbedding) : null,
        filter_category: category && category !== 'all' ? category : null,
        filter_pricing: mergedPricing?.length ? mergedPricing : null,
        filter_hosting: mergedHosting?.length ? mergedHosting : null,
        filter_resource_type: mergedResource?.length ? mergedResource : null,
        filter_alternatives: mergedAlternatives?.length ? mergedAlternatives : null,
        match_count: 28,
        full_text_weight: 1.0,
        semantic_weight: 1.4,
        rrf_k: 40,
      });

      if (!rpcError && Array.isArray(rpcRows)) {
        candidates = rpcRows;
        retrievalSource = queryEmbedding ? 'pgvector_hybrid_rrf' : 'postgres_fts_trgm';
      } else if (rpcError) {
        // Fallback smoothly if migration hasn't been applied yet
        console.warn('[SearchEngine] hybrid_website_search RPC unavailable:', rpcError.message);
      }
    } catch (err) {
      console.warn('[SearchEngine] RPC execution warning:', err?.message);
    }
  }

  if (candidates.length === 0 && Array.isArray(websites) && websites.length > 0) {
    let scoped = websites;
    if (category && category !== 'all') {
      if (category === 'Favorites') scoped = scoped.filter((w) => w.is_pinned);
      else scoped = scoped.filter((w) => w.category === category);
    }
    candidates = runLocalHybridRank(query, parsedIntent, scoped, queryEmbedding, 28);
    retrievalSource = queryEmbedding && scoped.some((s) => Array.isArray(s.purpose_embedding))
      ? 'local_hybrid_vector'
      : 'local_hybrid_profile';
  }

  // If DB RPC returned 0 candidates because rows aren't enriched yet, enrich candidate pool from client websites
  if (candidates.length === 0 && Array.isArray(websites) && websites.length > 0 && retrievalSource.startsWith('pg')) {
    candidates = websites.slice(0, Math.min(websites.length, 40));
    retrievalSource = `${retrievalSource}_cold_fallback`;
  } else if (mode === 'specialized' && Array.isArray(websites) && websites.length > 0 && candidates.length < 24) {
    // Include un-enriched pending rows during gradual migration so new or pending saves aren't hidden by partial lexical hits
    const seen = new Set(candidates.map((c) => c.id));
    const pendingExtras = websites
      .filter((w) => !seen.has(w.id) && (!w.enrichment_status || w.enrichment_status === 'pending'))
      .slice(0, 24 - candidates.length);
    if (pendingExtras.length > 0) {
      candidates = [...candidates, ...pendingExtras];
    }
  }

  if (mode === 'hybrid') {
    const hybridMatches = candidates.slice(0, limit).map((c) => ({
      id: c.id,
      fitTier: c.rrf_score >= 0.04 ? 'exact_match' : 'strong_alternative',
      whyItMatches: c.primary_purpose || c.description || `Matched ${c.domain || c.title}`,
      caveat: null,
      score: c.rrf_score || 0,
      website: c,
    }));

    return {
      matches: hybridMatches,
      alternatives: [],
      parsedIntent,
      retrievalSource,
      embeddingError,
      rerankModel: null,
      latencyMs: Date.now() - startedAt,
    };
  }

  const candidateById = new Map(candidates.map((c) => [c.id, c]));
  let reranked;
  try {
    reranked = await rerankSearchCandidates({
      query,
      parsedIntent,
      candidates,
      maxResults: limit,
    });
  } catch (err) {
    // Graceful degradation when LLM reranker is rate-limited
    console.warn('[SearchEngine] Rerank failed, returning hybrid ranking:', err?.message);
    const fallbackMatches = candidates.slice(0, Math.min(limit, 8)).map((c) => ({
      id: c.id,
      fitTier: 'strong_alternative',
      whyItMatches: c.primary_purpose || c.description || `Hybrid match from ${c.domain || c.title}`,
      caveat: 'Ranked by hybrid similarity (AI reranker temporarily unavailable)',
      website: c,
    }));
    return {
      matches: fallbackMatches,
      alternatives: [],
      parsedIntent,
      retrievalSource: `${retrievalSource}_rerank_fallback`,
      embeddingError,
      rerankModel: null,
      latencyMs: Date.now() - startedAt,
    };
  }

  const hydrate = (items) =>
    items
      .map((item) => {
        const website = candidateById.get(item.id);
        return website ? { ...item, website } : null;
      })
      .filter(Boolean);

  return {
    matches: hydrate(reranked.matches),
    alternatives: hydrate(reranked.alternatives),
    parsedIntent,
    retrievalSource,
    embeddingError,
    rerankModel: reranked.model,
    latencyMs: Date.now() - startedAt,
  };
}
