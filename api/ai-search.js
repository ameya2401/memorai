import { applyCors, createUserSupabaseClient, extractBearerToken } from './_lib/supabase.js';
import { executeSearch } from './_lib/searchEngine.js';

export default async function handler(req, res) {
  applyCors(req, res, 'POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  try {
    const { query, websites, category = null, filters = {}, mode = 'specialized' } = req.body || {};

    if (!query || typeof query !== 'string' || !query.trim()) {
      res.status(400).json({ error: 'Query is required and must be a non-empty string' });
      return;
    }

    const token = extractBearerToken(req);
    let supabase = null;
    let user = null;

    if (token) {
      const authResult = await createUserSupabaseClient(req);
      if (authResult.error) {
        res.status(authResult.status).json({ error: authResult.error });
        return;
      }
      supabase = authResult.supabase;
      user = authResult.user;
    } else if (!Array.isArray(websites)) {
      res.status(401).json({ error: 'Authentication or candidate websites array required' });
      return;
    }

    if (Array.isArray(websites) && websites.length === 0 && !supabase) {
      res.status(200).json({ ids: [], matches: [], alternatives: [] });
      return;
    }

    const result = await executeSearch({
      query: query.trim(),
      mode: mode === 'hybrid' ? 'hybrid' : 'specialized',
      category,
      filters,
      websites: Array.isArray(websites) ? websites : null,
      supabase,
      userId: user?.id || null,
      limit: 10,
    });

    res.status(200).json({
      ids: result.matches.map((m) => m.id),
      matches: result.matches,
      alternatives: result.alternatives,
      parsedIntent: result.parsedIntent,
      retrievalSource: result.retrievalSource,
      latencyMs: result.latencyMs,
    });
  } catch (err) {
    console.error('[AI Search API] Error:', err);
    res.status(500).json({
      error: 'AI search failed',
      details: err?.message || 'Unknown error',
    });
  }
}
