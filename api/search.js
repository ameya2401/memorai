import { applyCors, createUserSupabaseClient } from './_lib/supabase.js';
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
    const authResult = await createUserSupabaseClient(req);
    if (authResult.error) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const { supabase, user } = authResult;
    const {
      query,
      mode = 'specialized',
      category = null,
      filters = {},
      limit = 10,
      websites = null,
    } = req.body || {};

    if (!query || typeof query !== 'string' || !query.trim()) {
      res.status(400).json({ error: 'Query is required and must be a non-empty string' });
      return;
    }

    // If client did not pass fallback websites, fetch user's scoped list once if needed for cold fallback
    let clientWebsites = Array.isArray(websites) ? websites : null;
    if (!clientWebsites) {
      const { data: rows } = await supabase
        .from('websites')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(200);
      clientWebsites = rows || [];
    }

    const result = await executeSearch({
      query: query.trim(),
      mode: mode === 'hybrid' ? 'hybrid' : 'specialized',
      category,
      filters,
      websites: clientWebsites,
      supabase,
      userId: user.id,
      limit: Math.min(Math.max(Number(limit) || 10, 1), 20),
    });

    // Log search telemetry best-effort (skip silently if search_logs migration isn't applied yet)
    let searchLogId = null;
    try {
      const returnedIds = result.matches.map((m) => m.id);
      const { data: logRow } = await supabase
        .from('search_logs')
        .insert({
          user_id: user.id,
          query: query.trim().slice(0, 500),
          search_mode: mode === 'hybrid' ? 'hybrid' : 'specialized',
          parsed_intent: result.parsedIntent,
          returned_ids: returnedIds,
          latency_ms: result.latencyMs,
        })
        .select('id')
        .maybeSingle();
      searchLogId = logRow?.id || null;
    } catch {
      // Telemetry failure must never fail search
    }

    res.status(200).json({
      ids: result.matches.map((m) => m.id),
      matches: result.matches,
      alternatives: result.alternatives,
      parsedIntent: result.parsedIntent,
      retrievalSource: result.retrievalSource,
      latencyMs: result.latencyMs,
      searchLogId,
    });
  } catch (err) {
    console.error('[Search API] Error:', err);
    res.status(500).json({
      error: 'Search failed',
      details: err?.message || 'Unknown error',
    });
  }
}
