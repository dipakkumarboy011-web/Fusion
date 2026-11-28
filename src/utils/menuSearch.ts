import type { Dish, FoodCategory } from '../types/fusion.ts';

// Deterministic Devanagari (Hindi) to Latin transliteration map
const DEVANAGARI_INDEPENDENT_VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  ऑ: 'o',
  ॲ: 'a',
};

const DEVANAGARI_MATRAS: Record<string, string> = {
  'ा': 'a',
  'ि': 'i',
  'ी': 'i',
  'ु': 'u',
  'ू': 'u',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  'ॅ': 'a',
};

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'n',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'n',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'f',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  ळ: 'l',
};

const NUKTA_CONSONANTS: Record<string, string> = {
  क: 'q',
  ख: 'kh',
  ग: 'g',
  ज: 'z',
  ड: 'r',
  ढ: 'rh',
  फ: 'f',
};

const HALANT = '्';
const NUKTA = '़';
const ANUSVARA_CHARS = new Set(['ं', 'ँ']);

/**
 * Transliterates Hindi Devanagari input (e.g. "बीआरनी", "बिरयानी", "चिकन", "पनीर", "पिज़्ज़ा")
 * into clean Latin characters while leaving English/Hinglish text intact.
 */
export function transliterateDevanagariToLatin(input: string): string {
  if (!input) return '';
  if (!/[\u0900-\u097F]/.test(input)) return input;

  let out = '';
  const chars = Array.from(input);

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (DEVANAGARI_INDEPENDENT_VOWELS[ch]) {
      out += DEVANAGARI_INDEPENDENT_VOWELS[ch];
      continue;
    }

    if (DEVANAGARI_CONSONANTS[ch]) {
      let base = DEVANAGARI_CONSONANTS[ch];
      let j = i + 1;

      if (chars[j] === NUKTA) {
        if (NUKTA_CONSONANTS[ch]) {
          base = NUKTA_CONSONANTS[ch];
        }
        j++;
      }

      if (chars[j] === HALANT) {
        out += base;
        i = j;
        continue;
      }

      if (chars[j] && DEVANAGARI_MATRAS[chars[j]]) {
        out += base + DEVANAGARI_MATRAS[chars[j]];
        i = j;
        continue;
      }

      // Add inherent 'a' only if followed by another Devanagari consonant/matra (avoids trailing schwa)
      const hasFollowingDevanagari =
        chars[j] &&
        (Boolean(DEVANAGARI_CONSONANTS[chars[j]]) ||
          Boolean(DEVANAGARI_INDEPENDENT_VOWELS[chars[j]]) ||
          ANUSVARA_CHARS.has(chars[j]));
      out += hasFollowingDevanagari ? `${base}a` : base;
      i = j - 1;
      continue;
    }

    if (ANUSVARA_CHARS.has(ch)) {
      out += 'n';
      continue;
    }

    if (ch === HALANT || ch === NUKTA) {
      continue;
    }

    if (DEVANAGARI_MATRAS[ch]) {
      out += DEVANAGARI_MATRAS[ch];
      continue;
    }

    // Preserve spaces, ASCII letters, and digits
    if (next !== undefined || ch) {
      out += ch;
    }
  }

  return out;
}

/**
 * Normalizes text into clean lowercase space-separated ASCII tokens.
 */
export function normalizeSearchText(raw: string): string {
  const latin = transliterateDevanagariToLatin(raw || '');
  return latin
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Converts a word to an Indian-English phonetic representation so
 * common spelling variations ("panir"/"paneer", "chiken"/"chicken", "pijja"/"pizza",
 * "chomin"/"chowmein", "biriyani"/"biryani", "pakora"/"pakoda", "matan"/"mutton") converge.
 */
export function toPhoneticCode(word: string): string {
  if (!word) return '';
  let s = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!s) return '';

  s = s
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/q/g, 'k')
    .replace(/chh/g, 'ch')
    .replace(/sh/g, 's')
    .replace(/zh/g, 'j')
    .replace(/z/g, 'j')
    .replace(/w/g, 'v')
    .replace(/bh/g, 'b')
    .replace(/dh/g, 'd')
    .replace(/gh/g, 'g')
    .replace(/jh/g, 'j')
    .replace(/kh/g, 'k')
    .replace(/th/g, 't')
    .replace(/c(?!h)/g, 'k')
    .replace(/ee|ii|iy|ey|y/g, 'i')
    .replace(/oo|uu|ou/g, 'u')
    .replace(/au|aw|ow|aa/g, 'a')
    .replace(/ae|ai|ei/g, 'e')
    // Indian 'd' / 'r' flap interchange (pakoda/pakora, kadhai/karahi)
    .replace(/(.)\1+/g, '$1');

  return s;
}

/**
 * Extracts a vowel-stripped consonant skeleton so heavily misspelled words like
 * "brni", "biarni", "बीआरनी", "birani", "briyani" all collapse to "brn" (matching "biryani" -> "brn").
 */
export function toConsonantSkeleton(word: string): string {
  const phonetic = toPhoneticCode(word);
  if (!phonetic) return '';
  // Keep digits and consonants (treating flap d/r carefully only via edit distance, not merging blindly)
  const stripped = phonetic.replace(/[aeiou]/g, '').replace(/(.)\1+/g, '$1');
  return stripped || phonetic;
}

/**
 * Optimal String Alignment (Damerau-Levenshtein) distance supporting
 * insertions, deletions, substitutions, and adjacent transpositions ("briyani" <-> "biryani" = 1).
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (a === b) return 0;

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(
        dp[i - 1][j] + 1, // deletion
        dp[i][j - 1] + 1, // insertion
        dp[i - 1][j - 1] + cost // substitution
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        best = Math.min(best, dp[i - 2][j - 2] + cost); // transposition
      }
      dp[i][j] = best;
    }
  }

  return dp[m][n];
}

/**
 * Checks whether all characters of `needle` appear in order inside `haystack`,
 * returning a tight compactness score in [0, 1] or 0 if not a subsequence.
 */
function orderedSubsequenceRatio(needle: string, haystack: string): number {
  if (!needle || !haystack || needle.length > haystack.length) return 0;
  let ni = 0;
  let firstMatch = -1;
  let lastMatch = -1;

  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) {
      if (firstMatch === -1) firstMatch = hi;
      lastMatch = hi;
      ni++;
    }
  }

  if (ni !== needle.length) return 0;
  const span = Math.max(1, lastMatch - firstMatch + 1);
  const density = needle.length / span;
  const coverage = needle.length / haystack.length;
  return density * 0.55 + coverage * 0.45;
}

/**
 * Bigram Dice similarity in [0, 1] for partial/noisy token comparison.
 */
function bigramSimilarity(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return 0;
  const mapA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    mapA.set(bg, (mapA.get(bg) || 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = mapA.get(bg) || 0;
    if (count > 0) {
      matches++;
      mapA.set(bg, count - 1);
    }
  }
  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

/**
 * Scores how closely a single query token matches a single target word.
 * Returns 0 if unrelated, up to 100 for exact match.
 */
function scoreTokenAgainstWord(queryToken: string, targetWord: string): number {
  if (!queryToken || !targetWord) return 0;

  // 1. Exact & Prefix raw matches
  if (targetWord === queryToken) return 100;
  if (targetWord.startsWith(queryToken) && queryToken.length >= 2) {
    return 86 + Math.min(12, (queryToken.length / targetWord.length) * 12);
  }
  if (queryToken.length >= 3 && targetWord.includes(queryToken)) {
    return 78;
  }

  // 2. Phonetic exact & prefix matches (e.g. "panir" === "paneer", "chiken" === "chicken", "pijja" === "pizza")
  const qPh = toPhoneticCode(queryToken);
  const tPh = toPhoneticCode(targetWord);

  if (qPh && tPh) {
    if (qPh === tPh) return 94;
    if (tPh.startsWith(qPh) && qPh.length >= 2) {
      return 82 + Math.min(10, (qPh.length / tPh.length) * 10);
    }
    if (qPh.length >= 3 && tPh.includes(qPh)) {
      return 74;
    }

    // Flap d/r equivalence ("pakora" <-> "pakoda", "karahi" <-> "kadhai")
    const qFlap = qPh.replace(/r/g, 'd');
    const tFlap = tPh.replace(/r/g, 'd');
    if (qFlap === tFlap && qFlap.length >= 3) return 91;
  }

  // 3. Consonant skeleton matching ("brni" / "बीआरनी" / "biarni" -> "brn" === "biryani" -> "brn")
  const qSkel = toConsonantSkeleton(queryToken);
  const tSkel = toConsonantSkeleton(targetWord);
  if (qSkel.length >= 3 && tSkel.length >= 3) {
    if (qSkel === tSkel) {
      // Exact consonant skeleton match — very strong signal for typo/phonetic Indian food spelling!
      return 88;
    }
    if (tSkel.startsWith(qSkel) && qSkel.length >= 3) {
      return 76;
    }
    const skelDist = damerauLevenshtein(qSkel, tSkel);
    if (skelDist === 1 && Math.max(qSkel.length, tSkel.length) >= 4) {
      // e.g. "pakora" (pkr) vs "pakoda" (pkd) or "manchuriyan" vs "manchurian"
      return 74;
    }
  }

  // 4. Damerau-Levenshtein edit distance on phonetic strings
  const maxLen = Math.max(qPh.length, tPh.length);
  if (qPh.length >= 3 && tPh.length >= 3) {
    const dist = damerauLevenshtein(qPh, tPh);
    const similarity = 1 - dist / maxLen;
    if (dist === 1 && maxLen >= 4) {
      return Math.round(74 + similarity * 14); // 84-87
    }
    if (dist === 2 && maxLen >= 5 && similarity >= 0.58) {
      return Math.round(58 + similarity * 22); // 70-75
    }
    if (dist === 3 && maxLen >= 8 && similarity >= 0.62) {
      return Math.round(54 + similarity * 18);
    }
  }

  // 5. Ordered subsequence match for missing vowels/letters (e.g. "brni" in "biryani", "chkn" in "chicken")
  if (qPh.length >= 3 && tPh.length >= 4) {
    const subRatio = orderedSubsequenceRatio(qPh, tPh);
    if (subRatio >= 0.56) {
      return Math.round(52 + subRatio * 24);
    }
  }

  // 6. Bigram Dice similarity fallback for longer messy spellings
  if (qPh.length >= 4 && tPh.length >= 4) {
    const dice = bigramSimilarity(qPh, tPh);
    if (dice >= 0.55) {
      return Math.round(45 + dice * 28);
    }
  }

  return 0;
}

export interface DishSearchResult {
  dish: Dish;
  score: number;
  isExactMatch: boolean;
  matchedTerms: string[];
}

export interface MenuSearchOutput {
  results: DishSearchResult[];
  normalizedQuery: string;
  didYouMean: string | null;
  keywordSuggestions: string[];
}

/**
 * YouTube-style typo-tolerant, phonetic & Hindi-Devanagari aware menu search engine.
 * Always ranks closest matches at the top, even for heavily misspelled words like
 * "बीआरनी", "brni", "birni", "briyani", "chiken", "panir", "chomin", "pijja", etc.
 */
export function searchMenuDishes(
  query: string,
  dishes: Dish[],
  categories: FoodCategory[]
): MenuSearchOutput {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) {
    return {
      results: dishes.map((dish) => ({
        dish,
        score: 0,
        isExactMatch: true,
        matchedTerms: [],
      })),
      normalizedQuery: '',
      didYouMean: null,
      keywordSuggestions: [],
    };
  }

  const queryTokens = normalizedQuery.split(' ').filter(Boolean);
  const categoryNameById = new Map<string, string>();
  const vocabulary = new Map<string, string>(); // lowercase -> display casing

  for (const cat of categories) {
    categoryNameById.set(cat.id, cat.name);
    for (const rawWord of cat.name.split(/[^A-Za-z0-9]+/)) {
      if (rawWord.length >= 3) {
        const lower = rawWord.toLowerCase();
        if (!vocabulary.has(lower)) vocabulary.set(lower, rawWord);
      }
    }
  }

  for (const dish of dishes) {
    const combinedLabels = [dish.name, ...(dish.searchAliases || [])].join(' ');
    for (const rawWord of combinedLabels.split(/[^A-Za-z0-9]+/)) {
      if (rawWord.length >= 3 && !/^\d+$/.test(rawWord)) {
        const lower = rawWord.toLowerCase();
        if (!vocabulary.has(lower)) vocabulary.set(lower, rawWord);
      }
    }
  }

  // Compute YouTube-style corrected keyword per token (e.g. "brni" -> "Biryani", "chiken brni" -> "Chicken Biryani")
  let hadCorrection = false;
  const correctedTokens: string[] = [];

  for (const qTok of queryTokens) {
    if (vocabulary.has(qTok)) {
      correctedTokens.push(vocabulary.get(qTok)!);
      continue;
    }

    let bestWord = '';
    let bestWordScore = 0;
    for (const [vocabLower, vocabDisplay] of vocabulary.entries()) {
      const s = scoreTokenAgainstWord(qTok, vocabLower);
      if (s > bestWordScore) {
        bestWordScore = s;
        bestWord = vocabDisplay;
      }
    }

    if (bestWord && bestWordScore >= 64) {
      correctedTokens.push(bestWord);
      if (bestWord.toLowerCase() !== qTok) {
        hadCorrection = true;
      }
    } else {
      correctedTokens.push(qTok);
    }
  }

  const didYouMeanCandidate = correctedTokens.join(' ');
  const didYouMean =
    hadCorrection &&
    didYouMeanCandidate.toLowerCase() !== normalizedQuery.toLowerCase()
      ? didYouMeanCandidate
      : null;

  // Score every dish against the query
  const scored: DishSearchResult[] = [];

  for (const dish of dishes) {
    const normDishName = normalizeSearchText(dish.name);
    const normAliases = (dish.searchAliases || [])
      .map((a) => normalizeSearchText(a))
      .filter(Boolean);
    const catName = categoryNameById.get(dish.categoryId) || '';
    const normCatName = normalizeSearchText(catName);

    const dishWords = Array.from(
      new Set(
        [normDishName, ...normAliases]
          .join(' ')
          .split(' ')
          .filter(Boolean)
      )
    );
    const catWords = normCatName.split(' ').filter(Boolean);

    // Direct full-phrase boost
    let phraseBoost = 0;
    let isExactMatch = false;

    if (normDishName === normalizedQuery || normAliases.some((a) => a === normalizedQuery)) {
      phraseBoost = 400;
      isExactMatch = true;
    } else if (
      normDishName.startsWith(normalizedQuery) ||
      normAliases.some((a) => a.startsWith(normalizedQuery))
    ) {
      phraseBoost = 240;
      isExactMatch = true;
    } else if (
      normDishName.includes(normalizedQuery) ||
      normAliases.some((a) => a.includes(normalizedQuery))
    ) {
      phraseBoost = 160;
      isExactMatch = true;
    } else if (
      didYouMean &&
      normDishName.includes(didYouMean.toLowerCase())
    ) {
      phraseBoost = 135;
    } else if (normCatName.includes(normalizedQuery)) {
      phraseBoost = 80;
      isExactMatch = true;
    }

    // Score each query token against dish name words (primary) and category words (secondary)
    let tokenSum = 0;
    let matchedTokenCount = 0;
    const matchedTerms: string[] = [];

    for (const qTok of queryTokens) {
      let bestDishWordScore = 0;
      let bestMatchedWord = '';

      for (const dw of dishWords) {
        const s = scoreTokenAgainstWord(qTok, dw);
        if (s > bestDishWordScore) {
          bestDishWordScore = s;
          bestMatchedWord = dw;
        }
      }

      let bestCatWordScore = 0;
      for (const cw of catWords) {
        const s = scoreTokenAgainstWord(qTok, cw);
        if (s > bestCatWordScore) {
          bestCatWordScore = s;
        }
      }

      // Dish name match carries full weight; category match carries 0.72x weight
      const tokenBest = Math.max(
        bestDishWordScore,
        Math.round(bestCatWordScore * 0.72)
      );

      if (tokenBest >= 58) {
        matchedTokenCount++;
        tokenSum += tokenBest;
        if (bestMatchedWord && !matchedTerms.includes(bestMatchedWord)) {
          matchedTerms.push(bestMatchedWord);
        }
      }
    }

    // Also allow full concatenated fuzzy check for missing spaces (e.g. "chickenbiryani" or "pavbhaji")
    let compactBonus = 0;
    if (queryTokens.length === 1 && queryTokens[0].length >= 5) {
      const compactDish = normDishName.replace(/\s+/g, '');
      const compactScore = scoreTokenAgainstWord(queryTokens[0], compactDish);
      if (compactScore >= 68) {
        compactBonus = compactScore;
      }
    }

    // Minimum match criteria:
    // Single-token query must match the token (>= 58) or phrase/compact match.
    // Multi-token query must match at least 50% of tokens (preferring all tokens matched).
    const allTokensMatched = matchedTokenCount === queryTokens.length;
    const minRequiredMatches =
      queryTokens.length === 1 ? 1 : Math.ceil(queryTokens.length * 0.5);

    if (
      matchedTokenCount < minRequiredMatches &&
      phraseBoost === 0 &&
      compactBonus === 0
    ) {
      continue;
    }

    const avgTokenScore =
      queryTokens.length > 0 ? tokenSum / queryTokens.length : 0;
    const coverageMultiplier = allTokensMatched ? 1.25 : 0.78;
    const bestSellerTiebreaker = dish.isBestSeller ? 12 : 0;

    const totalScore = Math.round(
      phraseBoost +
        avgTokenScore * coverageMultiplier +
        compactBonus +
        bestSellerTiebreaker
    );

    if (totalScore >= 60) {
      scored.push({
        dish,
        score: totalScore,
        isExactMatch,
        matchedTerms,
      });
    }
  }

  // Sort strictly by relevance score descending, then Best Sellers, then dish name length
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aBest = a.dish.bestSellerRank ?? 999;
    const bBest = b.dish.bestSellerRank ?? 999;
    if (aBest !== bBest) return aBest - bBest;
    return a.dish.name.length - b.dish.name.length;
  });

  // Build clean YouTube-style keyword suggestions (corrected phrase + top matching dish names/categories)
  const keywordSuggestions: string[] = [];
  const seenLower = new Set<string>();
  const pushSuggestion = (label: string) => {
    const clean = label.trim();
    const key = clean.toLowerCase();
    if (clean && !seenLower.has(key)) {
      seenLower.add(key);
      keywordSuggestions.push(clean);
    }
  };

  if (didYouMean) {
    pushSuggestion(didYouMean);
  }
  for (const item of scored.slice(0, 6)) {
    pushSuggestion(item.dish.name);
  }

  return {
    results: scored,
    normalizedQuery,
    didYouMean,
    keywordSuggestions: keywordSuggestions.slice(0, 6),
  };
}
