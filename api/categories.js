import {
  applyCors,
  createServiceSupabaseClient,
  createUserSupabaseClient,
  extractBearerToken,
  getSupabaseConfig,
} from './_lib/supabase.js';

export default async function handler(req, res) {
  applyCors(req, res, 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  try {
    const { extensionSecret } = getSupabaseConfig();
    const extensionSecretHeader = req.headers['x-extension-secret'];
    const token = extractBearerToken(req);

    let supabase = null;
    let resolvedUserId = null;

    if (token) {
      const authResult = await createUserSupabaseClient(req);
      if (authResult.error) {
        res.status(authResult.status).json({ error: authResult.error });
        return;
      }
      supabase = authResult.supabase;
      resolvedUserId = authResult.user.id;
    } else if (extensionSecret && extensionSecretHeader === extensionSecret && req.query?.userId) {
      supabase = createServiceSupabaseClient();
      if (!supabase) {
        res.status(500).json({ error: 'Server configuration error' });
        return;
      }
      resolvedUserId = String(req.query.userId);
    } else {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const { data: categories, error } = await supabase
      .from('categories')
      .select('id, name')
      .eq('user_id', resolvedUserId)
      .order('name');

    if (error) {
      throw error;
    }

    res.status(200).json({ categories: categories || [] });
  } catch (err) {
    console.error('categories-api error:', err);
    res.status(500).json({ error: err?.message || 'Internal Server Error' });
  }
}
