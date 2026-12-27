import { applyCors, createServiceSupabaseClient, getSupabaseConfig } from './_lib/supabase.js';
import { normalizeUrl } from './_lib/url.js';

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
    const { url, title, category, email, secret } = req.query || {};
    const { extensionSecret } = getSupabaseConfig();

    if (extensionSecret && secret !== extensionSecret) {
      respondHtml(res, 401, 'Unauthorized: secret mismatch. Pass ?secret=YOUR_SECRET');
      return;
    }

    if (!url) {
      respondHtml(res, 400, 'Missing url (add ?url=...)');
      return;
    }

    const norm = normalizeUrl(String(url));
    if (!norm.valid) {
      respondHtml(res, 400, norm.error || 'Invalid URL');
      return;
    }

    const supabase = createServiceSupabaseClient();
    if (!supabase) {
      respondHtml(res, 500, 'Server not configured: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing');
      return;
    }

    if (!email) {
      respondHtml(res, 400, 'Missing email (add &email=YOUR_EMAIL)');
      return;
    }

    const { data: resolvedUserId, error: lookupError } = await supabase.rpc('get_user_id_by_email', {
      user_email: String(email),
    });

    if (lookupError) {
      respondHtml(res, 500, `User lookup failed: ${lookupError.message}`);
      return;
    }

    if (!resolvedUserId) {
      respondHtml(res, 400, 'Unknown email: log into the dashboard once with this email');
      return;
    }

    const safeTitle = (title ? String(title) : norm.domain).slice(0, 500);
    const safeCategory = (category ? String(category) : 'Uncategorized').slice(0, 100);

    const baseRecord = {
      url: norm.url,
      title: safeTitle,
      category: safeCategory,
      description: null,
      favicon: `https://www.google.com/s2/favicons?domain=${norm.domain}&sz=32`,
      user_id: resolvedUserId,
      created_at: new Date().toISOString(),
    };

    let insertResult = await supabase.from('websites').insert({
      ...baseRecord,
      canonical_url: norm.canonicalUrl,
      domain: norm.domain,
      enrichment_status: 'pending',
    });

    if (insertResult.error && insertResult.error.message?.includes('does not exist')) {
      insertResult = await supabase.from('websites').insert(baseRecord);
    }

    if (insertResult.error) {
      respondHtml(res, 500, `Save failed: ${insertResult.error.message}`);
      return;
    }

    respondHtmlAutoClose(res, 200, 'Saved to Memorai. You can close this tab.');
  } catch (err) {
    respondHtml(res, 500, `Internal Server Error: ${err?.message || err}`);
  }
}

function respondHtml(res, status, message) {
  res
    .status(status)
    .setHeader('Content-Type', 'text/html; charset=utf-8')
    .end(`<!doctype html><html><body style="font-family:system-ui;padding:16px;">${escapeHtml(message)}</body></html>`);
}

function respondHtmlAutoClose(res, status, message) {
  res
    .status(status)
    .setHeader('Content-Type', 'text/html; charset=utf-8')
    .end(
      `<!doctype html><html><body style="font-family:system-ui;padding:16px;">${escapeHtml(
        message
      )}<script>setTimeout(()=>window.close(),1000);</script></body></html>`
    );
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"]/g, (s) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[s]));
}
