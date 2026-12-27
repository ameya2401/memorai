import type { Website } from '../types';

export interface SmartSearchResult {
  websites: Website[];
  suggestion: string | null;
  query: string;
  totalMatches: number;
}

interface ScoredWebsite {
  website: Website;
  score: number;
  matchedTerms: string[];
  matchedFields: string[];
}

function levenshteinDistance(a: string, b: string, maxDistance: number = 3): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  if (Math.abs(a.length - b.length) > maxDistance) return Infinity;

  if (a.length > b.length) {
    [a, b] = [b, a];
  }

  const aLen = a.length;
  const bLen = b.length;

  let prevRow: number[] = Array.from({ length: aLen + 1 }, (_, i) => i);
  let currRow: number[] = new Array(aLen + 1);

  for (let j = 1; j <= bLen; j++) {
    currRow[0] = j;
    let minInRow = j;

    for (let i = 1; i <= aLen; i++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      currRow[i] = Math.min(
        prevRow[i] + 1,
        currRow[i - 1] + 1,
        prevRow[i - 1] + cost
      );
      minInRow = Math.min(minInRow, currRow[i]);
    }

    if (minInRow > maxDistance) return Infinity;
    [prevRow, currRow] = [currRow, prevRow];
  }

  return prevRow[aLen] <= maxDistance ? prevRow[aLen] : Infinity;
}

function stringSimilarity(a: string, b: string): number {
  if (a === b) return 1.0;
  if (a.length === 0 || b.length === 0) return 0.0;

  const maxLen = Math.max(a.length, b.length);
  const distance = levenshteinDistance(a.toLowerCase(), b.toLowerCase(), maxLen);

  if (distance === Infinity) return 0.0;
  return 1.0 - distance / maxLen;
}

function isFuzzyMatch(query: string, target: string, threshold: number = 0.7): boolean {
  return stringSimilarity(query, target) >= threshold;
}

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractWords(text: string): string[] {
  return normalizeText(text).split(' ').filter((w) => w.length > 1);
}

function stemWord(word: string): string {
  const w = word.toLowerCase();
  const suffixes = ['ing', 'ed', 'es', 's', 'tion', 'ment', 'ness', 'able', 'ible', 'ful', 'less', 'ly', 'er', 'or', 'ist', 'ism'];
  for (const suffix of suffixes) {
    if (w.length > suffix.length + 2 && w.endsWith(suffix)) {
      return w.slice(0, -suffix.length);
    }
  }
  return w;
}

function generateAcronym(text: string): string {
  return extractWords(text)
    .map((w) => w[0])
    .join('')
    .toLowerCase();
}

function phoneticHash(word: string): string {
  if (!word) return '';
  const w = word.toLowerCase();
  let result = w[0];

  const map: Record<string, string> = {
    b: '1', f: '1', p: '1', v: '1',
    c: '2', g: '2', j: '2', k: '2', q: '2', s: '2', x: '2', z: '2',
    d: '3', t: '3',
    l: '4',
    m: '5', n: '5',
    r: '6',
  };

  let prev = map[w[0]] || '0';
  for (let i = 1; i < w.length && result.length < 4; i++) {
    const code = map[w[i]] || '0';
    if (code !== '0' && code !== prev) {
      result += code;
    }
    prev = code;
  }

  return result.padEnd(4, '0');
}

function flattenProfileArrays(website: Website): string {
  return [
    website.primary_purpose || '',
    ...(website.use_cases || []),
    ...(website.capabilities || []),
    ...(website.alternatives_to || []),
    ...(website.search_intents || []),
    ...(website.tech_stack || []),
    ...(website.ai_tags || []),
    website.resource_type || '',
    website.pricing_model || '',
    website.hosting_type || '',
  ].join(' ');
}

export function buildVocabulary(websites: Website[]): Set<string> {
  const vocabulary = new Set<string>();

  for (const website of websites) {
    const fields = [
      website.title || '',
      website.description || '',
      website.category || '',
      website.domain || '',
      website.url || '',
      flattenProfileArrays(website),
    ];

    for (const field of fields) {
      const words = extractWords(field);
      words.forEach((word) => {
        if (word.length >= 3) {
          vocabulary.add(word);
        }
      });
    }
  }

  return vocabulary;
}

function findBestMatch(word: string, vocabulary: Set<string>): string | null {
  if (vocabulary.has(word)) return null;

  let bestMatch: string | null = null;
  let bestSimilarity = 0.6;
  const wordPhonetic = phoneticHash(word);

  for (const vocabWord of vocabulary) {
    if (Math.abs(word.length - vocabWord.length) > 2) continue;

    const vocabPhonetic = phoneticHash(vocabWord);
    const phoneticMatch = wordPhonetic === vocabPhonetic;
    const similarity = stringSimilarity(word, vocabWord);
    const adjustedSimilarity = phoneticMatch ? similarity + 0.1 : similarity;

    if (adjustedSimilarity > bestSimilarity) {
      bestSimilarity = adjustedSimilarity;
      bestMatch = vocabWord;
    }
  }

  return bestMatch;
}

export function getSuggestion(query: string, vocabulary: Set<string>): string | null {
  const words = extractWords(query);
  if (words.length === 0) return null;

  let hasCorrection = false;
  const correctedWords: string[] = [];

  for (const word of words) {
    const correction = findBestMatch(word, vocabulary);
    if (correction) {
      correctedWords.push(correction);
      hasCorrection = true;
    } else {
      correctedWords.push(word);
    }
  }

  return hasCorrection ? correctedWords.join(' ') : null;
}

const SCORE_WEIGHTS = {
  EXACT_TITLE_FULL: 1000,
  EXACT_TITLE_WORD: 500,
  WORD_BOUNDARY_TITLE: 400,
  PREFIX_TITLE: 300,
  FUZZY_TITLE: 150,

  EXACT_ALTERNATIVE: 450,
  EXACT_PURPOSE_WORD: 300,
  WORD_BOUNDARY_PURPOSE: 220,
  EXACT_PROFILE_TAG: 260,

  EXACT_DESCRIPTION_WORD: 200,
  WORD_BOUNDARY_DESC: 150,

  EXACT_URL_PART: 250,
  URL_CONTAINS: 100,

  EXACT_CATEGORY: 400,
  CATEGORY_CONTAINS: 200,

  ACRONYM_MATCH: 350,
  ALL_TERMS_MATCH: 200,
  PINNED_BOOST: 50,
};

const MIN_SCORE_THRESHOLD = 150;

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isWordMatch(term: string, text: string): boolean {
  const regex = new RegExp(`\\b${escapeRegex(term)}\\b`, 'i');
  return regex.test(text);
}

function isWordStartMatch(term: string, text: string): boolean {
  const regex = new RegExp(`\\b${escapeRegex(term)}`, 'i');
  return regex.test(text);
}

function matchesAcronym(query: string, text: string): boolean {
  const acronym = generateAcronym(text);
  const q = query.toLowerCase().replace(/[^\w]/g, '');
  return acronym.length >= 2 && (acronym === q || acronym.startsWith(q));
}

function calculateScore(query: string, website: Website): ScoredWebsite {
  const queryLower = query.toLowerCase().trim();
  const queryTerms = queryLower.split(/\s+/).filter((t) => t.length >= 2);

  let score = 0;
  const matchedTerms: string[] = [];
  const matchedFields: string[] = [];
  let termsMatched = 0;

  const title = website.title || '';
  const titleLower = title.toLowerCase();
  const titleWords = titleLower.split(/\s+/).filter((w) => w.length > 1);

  const description = website.description || '';
  const descriptionLower = description.toLowerCase();

  const purposeLower = (website.primary_purpose || '').toLowerCase();
  const alternativesLower = (website.alternatives_to || []).map((a) => a.toLowerCase());
  const profileArrayText = [
    ...(website.use_cases || []),
    ...(website.capabilities || []),
    ...(website.tech_stack || []),
    ...(website.ai_tags || []),
    ...(website.search_intents || []),
  ]
    .join(' ')
    .toLowerCase();

  const category = website.category || '';
  const categoryLower = category.toLowerCase();

  const url = (website.url || '').toLowerCase().replace(/https?:\/\/(www\.)?/g, '');
  const urlParts = url.split(/[/._?&#=-]/).filter((p) => p.length > 1);

  if (isWordMatch(queryLower, titleLower)) {
    score += SCORE_WEIGHTS.EXACT_TITLE_FULL;
    matchedFields.push('title-exact-word');
    matchedTerms.push(queryLower);
  } else if (isWordStartMatch(queryLower, titleLower)) {
    score += SCORE_WEIGHTS.WORD_BOUNDARY_TITLE;
    matchedFields.push('title-word-start');
    matchedTerms.push(queryLower);
  }

  if (purposeLower && isWordMatch(queryLower, purposeLower)) {
    score += SCORE_WEIGHTS.EXACT_PURPOSE_WORD;
    matchedFields.push('purpose-exact-word');
  }

  if (alternativesLower.some((a) => a === queryLower || a.includes(queryLower))) {
    score += SCORE_WEIGHTS.EXACT_ALTERNATIVE;
    matchedFields.push('alternatives-exact');
    matchedTerms.push(queryLower);
  }

  if (profileArrayText && isWordMatch(queryLower, profileArrayText)) {
    score += SCORE_WEIGHTS.EXACT_PROFILE_TAG;
    matchedFields.push('profile-tag');
  }

  if (isWordMatch(queryLower, descriptionLower)) {
    score += SCORE_WEIGHTS.EXACT_DESCRIPTION_WORD;
    matchedFields.push('description-exact-word');
  }

  if (categoryLower === queryLower || isWordMatch(queryLower, categoryLower)) {
    score += SCORE_WEIGHTS.EXACT_CATEGORY;
    matchedFields.push('category-exact');
    matchedTerms.push(queryLower);
  } else if (categoryLower.includes(queryLower)) {
    score += SCORE_WEIGHTS.CATEGORY_CONTAINS;
    matchedFields.push('category-contains');
  }

  if (urlParts.some((p) => p === queryLower)) {
    score += SCORE_WEIGHTS.EXACT_URL_PART;
    matchedFields.push('url-exact-part');
    matchedTerms.push(queryLower);
  } else if (urlParts.some((p) => p.startsWith(queryLower) && queryLower.length >= 3)) {
    score += SCORE_WEIGHTS.URL_CONTAINS;
    matchedFields.push('url-starts');
  }

  if (queryLower.length >= 2 && queryLower.length <= 4 && matchesAcronym(queryLower, title)) {
    score += SCORE_WEIGHTS.ACRONYM_MATCH;
    matchedTerms.push(`${queryLower}(acronym)`);
    matchedFields.push('title-acronym');
  }

  if (queryTerms.length > 0) {
    for (const term of queryTerms) {
      let termMatched = false;

      if (titleWords.includes(term)) {
        score += SCORE_WEIGHTS.EXACT_TITLE_WORD;
        termMatched = true;
        if (!matchedTerms.includes(term)) matchedTerms.push(term);
        matchedFields.push('title-word');
      } else if (titleWords.some((w) => w.startsWith(term))) {
        score += SCORE_WEIGHTS.PREFIX_TITLE;
        termMatched = true;
        if (!matchedTerms.includes(term)) matchedTerms.push(term);
        matchedFields.push('title-prefix');
      } else if (term.length >= 4) {
        for (const titleWord of titleWords) {
          if (titleWord.length >= 4 && isFuzzyMatch(term, titleWord, 0.75)) {
            score += SCORE_WEIGHTS.FUZZY_TITLE;
            termMatched = true;
            if (!matchedTerms.includes(titleWord)) matchedTerms.push(titleWord);
            matchedFields.push('title-fuzzy');
            break;
          }
        }
      }

      if (alternativesLower.some((a) => a === term || a.includes(term))) {
        score += SCORE_WEIGHTS.EXACT_ALTERNATIVE;
        termMatched = true;
        matchedFields.push('alternative-term');
      }

      if (purposeLower && isWordMatch(term, purposeLower)) {
        score += SCORE_WEIGHTS.WORD_BOUNDARY_PURPOSE;
        termMatched = true;
        matchedFields.push('purpose-word');
      }

      if (profileArrayText && isWordMatch(term, profileArrayText)) {
        score += SCORE_WEIGHTS.WORD_BOUNDARY_DESC;
        termMatched = true;
        matchedFields.push('profile-word');
      }

      if (isWordMatch(term, descriptionLower)) {
        score += SCORE_WEIGHTS.WORD_BOUNDARY_DESC;
        termMatched = true;
        matchedFields.push('desc-word');
      }

      if (urlParts.some((p) => p === term || p.startsWith(term))) {
        score += SCORE_WEIGHTS.URL_CONTAINS;
        termMatched = true;
        matchedFields.push('url-term');
      }

      if (termMatched) termsMatched++;
    }

    if (queryTerms.length > 1 && termsMatched === queryTerms.length) {
      score += SCORE_WEIGHTS.ALL_TERMS_MATCH;
    }
  }

  if (website.is_pinned && score > 0) {
    score += SCORE_WEIGHTS.PINNED_BOOST;
  }

  return { website, score, matchedTerms, matchedFields };
}

export function smartSearch(
  query: string,
  websites: Website[],
  vocabulary?: Set<string>
): SmartSearchResult {
  const trimmedQuery = query.trim();

  if (!trimmedQuery) {
    return {
      websites,
      suggestion: null,
      query: '',
      totalMatches: websites.length,
    };
  }

  const scoredWebsites: ScoredWebsite[] = websites
    .map((website) => calculateScore(trimmedQuery, website))
    .filter((sw) => sw.score >= MIN_SCORE_THRESHOLD)
    .sort((a, b) => b.score - a.score);

  let suggestion: string | null = null;
  if (vocabulary && scoredWebsites.length < 3) {
    suggestion = getSuggestion(trimmedQuery, vocabulary);
    if (suggestion && normalizeText(suggestion) === normalizeText(trimmedQuery)) {
      suggestion = null;
    }
  }

  return {
    websites: scoredWebsites.map((sw) => sw.website),
    suggestion,
    query: trimmedQuery,
    totalMatches: scoredWebsites.length,
  };
}

export function quickSearch(query: string, websites: Website[]): Website[] {
  const trimmedQuery = query.trim().toLowerCase();
  if (!trimmedQuery) return websites;

  if (trimmedQuery.length === 1) {
    return websites.filter((website) => {
      const words = extractWords([
        website.title || '',
        website.description || '',
        website.category || '',
        website.primary_purpose || '',
      ].join(' '));
      return words.some((w) => w.startsWith(trimmedQuery));
    });
  }

  return websites.filter((website) => {
    const searchable = [
      website.title || '',
      website.description || '',
      website.category || '',
      website.url || '',
      flattenProfileArrays(website),
    ]
      .join(' ')
      .toLowerCase();

    if (searchable.includes(trimmedQuery)) return true;

    const words = searchable.split(/[\s\-_/.]+/);
    if (words.some((word) => word.startsWith(trimmedQuery))) return true;

    if (trimmedQuery.length <= 4) {
      const acronym = generateAcronym(website.title || '');
      if (acronym.startsWith(trimmedQuery)) return true;
    }

    return false;
  });
}

export { levenshteinDistance, stringSimilarity, isFuzzyMatch, phoneticHash, stemWord, generateAcronym };
