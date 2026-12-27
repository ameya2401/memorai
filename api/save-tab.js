import {
  applyCors,
  createServiceSupabaseClient,
  createUserSupabaseClient,
  extractBearerToken,
  getSupabaseConfig,
} from './_lib/supabase.js';
import { normalizeUrl } from './_lib/url.js';
import { enrichSingleWebsite } from './enrich-website.js';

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
    if (!req.body || typeof req.body !== 'object') {
      res.status(400).json({ error: 'Missing JSON body' });
      return;
    }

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
    } else if (extensionSecret && extensionSecretHeader === extensionSecret && req.body.userId) {
      supabase = createServiceSupabaseClient();
      if (!supabase) {
        res.status(500).json({ error: 'SUPABASE_SERVICE_ROLE_KEY not configured on server' });
        return;
      }
      resolvedUserId = String(req.body.userId);
    } else {
      res.status(401).json({ error: 'Authentication required (Bearer token or valid extension secret)' });
      return;
    }

    const { url, title, category, description, favicon, created_at, autoEnrich = true } = req.body;
    if (!url || !title || !category) {
      res.status(400).json({ error: 'Missing required fields (url, title, category)' });
      return;
    }

    const norm = normalizeUrl(url);
    if (!norm.valid) {
      res.status(400).json({ error: norm.error || 'Invalid URL format' });
      return;
    }

    const sanitize = (str, maxLen = 1000) =>
      str ? String(str).slice(0, maxLen).replace(/<[^>]*>/g, '').trim() : null;

    const sanitizedTitle = sanitize(title, 500) || norm.domain;
    const sanitizedCategory = sanitize(category, 100) || 'Recently Added';
    const sanitizedDescription = sanitize(description, 2000);

    // Prevent duplicate saves by canonical_url (or raw url if migration isn't applied yet)
    try {
      const { data: existingByCanonical } = await supabase
        .from('websites')
        .select('id, url, title, category')
        .eq('user_id', resolvedUserId)
        .eq('canonical_url', norm.canonicalUrl)
        .limit(1)
        .maybeSingle();

      if (existingByCanonical) {
        res.status(200).json({ success: true, duplicate: true, website: existingByCanonical });
        return;
      }
    } catch {
      const { data: existingByUrl } = await supabase
        .from('websites')
        .select('id, url, title, category')
        .eq('user_id', resolvedUserId)
        .eq('url', norm.url)
        .limit(1)
        .maybeSingle();

      if (existingByUrl) {
        res.status(200).json({ success: true, duplicate: true, website: existingByUrl });
        return;
      }
    }

    if (
      sanitizedCategory &&
      sanitizedCategory !== 'Recently Added' &&
      sanitizedCategory !== 'Uncategorized'
    ) {
      try {
        const { data: existingCat } = await supabase
          .from('categories')
          .select('id')
          .eq('user_id', resolvedUserId)
          .eq('name', sanitizedCategory)
          .maybeSingle();

        if (!existingCat) {
          await supabase.from('categories').insert({
            name: sanitizedCategory,
            user_id: resolvedUserId,
          });
        }
      } catch {
        // Category auto-create is best-effort
      }
    }

    const baseRecord = {
      url: norm.url,
      title: sanitizedTitle,
      category: sanitizedCategory,
      description: sanitizedDescription,
      favicon: favicon || `https://www.google.com/s2/favicons?domain=${norm.domain}&sz=32`,
      user_id: resolvedUserId,
      created_at: created_at || new Date().toISOString(),
    };

    const extendedRecord = {
      ...baseRecord,
      canonical_url: norm.canonicalUrl,
      domain: norm.domain,
      enrichment_status: 'pending',
    };

    let insertedRow = null;
    let insertResult = await supabase
      .from('websites')
      .insert(extendedRecord)
      .select()
      .single();

    if (insertResult.error && insertResult.error.message?.includes('does not exist')) {
      insertResult = await supabase
        .from('websites')
        .insert(baseRecord)
        .select()
        .single();
    }

    if (insertResult.error) {
      res.status(500).json({ error: `Supabase insert failed: ${insertResult.error.message}` });
      return;
    }

    insertedRow = insertResult.data;

    if (autoEnrich && insertedRow && 'enrichment_status' in insertedRow && process.env.GEMINI_API_KEY) {
      try {
        await enrichSingleWebsite(supabase, resolvedUserId, insertedRow);
      } catch {
        // Enrichment failure must never fail saving
      }
    }

    res.status(200).json({ success: true, duplicate: false, website: insertedRow });
  } catch (err) {
    console.error('save-tab error:', err);
    res.status(500).json({ error: err?.message || 'Internal Server Error' });
  }
}
