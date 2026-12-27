/*
# Baseline Reconciliation, Functional Website Profiles, Hybrid Search & Telemetry

## Overview
Additive, zero-downtime migration that:
1. Codifies the `is_pinned` column missing from prior checked-in migrations.
2. Enables `pgvector` and `pg_trgm` extensions.
3. Adds functional profile columns to `public.websites` (`primary_purpose`, `use_cases`,
   `capabilities`, `alternatives_to`, `search_intents`, `tech_stack`, `target_audience`,
   `ai_tags`, `pricing_model`, `hosting_type`, `resource_type`, `content_snapshot`,
   `canonical_url`, `domain`, `enrichment_status`, `http_status`, `search_tsv`,
   and `purpose_embedding vector(768)`).
4. Maintains weighted `search_tsv` automatically via trigger and backfills existing rows.
5. Adds `public.search_logs` and `public.website_relations` with strict RLS.
6. Adds `public.hybrid_website_search` (RRF combining vector + FTS + trigram + facets)
   and `public.match_similar_websites` RPC functions.
*/

-- 1. Required extensions
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Reconcile missing baseline column and add functional profile columns
ALTER TABLE public.websites
  ADD COLUMN IF NOT EXISTS is_pinned boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS canonical_url text,
  ADD COLUMN IF NOT EXISTS domain text,
  ADD COLUMN IF NOT EXISTS resource_type text,
  ADD COLUMN IF NOT EXISTS primary_purpose text,
  ADD COLUMN IF NOT EXISTS use_cases text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS capabilities text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS alternatives_to text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS search_intents text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS tech_stack text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS target_audience text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS ai_tags text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS pricing_model text DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS hosting_type text DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS requires_signup boolean,
  ADD COLUMN IF NOT EXISTS content_snapshot text,
  ADD COLUMN IF NOT EXISTS enrichment_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS enrichment_error text,
  ADD COLUMN IF NOT EXISTS enrichment_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS enriched_at timestamptz,
  ADD COLUMN IF NOT EXISTS http_status integer,
  ADD COLUMN IF NOT EXISTS last_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS search_tsv tsvector,
  ADD COLUMN IF NOT EXISTS purpose_embedding vector(768);

-- 3. Trigger to maintain weighted tsvector automatically on insert/update
CREATE OR REPLACE FUNCTION public.compute_website_search_tsv()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.domain IS NULL OR NEW.domain = '' THEN
    NEW.domain := regexp_replace(
      split_part(regexp_replace(lower(coalesce(NEW.url, '')), '^https?://(www\.)?', ''), '/', 1),
      ':\d+$',
      ''
    );
  END IF;

  NEW.search_tsv :=
    setweight(
      to_tsvector(
        'english',
        coalesce(NEW.title, '') || ' ' ||
        coalesce(NEW.domain, '') || ' ' ||
        array_to_string(coalesce(NEW.alternatives_to, '{}'), ' ')
      ),
      'A'
    ) ||
    setweight(
      to_tsvector(
        'english',
        coalesce(NEW.primary_purpose, '') || ' ' ||
        array_to_string(coalesce(NEW.use_cases, '{}'), ' ') || ' ' ||
        array_to_string(coalesce(NEW.capabilities, '{}'), ' ') || ' ' ||
        array_to_string(coalesce(NEW.ai_tags, '{}'), ' ') || ' ' ||
        coalesce(NEW.category, '')
      ),
      'B'
    ) ||
    setweight(
      to_tsvector(
        'english',
        array_to_string(coalesce(NEW.search_intents, '{}'), ' ') || ' ' ||
        array_to_string(coalesce(NEW.tech_stack, '{}'), ' ') || ' ' ||
        coalesce(NEW.description, '')
      ),
      'C'
    ) ||
    setweight(
      to_tsvector('english', left(coalesce(NEW.content_snapshot, ''), 4000)),
      'D'
    );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_websites_search_tsv ON public.websites;
CREATE TRIGGER trg_websites_search_tsv
  BEFORE INSERT OR UPDATE OF
    url, title, domain, category, description,
    primary_purpose, use_cases, capabilities, alternatives_to,
    search_intents, tech_stack, ai_tags, content_snapshot
  ON public.websites
  FOR EACH ROW
  EXECUTE FUNCTION public.compute_website_search_tsv();

-- Backfill domain & search_tsv for existing rows without altering user data
UPDATE public.websites
SET domain = regexp_replace(
  split_part(regexp_replace(lower(coalesce(url, '')), '^https?://(www\.)?', ''), '/', 1),
  ':\d+$',
  ''
)
WHERE domain IS NULL OR search_tsv IS NULL;

-- 4. Indexes for hybrid retrieval and enrichment queue
CREATE INDEX IF NOT EXISTS idx_websites_search_tsv
  ON public.websites USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS idx_websites_purpose_embedding
  ON public.websites USING hnsw (purpose_embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_websites_title_trgm
  ON public.websites USING GIN (title gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_websites_domain_trgm
  ON public.websites USING GIN (domain gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_websites_use_cases
  ON public.websites USING GIN (use_cases);

CREATE INDEX IF NOT EXISTS idx_websites_alternatives_to
  ON public.websites USING GIN (alternatives_to);

CREATE INDEX IF NOT EXISTS idx_websites_ai_tags
  ON public.websites USING GIN (ai_tags);

CREATE INDEX IF NOT EXISTS idx_websites_tech_stack
  ON public.websites USING GIN (tech_stack);

CREATE INDEX IF NOT EXISTS idx_websites_enrichment_status
  ON public.websites (user_id, enrichment_status);

CREATE INDEX IF NOT EXISTS idx_websites_user_canonical
  ON public.websites (user_id, canonical_url)
  WHERE canonical_url IS NOT NULL;

-- 5. Search logs & relevance feedback telemetry
CREATE TABLE IF NOT EXISTS public.search_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  query text NOT NULL,
  search_mode text NOT NULL DEFAULT 'hybrid',
  parsed_intent jsonb,
  returned_ids uuid[] DEFAULT '{}',
  clicked_website_id uuid REFERENCES public.websites(id) ON DELETE SET NULL,
  feedback_score smallint CHECK (feedback_score IN (-1, 1)),
  latency_ms integer,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_search_logs_user_created
  ON public.search_logs (user_id, created_at DESC);

ALTER TABLE public.search_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own search logs" ON public.search_logs;
CREATE POLICY "Users can view their own search logs"
  ON public.search_logs FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their own search logs" ON public.search_logs;
CREATE POLICY "Users can insert their own search logs"
  ON public.search_logs FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own search logs" ON public.search_logs;
CREATE POLICY "Users can update their own search logs"
  ON public.search_logs FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 6. Semantic & functional website relations for graph & recommendations
CREATE TABLE IF NOT EXISTS public.website_relations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_id uuid NOT NULL REFERENCES public.websites(id) ON DELETE CASCADE,
  target_id uuid NOT NULL REFERENCES public.websites(id) ON DELETE CASCADE,
  relation_type text NOT NULL CHECK (relation_type IN ('alternative', 'companion', 'same_stack', 'semantic')),
  score double precision NOT NULL DEFAULT 0,
  reason text,
  created_at timestamptz DEFAULT now(),
  UNIQUE (source_id, target_id, relation_type)
);

CREATE INDEX IF NOT EXISTS idx_website_relations_user_source
  ON public.website_relations (user_id, source_id);

ALTER TABLE public.website_relations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own website relations" ON public.website_relations;
CREATE POLICY "Users can view their own website relations"
  ON public.website_relations FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their own website relations" ON public.website_relations;
CREATE POLICY "Users can insert their own website relations"
  ON public.website_relations FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own website relations" ON public.website_relations;
CREATE POLICY "Users can update their own website relations"
  ON public.website_relations FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their own website relations" ON public.website_relations;
CREATE POLICY "Users can delete their own website relations"
  ON public.website_relations FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- 7. Hybrid search RPC combining pgvector, weighted FTS, trigram, and soft facet boosts
CREATE OR REPLACE FUNCTION public.hybrid_website_search(
  query_text text,
  query_embedding vector(768) DEFAULT NULL,
  filter_category text DEFAULT NULL,
  filter_pricing text[] DEFAULT NULL,
  filter_hosting text[] DEFAULT NULL,
  filter_resource_type text[] DEFAULT NULL,
  filter_alternatives text[] DEFAULT NULL,
  match_count integer DEFAULT 25,
  full_text_weight double precision DEFAULT 1.0,
  semantic_weight double precision DEFAULT 1.4,
  rrf_k integer DEFAULT 40
)
RETURNS TABLE (
  id uuid,
  url text,
  canonical_url text,
  domain text,
  title text,
  category text,
  description text,
  favicon text,
  is_pinned boolean,
  resource_type text,
  primary_purpose text,
  use_cases text[],
  capabilities text[],
  alternatives_to text[],
  search_intents text[],
  tech_stack text[],
  target_audience text[],
  ai_tags text[],
  pricing_model text,
  hosting_type text,
  enrichment_status text,
  http_status integer,
  created_at timestamptz,
  semantic_score double precision,
  lexical_score double precision,
  facet_boost double precision,
  rrf_score double precision
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  WITH q_parsed AS (
    SELECT
      trim(coalesce(query_text, '')) AS raw_q,
      websearch_to_tsquery('english', trim(coalesce(query_text, ''))) AS strict_tsq,
      CASE
        WHEN plainto_tsquery('english', trim(coalesce(query_text, '')))::text <> ''
        THEN replace(plainto_tsquery('english', trim(coalesce(query_text, '')))::text, ' & ', ' | ')::tsquery
        ELSE to_tsquery('english', '')
      END AS relaxed_tsq
  ),
  scoped AS (
    SELECT w.*
    FROM public.websites w
    WHERE w.user_id = auth.uid()
      AND (
        filter_category IS NULL
        OR filter_category = 'all'
        OR (filter_category = 'Favorites' AND w.is_pinned = true)
        OR w.category = filter_category
      )
  ),
  lexical_scored AS (
    SELECT
      s.id,
      (
        CASE
          WHEN q.strict_tsq <> to_tsquery('english', '') AND s.search_tsv @@ q.strict_tsq
          THEN ts_rank_cd(s.search_tsv, q.strict_tsq) * 2.0
          ELSE 0.0
        END +
        CASE
          WHEN q.relaxed_tsq <> to_tsquery('english', '') AND s.search_tsv @@ q.relaxed_tsq
          THEN ts_rank_cd(s.search_tsv, q.relaxed_tsq) * 0.75
          ELSE 0.0
        END +
        GREATEST(
          similarity(lower(coalesce(s.title, '')), lower(q.raw_q)),
          similarity(lower(coalesce(s.domain, '')), lower(q.raw_q))
        ) * 0.65
      ) AS lex_score
    FROM scoped s, q_parsed q
    WHERE q.raw_q <> ''
      AND (
        (q.strict_tsq <> to_tsquery('english', '') AND s.search_tsv @@ q.strict_tsq)
        OR (q.relaxed_tsq <> to_tsquery('english', '') AND s.search_tsv @@ q.relaxed_tsq)
        OR similarity(lower(coalesce(s.title, '')), lower(q.raw_q)) > 0.18
        OR similarity(lower(coalesce(s.domain, '')), lower(q.raw_q)) > 0.25
        OR (filter_alternatives IS NOT NULL AND s.alternatives_to && filter_alternatives)
      )
  ),
  lexical_ranked AS (
    SELECT
      id,
      lex_score,
      row_number() OVER (ORDER BY lex_score DESC) AS lex_rank
    FROM lexical_scored
    WHERE lex_score > 0
    LIMIT LEAST(GREATEST(match_count, 10) * 3, 90)
  ),
  semantic_scored AS (
    SELECT
      s.id,
      1.0 - (s.purpose_embedding <=> query_embedding) AS sem_score
    FROM scoped s
    WHERE query_embedding IS NOT NULL
      AND s.purpose_embedding IS NOT NULL
    ORDER BY s.purpose_embedding <=> query_embedding ASC
    LIMIT LEAST(GREATEST(match_count, 10) * 3, 90)
  ),
  semantic_ranked AS (
    SELECT
      id,
      sem_score,
      row_number() OVER (ORDER BY sem_score DESC) AS sem_rank
    FROM semantic_scored
  ),
  combined AS (
    SELECT
      s.*,
      coalesce(sr.sem_score, 0.0) AS semantic_score,
      coalesce(lr.lex_score, 0.0) AS lexical_score,
      (
        CASE WHEN filter_pricing IS NOT NULL AND s.pricing_model = ANY(filter_pricing) THEN 0.015 ELSE 0.0 END +
        CASE WHEN filter_hosting IS NOT NULL AND s.hosting_type = ANY(filter_hosting) THEN 0.015 ELSE 0.0 END +
        CASE WHEN filter_resource_type IS NOT NULL AND s.resource_type = ANY(filter_resource_type) THEN 0.012 ELSE 0.0 END +
        CASE WHEN filter_alternatives IS NOT NULL AND s.alternatives_to && filter_alternatives THEN 0.025 ELSE 0.0 END
      ) AS facet_boost,
      (
        coalesce(1.0 / (rrf_k + lr.lex_rank), 0.0) * full_text_weight +
        coalesce(1.0 / (rrf_k + sr.sem_rank), 0.0) * semantic_weight +
        CASE WHEN filter_pricing IS NOT NULL AND s.pricing_model = ANY(filter_pricing) THEN 0.015 ELSE 0.0 END +
        CASE WHEN filter_hosting IS NOT NULL AND s.hosting_type = ANY(filter_hosting) THEN 0.015 ELSE 0.0 END +
        CASE WHEN filter_resource_type IS NOT NULL AND s.resource_type = ANY(filter_resource_type) THEN 0.012 ELSE 0.0 END +
        CASE WHEN filter_alternatives IS NOT NULL AND s.alternatives_to && filter_alternatives THEN 0.025 ELSE 0.0 END
      ) AS rrf_score
    FROM scoped s
    LEFT JOIN lexical_ranked lr ON lr.id = s.id
    LEFT JOIN semantic_ranked sr ON sr.id = s.id
    WHERE lr.id IS NOT NULL OR sr.id IS NOT NULL
  )
  SELECT
    c.id,
    c.url,
    c.canonical_url,
    c.domain,
    c.title,
    c.category,
    c.description,
    c.favicon,
    c.is_pinned,
    c.resource_type,
    c.primary_purpose,
    c.use_cases,
    c.capabilities,
    c.alternatives_to,
    c.search_intents,
    c.tech_stack,
    c.target_audience,
    c.ai_tags,
    c.pricing_model,
    c.hosting_type,
    c.enrichment_status,
    c.http_status,
    c.created_at,
    c.semantic_score,
    c.lexical_score,
    c.facet_boost,
    c.rrf_score
  FROM combined c
  ORDER BY c.rrf_score DESC
  LIMIT LEAST(GREATEST(match_count, 1), 60);
$$;

-- 8. Similar websites RPC for semantic "Related in archive" and graph edges
CREATE OR REPLACE FUNCTION public.match_similar_websites(
  target_website_id uuid,
  match_count integer DEFAULT 6
)
RETURNS TABLE (
  id uuid,
  url text,
  domain text,
  title text,
  category text,
  description text,
  favicon text,
  primary_purpose text,
  resource_type text,
  pricing_model text,
  hosting_type text,
  alternatives_to text[],
  tech_stack text[],
  similarity_score double precision
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  WITH target AS (
    SELECT w.id, w.purpose_embedding, w.user_id
    FROM public.websites w
    WHERE w.id = target_website_id
      AND w.user_id = auth.uid()
    LIMIT 1
  )
  SELECT
    w.id,
    w.url,
    w.domain,
    w.title,
    w.category,
    w.description,
    w.favicon,
    w.primary_purpose,
    w.resource_type,
    w.pricing_model,
    w.hosting_type,
    w.alternatives_to,
    w.tech_stack,
    1.0 - (w.purpose_embedding <=> t.purpose_embedding) AS similarity_score
  FROM public.websites w
  CROSS JOIN target t
  WHERE w.user_id = auth.uid()
    AND w.id <> t.id
    AND t.purpose_embedding IS NOT NULL
    AND w.purpose_embedding IS NOT NULL
  ORDER BY w.purpose_embedding <=> t.purpose_embedding ASC
  LIMIT LEAST(GREATEST(match_count, 1), 20);
$$;
