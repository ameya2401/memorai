import { supabase } from './supabase';
import { smartSearch } from './smartSearch';
import type { SearchFilters, SpecializedSearchResponse, Website } from '../types';

export interface RunSearchOptions {
  query: string;
  mode?: 'hybrid' | 'specialized';
  category?: string;
  filters?: SearchFilters;
  websites?: Website[];
  limit?: number;
}

export async function runSpecializedSearch({
  query,
  mode = 'specialized',
  category = 'all',
  filters = {},
  websites = [],
  limit = 10,
}: RunSearchOptions): Promise<SpecializedSearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) {
    return {
      matches: websites.map((w) => ({
        id: w.id,
        fitTier: 'exact_match',
        whyItMatches: w.primary_purpose || w.description || '',
        caveat: null,
        website: w,
      })),
      alternatives: [],
      parsedIntent: null,
      retrievalSource: 'empty_query',
      latencyMs: 0,
      searchLogId: null,
    };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;

  if (!token) {
    throw new Error('You must be signed in to run specialized search');
  }

  const res = await fetch('/api/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      query: trimmed,
      mode,
      category,
      filters,
      limit,
      websites: websites.slice(0, 200),
    }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(errorData.details || errorData.error || `Server returned ${res.status}`);
  }

  const data = await res.json();
  return {
    matches: Array.isArray(data.matches) ? data.matches : [],
    alternatives: Array.isArray(data.alternatives) ? data.alternatives : [],
    parsedIntent: data.parsedIntent || null,
    retrievalSource: data.retrievalSource || 'server',
    latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : 0,
    searchLogId: data.searchLogId || null,
  };
}

export async function recordSearchFeedback(params: {
  searchLogId: string | null;
  clickedWebsiteId?: string;
  feedbackScore?: 1 | -1;
}): Promise<void> {
  if (!params.searchLogId) return;
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) return;

    await fetch('/api/search-feedback', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(params),
    });
  } catch {
    // Telemetry feedback should never interrupt UX
  }
}

export const searchWebsitesWithAI = async (query: string, websites: Website[]): Promise<Website[]> => {
  if (!query.trim()) return websites;
  if (websites.length === 0) return [];

  try {
    const result = await runSpecializedSearch({
      query,
      mode: 'specialized',
      websites,
      limit: 10,
    });
    return result.matches.map((m) => m.website);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('429') || msg.toLowerCase().includes('rate limit')) {
      return smartSearch(query, websites).websites.slice(0, 8);
    }
    throw err;
  }
};
