import { applyCors, createUserSupabaseClient } from './_lib/supabase.js';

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
    const { searchLogId, clickedWebsiteId, feedbackScore } = req.body || {};

    if (!searchLogId || typeof searchLogId !== 'string') {
      res.status(400).json({ error: 'searchLogId is required' });
      return;
    }

    const updates = {};
    if (typeof clickedWebsiteId === 'string' && clickedWebsiteId) {
      updates.clicked_website_id = clickedWebsiteId;
    }
    if (feedbackScore === 1 || feedbackScore === -1) {
      updates.feedback_score = feedbackScore;
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: 'No valid feedback fields provided' });
      return;
    }

    const { error } = await supabase
      .from('search_logs')
      .update(updates)
      .eq('id', searchLogId)
      .eq('user_id', user.id);

    if (error) {
      if (error.message?.includes('does not exist')) {
        res.status(200).json({ success: false, migrationRequired: true });
        return;
      }
      throw error;
    }

    res.status(200).json({ success: true });
  } catch (err) {
    console.error('[Search Feedback API] Error:', err);
    res.status(500).json({ error: err?.message || 'Failed to record feedback' });
  }
}
