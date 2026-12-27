import { supabase } from './supabase';
import type { Website } from '../types';

export interface EnrichItemResult {
  id: string;
  status: 'ready' | 'partial' | 'failed';
  website?: Website;
  error?: string;
}

export interface EnrichResponse {
  processed: number;
  results: EnrichItemResult[];
  migrationRequired?: boolean;
}

async function getAccessToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || '';
}

export async function enrichWebsiteById(websiteId: string, force = false): Promise<EnrichItemResult | null> {
  const res = await enrichWebsitesBatch([websiteId], force);
  return res.results[0] || null;
}

export async function enrichWebsitesBatch(websiteIds: string[], force = false): Promise<EnrichResponse> {
  if (websiteIds.length === 0) {
    return { processed: 0, results: [] };
  }

  const token = await getAccessToken();
  if (!token) {
    throw new Error('Authentication session required for website profiling');
  }

  const response = await fetch('/api/enrich-website', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ websiteIds: websiteIds.slice(0, 5), force }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 409 && payload.migrationRequired) {
      return { processed: 0, results: [], migrationRequired: true };
    }
    throw new Error(payload.error || `Enrichment failed (HTTP ${response.status})`);
  }

  return payload as EnrichResponse;
}

export async function checkLinksHealthBatch(websiteIds: string[]): Promise<Array<{ id: string; httpStatus: number | null; error: string | null }>> {
  if (websiteIds.length === 0) return [];
  const token = await getAccessToken();
  if (!token) return [];

  const response = await fetch('/api/check-links', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ websiteIds: websiteIds.slice(0, 10) }),
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || 'Link health check failed');
  }

  const data = await response.json();
  return data.results || [];
}
