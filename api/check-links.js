import { applyCors, createUserSupabaseClient } from './_lib/supabase.js';
import { checkLinkHealth } from './_lib/extractor.js';

const MAX_BATCH = 10;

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
    const { websiteIds } = req.body || {};
    const ids = Array.isArray(websiteIds)
      ? websiteIds.filter((id) => typeof id === 'string').slice(0, MAX_BATCH)
      : [];

    if (ids.length === 0) {
      res.status(400).json({ error: 'websiteIds array is required' });
      return;
    }

    const { data: rows, error: fetchError } = await supabase
      .from('websites')
      .select('id, url')
      .eq('user_id', user.id)
      .in('id', ids);

    if (fetchError) throw fetchError;

    const results = await Promise.all(
      (rows || []).map(async (site) => {
        const health = await checkLinkHealth(site.url);
        const now = new Date().toISOString();
        await supabase
          .from('websites')
          .update({
            http_status: health.httpStatus,
            last_checked_at: now,
          })
          .eq('id', site.id)
          .eq('user_id', user.id);

        return {
          id: site.id,
          httpStatus: health.httpStatus,
          error: health.error,
          lastCheckedAt: now,
        };
      })
    );

    res.status(200).json({ results });
  } catch (err) {
    console.error('[Check Links API] Error:', err);
    res.status(500).json({ error: err?.message || 'Link health check failed' });
  }
}
