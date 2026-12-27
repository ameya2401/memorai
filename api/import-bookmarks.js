import {
  applyCors,
  createServiceSupabaseClient,
  createUserSupabaseClient,
  extractBearerToken,
  getSupabaseConfig,
} from './_lib/supabase.js';
import { normalizeUrl } from './_lib/url.js';

const IMPORT_CATEGORY = 'Imported Bookmarks';
const CHUNK_SIZE = 100;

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
    } else if (extensionSecret && extensionSecretHeader === extensionSecret && req.body?.userId) {
      supabase = createServiceSupabaseClient();
      if (!supabase) {
        res.status(500).json({ error: 'SUPABASE_SERVICE_ROLE_KEY not configured on server' });
        return;
      }
      resolvedUserId = String(req.body.userId);
    } else {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const { bookmarks, category = IMPORT_CATEGORY } = req.body || {};
    if (!Array.isArray(bookmarks)) {
      res.status(400).json({ error: 'bookmarks must be an array' });
      return;
    }

    const targetCategory = String(category || IMPORT_CATEGORY).slice(0, 100).trim() || IMPORT_CATEGORY;

    // Fetch existing URLs for deduplication
    let existingSet = new Set();
    let supportsExtendedCols = true;

    const existingRes = await supabase
      .from('websites')
      .select('url, canonical_url')
      .eq('user_id', resolvedUserId);

    if (existingRes.error && existingRes.error.message?.includes('does not exist')) {
      supportsExtendedCols = false;
      const fallbackExisting = await supabase
        .from('websites')
        .select('url')
        .eq('user_id', resolvedUserId);
      existingSet = new Set((fallbackExisting.data || []).map((w) => w.url));
    } else {
      for (const row of existingRes.data || []) {
        if (row.url) existingSet.add(row.url);
        if (row.canonical_url) existingSet.add(row.canonical_url);
      }
    }

    const seenInBatch = new Set();
    const toInsert = [];
    let skippedDuplicates = 0;
    let invalidCount = 0;

    for (const bm of bookmarks) {
      if (!bm || typeof bm.url !== 'string') {
        invalidCount++;
        continue;
      }
      const norm = normalizeUrl(bm.url);
      if (!norm.valid) {
        invalidCount++;
        continue;
      }
      if (existingSet.has(norm.canonicalUrl) || existingSet.has(norm.url) || seenInBatch.has(norm.canonicalUrl)) {
        skippedDuplicates++;
        continue;
      }
      seenInBatch.add(norm.canonicalUrl);

      const cleanTitle = (typeof bm.title === 'string' ? bm.title : '')
        .replace(/<[^>]*>/g, '')
        .trim()
        .slice(0, 500) || norm.domain;

      const base = {
        url: norm.url,
        title: cleanTitle,
        category: targetCategory,
        description: null,
        favicon: `https://www.google.com/s2/favicons?domain=${norm.domain}&sz=32`,
        user_id: resolvedUserId,
        created_at: new Date().toISOString(),
      };

      toInsert.push(
        supportsExtendedCols
          ? {
              ...base,
              canonical_url: norm.canonicalUrl,
              domain: norm.domain,
              enrichment_status: 'pending',
            }
          : base
      );
    }

    if (toInsert.length > 0 && targetCategory !== 'Recently Added' && targetCategory !== 'Uncategorized') {
      try {
        const { data: cat } = await supabase
          .from('categories')
          .select('id')
          .eq('user_id', resolvedUserId)
          .eq('name', targetCategory)
          .maybeSingle();
        if (!cat) {
          await supabase.from('categories').insert({ name: targetCategory, user_id: resolvedUserId });
        }
      } catch {
        // Ignore category auto-create error
      }
    }

    let importedCount = 0;
    for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
      const batch = toInsert.slice(i, i + CHUNK_SIZE);
      const { error } = await supabase.from('websites').insert(batch);
      if (error) throw error;
      importedCount += batch.length;
    }

    res.status(200).json({
      success: true,
      importedCount,
      skippedDuplicates,
      invalidCount,
    });
  } catch (err) {
    console.error('[Import Bookmarks API] Error:', err);
    res.status(500).json({ error: err?.message || 'Bookmark import failed' });
  }
}
