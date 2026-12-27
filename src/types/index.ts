export type ResourceType =
  | 'saas_tool'
  | 'web_app'
  | 'developer_library'
  | 'documentation'
  | 'tutorial_video'
  | 'article_guide'
  | 'design_asset'
  | 'template_starter'
  | 'ai_playground'
  | 'dataset_api'
  | 'community_forum'
  | 'other';

export type PricingModel = 'free' | 'open_source' | 'freemium' | 'paid' | 'one_time' | 'unknown';
export type HostingType = 'cloud_saas' | 'self_hosted' | 'browser_app' | 'cli_desktop' | 'api_sdk' | 'content' | 'unknown';
export type EnrichmentStatus = 'pending' | 'processing' | 'ready' | 'partial' | 'failed' | 'manual';

export interface Website {
  id: string;
  url: string;
  canonical_url?: string | null;
  domain?: string | null;
  title: string;
  category: string;
  description?: string | null;
  favicon?: string | null;
  user_id: string;
  created_at: string;
  updated_at?: string;
  last_reminded_at?: string | null;
  reminder_dismissed?: boolean;
  is_pinned?: boolean;
  resource_type?: ResourceType | string | null;
  primary_purpose?: string | null;
  use_cases?: string[] | null;
  capabilities?: string[] | null;
  alternatives_to?: string[] | null;
  search_intents?: string[] | null;
  tech_stack?: string[] | null;
  target_audience?: string[] | null;
  ai_tags?: string[] | null;
  pricing_model?: PricingModel | string | null;
  hosting_type?: HostingType | string | null;
  requires_signup?: boolean | null;
  content_snapshot?: string | null;
  enrichment_status?: EnrichmentStatus | string | null;
  enrichment_error?: string | null;
  enrichment_version?: number | null;
  enriched_at?: string | null;
  http_status?: number | null;
  last_checked_at?: string | null;
}

export interface Category {
  id: string;
  name: string;
  count: number;
}

export interface User {
  id: string;
  email: string;
  created_at: string;
}

export type FitTier = 'exact_match' | 'strong_alternative' | 'partial_fit';

export interface SearchMatch {
  id: string;
  fitTier: FitTier;
  whyItMatches: string;
  caveat: string | null;
  score?: number;
  website: Website;
}

export interface SearchFilters {
  pricingModel?: string[];
  hostingType?: string[];
  resourceType?: string[];
}

export interface ParsedSearchIntent {
  rawQuery: string;
  semanticQuery: string;
  lexicalTerms: string[];
  constraints: {
    pricingModel: string[];
    hostingType: string[];
    resourceType: string[];
    alternativesTo: string[];
  };
}

export interface SpecializedSearchResponse {
  matches: SearchMatch[];
  alternatives: SearchMatch[];
  parsedIntent: ParsedSearchIntent | null;
  retrievalSource: string;
  latencyMs: number;
  searchLogId: string | null;
}

export interface WebsiteRelation {
  id: string;
  source_id: string;
  target_id: string;
  relation_type: 'alternative' | 'companion' | 'same_stack' | 'semantic';
  score: number;
  reason?: string | null;
}
