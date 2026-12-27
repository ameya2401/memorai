import { applyCors, createUserSupabaseClient } from './_lib/supabase.js';
import { normalizeUrl, extractDomain } from './_lib/url.js';
import { extractWebsiteContent } from './_lib/extractor.js';
import {
  buildProfileDocument,
  generateEmbedding,
  profileWebsite,
  vectorToPgLiteral,
} from './_lib/gemini.js';

const MAX_BATCH = 5;
const CURRENT_ENRICHMENT_VERSION = 1;

function looksLikePlaceholderTitle(title, url) {
  if (!title) return true;
  const cleanTitle = title.trim().toLowerCase();
  const cleanUrl = (url || '').trim().toLowerCase();
  if (cleanTitle === cleanUrl) return true;
  const domain = extractDomain(url);
  if (cleanTitle === domain) return true;
  // Matches deriveTitleFromUrl format: host/seg1 or host/seg1/seg2
  if (domain && cleanTitle.startsWith(`${domain}/`)) return true;
  return false;
}

async function refreshRelationsForWebsite(supabase, userId, websiteId, profile) {
  try {
    const { data: similar } = await supabase.rpc('match_similar_websites', {
      target_website_id: websiteId,
      match_count: 6,
    });

    await supabase
      .from('website_relations')
      .delete()
      .eq('user_id', userId)
      .eq('source_id', websiteId);

    if (!Array.isArray(similar) || similar.length === 0) return;

    const myAlts = new Set(profile.alternativesTo || []);
    const myStack = new Set(profile.techStack || []);

    const rows = similar
      .filter((s) => typeof s.similarity_score === 'number' && s.similarity_score >= 0.52)
      .map((s) => {
        const theirAlts = Array.isArray(s.alternatives_to) ? s.alternatives_to : [];
        const theirStack = Array.isArray(s.tech_stack) ? s.tech_stack : [];
        const sharedAlts = theirAlts.filter((a) => myAlts.has(a));
        const sharedStack = theirStack.filter((t) => myStack.has(t));

        let relationType = 'semantic';
        let reason = 'Similar functional purpose';
        if (sharedAlts.length > 0) {
          relationType = 'alternative';
          reason = `Shared alternatives: ${sharedAlts.slice(0, 2).join(', ')}`;
        } else if (sharedStack.length >= 2) {
          relationType = 'same_stack';
          reason = `Shared stack: ${sharedStack.slice(0, 3).join(', ')}`;
        } else if (s.resource_type && profile.resourceType && s.resource_type !== profile.resourceType) {
          relationType = 'companion';
          reason = 'Complementary workflow tool';
        }

        return {
          user_id: userId,
          source_id: websiteId,
          target_id: s.id,
          relation_type: relationType,
          score: Number(s.similarity_score.toFixed(4)),
          reason,
        };
      });

    if (rows.length > 0) {
      await supabase.from('website_relations').upsert(rows, {
        onConflict: 'source_id,target_id,relation_type',
      });
    }
  } catch {
    // Relation refresh is non-critical
  }
}

export async function enrichSingleWebsite(supabase, userId, site) {
  const norm = normalizeUrl(site.url);
  const canonicalUrl = norm.valid ? norm.canonicalUrl : null;
  const domain = norm.valid ? norm.domain : extractDomain(site.url);

  await supabase
    .from('websites')
    .update({ enrichment_status: 'processing' })
    .eq('id', site.id)
    .eq('user_id', userId);

  try {
    const extracted = await extractWebsiteContent(site.url);
    const profile = await profileWebsite({
      url: site.url,
      domain,
      currentTitle: site.title,
      userCategory: site.category,
      userDescription: site.description,
      extracted,
    });

    const profileDoc = buildProfileDocument({ ...site, domain }, profile);
    let embeddingVector = null;
    try {
      embeddingVector = await generateEmbedding(profileDoc, 'RETRIEVAL_DOCUMENT');
    } catch (embErr) {
      console.warn('[Enrich] Embedding generation failed for', site.id, embErr?.message);
    }

    const shouldUpgradeTitle =
      profile.cleanTitle && looksLikePlaceholderTitle(site.title, site.url);

    const status = extracted.ok ? 'ready' : 'partial';

    const updatePayload = {
      canonical_url: canonicalUrl,
      domain,
      ...(shouldUpgradeTitle ? { title: profile.cleanTitle } : {}),
      resource_type: profile.resourceType,
      primary_purpose: profile.primaryPurpose,
      use_cases: profile.useCases,
      capabilities: profile.capabilities,
      alternatives_to: profile.alternativesTo,
      search_intents: profile.searchIntents,
      tech_stack: profile.techStack,
      target_audience: profile.targetAudience,
      ai_tags: profile.aiTags,
      pricing_model: profile.pricingModel,
      hosting_type: profile.hostingType,
      requires_signup: profile.requiresSignup,
      content_snapshot: extracted.contentSnapshot || null,
      http_status: extracted.httpStatus ?? null,
      last_checked_at: new Date().toISOString(),
      enrichment_status: status,
      enrichment_error: extracted.ok ? null : (extracted.error || 'Minimal page content extracted'),
      enrichment_version: CURRENT_ENRICHMENT_VERSION,
      enriched_at: new Date().toISOString(),
      ...(embeddingVector ? { purpose_embedding: vectorToPgLiteral(embeddingVector) } : {}),
    };

    const { data: updated, error: updateError } = await supabase
      .from('websites')
      .update(updatePayload)
      .eq('id', site.id)
      .eq('user_id', userId)
      .select()
      .single();

    if (updateError) {
      throw updateError;
    }

    if (embeddingVector) {
      await refreshRelationsForWebsite(supabase, userId, site.id, profile);
    }

    return { id: site.id, status, website: updated };
  } catch (err) {
    const message = err?.message || 'Enrichment failed';
    await supabase
      .from('websites')
      .update({
        enrichment_status: 'failed',
        enrichment_error: message.slice(0, 300),
      })
      .eq('id', site.id)
      .eq('user_id', userId);
    return { id: site.id, status: 'failed', error: message };
  }
}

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
    const { websiteId, websiteIds, force = false } = req.body || {};

    const ids = Array.isArray(websiteIds)
      ? websiteIds.filter((id) => typeof id === 'string').slice(0, MAX_BATCH)
      : typeof websiteId === 'string'
        ? [websiteId]
        : [];

    if (ids.length === 0) {
      res.status(400).json({ error: 'websiteId or websiteIds array is required' });
      return;
    }

    const { data: rows, error: fetchError } = await supabase
      .from('websites')
      .select('id, url, title, category, description, enrichment_status, enrichment_version')
      .eq('user_id', user.id)
      .in('id', ids);

    if (fetchError) {
      if (fetchError.message?.includes('does not exist')) {
        res.status(409).json({
          error: 'Functional profile database migration not applied yet',
          migrationRequired: true,
        });
        return;
      }
      throw fetchError;
    }

    const targetRows = (rows || []).filter(
      (r) => force || r.enrichment_status !== 'ready' || (r.enrichment_version || 0) < CURRENT_ENRICHMENT_VERSION
    );

    const results = [];
    for (const site of targetRows) {
      results.push(await enrichSingleWebsite(supabase, user.id, site));
    }

    res.status(200).json({
      processed: results.length,
      results,
    });
  } catch (err) {
    console.error('[Enrich API] Error:', err);
    res.status(500).json({
      error: 'Website enrichment failed',
      details: err?.message || 'Unknown error',
    });
  }
}
