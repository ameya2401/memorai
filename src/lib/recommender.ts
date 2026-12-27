import type { Website, WebsiteRelation } from '../types';

const getDomain = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};

const tokenize = (text: string): Set<string> => {
  if (!text) return new Set();
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 2)
  );
};

const jaccardSimilarity = (setA: Set<string>, setB: Set<string>): number => {
  if (setA.size === 0 || setB.size === 0) return 0;
  const intersection = [...setA].filter((x) => setB.has(x)).length;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
};

const arrayOverlap = (a?: string[] | null, b?: string[] | null): string[] => {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || b.length === 0) return [];
  const setB = new Set(b.map((s) => s.toLowerCase()));
  return a.filter((item) => setB.has(item.toLowerCase()));
};

export interface RelatedWebsiteResult {
  website: Website;
  score: number;
  reasons: string[];
}

export const findRelatedWebsitesDetailed = (
  currentWebsite: Website,
  allWebsites: Website[],
  limit: number = 4,
  storedRelations: WebsiteRelation[] = []
): RelatedWebsiteResult[] => {
  const byId = new Map(allWebsites.map((w) => [w.id, w] as const));

  if (storedRelations.length > 0) {
    const precomputed = storedRelations
      .filter((r) => r.source_id === currentWebsite.id && byId.has(r.target_id))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((r) => ({
        website: byId.get(r.target_id)!,
        score: r.score,
        reasons: [r.reason || `Related (${r.relation_type})`],
      }));
    if (precomputed.length > 0) return precomputed;
  }

  const currentDomain = currentWebsite.domain || getDomain(currentWebsite.url);
  const currentTitleTokens = tokenize(currentWebsite.title);
  const currentPurposeTokens = tokenize(
    `${currentWebsite.primary_purpose || ''} ${currentWebsite.description || ''} ${(currentWebsite.use_cases || []).join(' ')}`
  );

  const scored: RelatedWebsiteResult[] = allWebsites
    .filter((w) => w.id !== currentWebsite.id)
    .map((website) => {
      let score = 0;
      const reasons: string[] = [];

      const sharedAlts = arrayOverlap(currentWebsite.alternatives_to, website.alternatives_to);
      if (sharedAlts.length > 0) {
        score += 6 + sharedAlts.length * 2;
        reasons.push(`Alternative in same space (${sharedAlts.slice(0, 2).join(', ')})`);
      }

      const sharedStack = arrayOverlap(currentWebsite.tech_stack, website.tech_stack);
      if (sharedStack.length > 0) {
        score += 2 + sharedStack.length * 1.5;
        reasons.push(`Shared stack: ${sharedStack.slice(0, 2).join(', ')}`);
      }

      const sharedTags = arrayOverlap(currentWebsite.ai_tags, website.ai_tags);
      if (sharedTags.length > 0) {
        score += sharedTags.length * 1.5;
        if (reasons.length === 0) {
          reasons.push(`Shared topics: ${sharedTags.slice(0, 2).join(', ')}`);
        }
      }

      if (currentWebsite.resource_type && website.resource_type === currentWebsite.resource_type) {
        score += 1.5;
      }

      const purposeSim = jaccardSimilarity(
        currentPurposeTokens,
        tokenize(`${website.primary_purpose || ''} ${website.description || ''} ${(website.use_cases || []).join(' ')}`)
      );
      if (purposeSim > 0) {
        score += purposeSim * 6;
        if (purposeSim >= 0.15 && reasons.length === 0) {
          reasons.push('Similar purpose and use case');
        }
      }

      if (website.category === currentWebsite.category && website.category !== 'Recently Added') {
        score += 3;
        if (reasons.length === 0) {
          reasons.push(`Category: ${website.category}`);
        }
      }

      const websiteDomain = website.domain || getDomain(website.url);
      if (currentDomain && websiteDomain === currentDomain) {
        score += 2;
        reasons.push(`Same domain: ${currentDomain}`);
      }

      const titleSim = jaccardSimilarity(currentTitleTokens, tokenize(website.title));
      if (titleSim > 0) {
        score += titleSim * 3;
      }

      return { website, score, reasons };
    })
    .filter((item) => item.score >= 2)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit);
};

export const findRelatedWebsites = (
  currentWebsite: Website,
  allWebsites: Website[],
  limit: number = 4
): Website[] => {
  return findRelatedWebsitesDetailed(currentWebsite, allWebsites, limit).map((r) => r.website);
};

export const getRelationshipReason = (
  currentWebsite: Website,
  relatedWebsite: Website
): string[] => {
  const result = findRelatedWebsitesDetailed(currentWebsite, [currentWebsite, relatedWebsite], 1);
  if (result.length > 0 && result[0].reasons.length > 0) {
    return result[0].reasons;
  }
  return ['Potentially related resource'];
};
