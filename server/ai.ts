import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import {
  PROBLEM_CATEGORIES,
  type AiCategorySuggestion,
  type DuplicateCandidate,
  type Problem,
  type ProblemCategory,
} from '../src/shared/types.ts';
import {serverConfig} from './config.ts';
import {haversineDistanceMeters, isValidCategory} from './validation.ts';

let aiClient: GoogleGenAI | null = null;

export const DUPLICATE_RADIUS_METERS = 120;
const MIN_DUPLICATE_SCORE = 0.35;
const BORDERLINE_LOW = 0.32;
const BORDERLINE_HIGH = 0.58;
const AI_TIMEOUT_MS = 4500;

export function getGeminiClient(): GoogleGenAI | null {
  if (!serverConfig.geminiApiKey) {
    return null;
  }

  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: serverConfig.geminiApiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  return aiClient;
}

// Lightweight keyword rules for Stage 1 fast categorization without LLM latency
const CATEGORY_KEYWORDS: Record<Exclude<ProblemCategory, 'Другое'>, string[]> = {
  'Освещение': [
    'фонар',
    'освещ',
    'свет',
    'ламп',
    'прожектор',
    'темно',
    'темнот',
    'светильник',
    'горит',
    'погас',
    'lamp',
    'light',
  ],
  'Чистота / мусор': [
    'мусор',
    'урн',
    'контейнер',
    'свалк',
    'гряз',
    'уборк',
    'бутылк',
    'отход',
    'переполн',
    'запах',
    'trash',
    'garbage',
    'clean',
  ],
  'Инфраструктура': [
    'плитк',
    'брусчат',
    'дорожк',
    'тротуар',
    'ступен',
    'лестниц',
    'перил',
    'поруч',
    'асфальт',
    'яма',
    'покрыт',
    'скамейк',
    'двер',
    'лавоч',
    'бордюр',
    'рампа',
    'пандус',
    'pavement',
    'stairs',
  ],
  'Безопасность общественной среды': [
    'безопас',
    'опасн',
    'скользк',
    'гололед',
    'лёд',
    'лед',
    'оголен',
    'провод',
    'люк',
    'камер',
    'охран',
    'сломан замок',
    'угроз',
    'травм',
    'safety',
    'hazard',
    'slippery',
  ],
};

export function heuristicCategorize(
  title: string,
  description: string,
): {category: ProblemCategory; confidence: 'high' | 'medium' | 'low'} {
  const normalized = `${title} ${description}`.toLowerCase();
  const scores: Array<{category: Exclude<ProblemCategory, 'Другое'>; hits: number}> = [];

  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS) as Array<
    [Exclude<ProblemCategory, 'Другое'>, string[]]
  >) {
    let hits = 0;
    for (const kw of keywords) {
      if (normalized.includes(kw)) {
        hits += 1;
      }
    }
    if (hits > 0) {
      scores.push({category, hits});
    }
  }

  if (scores.length === 0) {
    return {category: 'Другое', confidence: 'low'};
  }

  scores.sort((a, b) => b.hits - a.hits);
  const top = scores[0];
  const second = scores[1];

  // Unambiguous single-category hit with >= 2 keywords -> high confidence without LLM call
  if (top.hits >= 2 && (!second || top.hits > second.hits)) {
    return {category: top.category, confidence: 'high'};
  }

  if (top.hits === 1 && !second) {
    return {category: top.category, confidence: 'medium'};
  }

  return {category: 'Другое', confidence: 'low'};
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('AI request timed out')), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export interface AiCategorizeOptions {
  disableRemoteAi?: boolean;
}

export async function suggestCategory(
  title: string,
  description: string,
  options: AiCategorizeOptions = {},
): Promise<AiCategorySuggestion> {
  const heuristic = heuristicCategorize(title, description);

  // Stage 1: Skip LLM call when lightweight keyword check is already unambiguous
  if (heuristic.confidence === 'high') {
    return {
      suggestedCategory: heuristic.category,
      confidence: 'high',
      source: 'heuristic',
      aiAvailable: Boolean(serverConfig.geminiApiKey),
    };
  }

  const client = options.disableRemoteAi ? null : getGeminiClient();
  if (!client) {
    return {
      suggestedCategory:
        heuristic.confidence === 'medium' ? heuristic.category : 'Другое',
      confidence: heuristic.confidence,
      source: heuristic.confidence === 'medium' ? 'heuristic' : 'fallback',
      aiAvailable: false,
      note:
        heuristic.confidence === 'low'
          ? 'Недостаточно ключевых слов для уверенной подсказки; выберите категорию вручную.'
          : undefined,
    };
  }

  // Stage 2: Call Gemini only for ambiguous / non-keyword wording
  try {
    const response = await withTimeout(
      client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Заголовок обращения: "${title}"\nОписание: "${description}"`,
        config: {
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          systemInstruction:
            'Ты вспомогательный классификатор обращений университетского кампуса QAMQOR AI. ' +
            'Выбери ОДНУ категорию строго из списка: ' +
            PROBLEM_CATEGORIES.join(', ') +
            '. Не придумывай факты, которых нет в тексте. ' +
            'Если информации недостаточно или текст неясен, верни категорию "Другое" и confidence "low".',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              category: {
                type: Type.STRING,
                enum: [...PROBLEM_CATEGORIES],
              },
              confidence: {
                type: Type.STRING,
                enum: ['high', 'medium', 'low'],
              },
              reason: {
                type: Type.STRING,
              },
            },
            required: ['category', 'confidence', 'reason'],
          },
        },
      }),
      AI_TIMEOUT_MS,
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      category?: string;
      confidence?: 'high' | 'medium' | 'low';
      reason?: string;
    };

    const confidence =
      parsed.confidence === 'high' ||
      parsed.confidence === 'medium' ||
      parsed.confidence === 'low'
        ? parsed.confidence
        : 'low';

    // Enforce low-confidence fallback to "Другое"
    const rawCat = parsed.category;
    const finalCategory: ProblemCategory =
      confidence === 'low' || !isValidCategory(rawCat) ? 'Другое' : rawCat;

    return {
      suggestedCategory: finalCategory,
      confidence,
      source: 'gemini',
      aiAvailable: true,
      note: parsed.reason,
    };
  } catch {
    return {
      suggestedCategory:
        heuristic.confidence === 'medium' ? heuristic.category : 'Другое',
      confidence: heuristic.confidence,
      source: 'fallback',
      aiAvailable: false,
      note: 'AI-сервис временно недоступен; применена базовая эвристика.',
    };
  }
}

// --- Hybrid Text & Geo Duplicate Detection ---

const STOPWORDS = new Set([
  'на',
  'по',
  'в',
  'во',
  'у',
  'около',
  'возле',
  'рядом',
  'перед',
  'под',
  'над',
  'из',
  'за',
  'к',
  'от',
  'до',
  'и',
  'или',
  'не',
  'что',
  'это',
  'как',
  'при',
  'the',
  'and',
  'near',
  'at',
]);

// Canonical concept groups so different wordings of the same physical issue match
const CONCEPT_GROUPS: Array<[string, string[]]> = [
  ['CONCEPT_LIGHT', ['фонар', 'светильник', 'ламп', 'прожектор', 'освещ', 'темно', 'свет']],
  ['CONCEPT_PAVEMENT', ['плитк', 'брусчат', 'тротуар', 'дорожк', 'асфальт', 'покрыт', 'яма']],
  ['CONCEPT_STAIRS', ['ступен', 'лестниц', 'перил', 'поруч', 'пандус']],
  ['CONCEPT_TRASH', ['мусор', 'урн', 'контейнер', 'свалк', 'гряз', 'бак', 'отход']],
  ['CONCEPT_ICE', ['скользк', 'лед', 'лёд', 'гололед', 'налед']],
  ['CONCEPT_BENCH', ['скамейк', 'лавоч']],
  ['CONCEPT_DOOR', ['двер', 'вход', 'замок', 'ручк']],
  ['CONCEPT_LIBRARY', ['библиотек', 'читальн']],
  ['CONCEPT_DORM', ['общежит', 'общаг']],
  ['CONCEPT_ENTRANCE', ['вход', 'крыльц', 'выход']],
  ['CONCEPT_BROKEN', ['слома', 'поврежд', 'неисправ', 'не работ', 'погас', 'отключ', 'просел', 'тресну']],
];

function extractNormalizedTokens(text: string): Set<string> {
  const lower = text.toLowerCase().replace(/[^a-zа-яёәіңғүұқөһ0-9\s]/gi, ' ');
  const rawWords = lower
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));

  const tokens = new Set<string>();

  for (const word of rawWords) {
    // 5-char stem catches Russian/Kazakh case endings cleanly
    tokens.add(word.length > 5 ? word.slice(0, 5) : word);
  }

  for (const [concept, stems] of CONCEPT_GROUPS) {
    if (stems.some((stem) => lower.includes(stem))) {
      tokens.add(concept);
    }
  }

  return tokens;
}

function buildTrigrams(text: string): Set<string> {
  const clean = text
    .toLowerCase()
    .replace(/[^a-zа-яёәіңғүұқөһ0-9]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const grams = new Set<string>();
  if (clean.length < 3) {
    if (clean.length > 0) grams.add(clean);
    return grams;
  }
  for (let i = 0; i <= clean.length - 3; i++) {
    grams.add(clean.slice(i, i + 3));
  }
  return grams;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) {
    return 0;
  }
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) {
      intersection += 1;
    }
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface DuplicateSearchInput {
  title: string;
  description: string;
  category?: ProblemCategory;
  latitude: number;
  longitude: number;
  excludeProblemId?: string;
  dismissedIds?: Set<string>;
}

async function verifyBorderlineDuplicateWithGemini(
  input: DuplicateSearchInput,
  candidate: Problem,
): Promise<{isMatch: boolean; reason?: string} | null> {
  const client = getGeminiClient();
  if (!client) {
    return null;
  }

  try {
    const response = await withTimeout(
      client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents:
          `Новое сообщение:\nЗаголовок: "${input.title}"\nОписание: "${input.description}"\n\n` +
          `Существующая проблема рядом:\nЗаголовок: "${candidate.title}"\nОписание: "${candidate.description}"`,
        config: {
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          systemInstruction:
            'Определи, описывают ли эти два сообщения одну и ту же физическую проблему в одном месте кампуса. ' +
            'Если это разные объекты (например, скамейка и фонарь), отвечай false.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isSameProblem: {type: Type.BOOLEAN},
              reason: {type: Type.STRING},
            },
            required: ['isSameProblem', 'reason'],
          },
        },
      }),
      AI_TIMEOUT_MS,
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      isSameProblem?: boolean;
      reason?: string;
    };
    if (typeof parsed.isSameProblem === 'boolean') {
      return {isMatch: parsed.isSameProblem, reason: parsed.reason};
    }
    return null;
  } catch {
    return null;
  }
}

export async function findPotentialDuplicates(
  input: DuplicateSearchInput,
  existingProblems: Problem[],
  options: {disableRemoteAi?: boolean; maxResults?: number} = {},
): Promise<DuplicateCandidate[]> {
  const inputText = `${input.title} ${input.description}`.trim();
  if (inputText.length < 4) {
    return [];
  }

  const inputTokens = extractNormalizedTokens(inputText);
  const inputTrigrams = buildTrigrams(inputText);

  const prelim: Array<{
    problem: Problem;
    distanceMeters: number;
    textScore: number;
    combinedScore: number;
    categoryMatches: boolean;
  }> = [];

  for (const candidate of existingProblems) {
    if (candidate.id === input.excludeProblemId) continue;
    if (
      candidate.is_hidden ||
      candidate.merged_into_id ||
      candidate.status === 'Отклонено' ||
      candidate.status === 'Решено'
    ) {
      continue;
    }
    if (input.dismissedIds?.has(candidate.id)) continue;

    const distanceMeters = Math.round(
      haversineDistanceMeters(
        input.latitude,
        input.longitude,
        candidate.latitude,
        candidate.longitude,
      ),
    );

    // Geo filter first: identical text far away (> 120m) is NOT a duplicate
    if (distanceMeters > DUPLICATE_RADIUS_METERS) {
      continue;
    }

    const candidateText = `${candidate.title} ${candidate.description}`;
    const tokenSim = jaccardSimilarity(inputTokens, extractNormalizedTokens(candidateText));
    const trigramSim = jaccardSimilarity(inputTrigrams, buildTrigrams(candidateText));
    const textScore = 0.65 * tokenSim + 0.35 * trigramSim;

    // Require minimum lexical/conceptual overlap so nearby unrelated problems don't match
    if (textScore < 0.14) {
      continue;
    }

    const geoScore = Math.max(0, 1 - distanceMeters / DUPLICATE_RADIUS_METERS);
    const hasSpecificCategory =
      Boolean(input.category) &&
      input.category !== 'Другое' &&
      candidate.category !== 'Другое';
    const categoryMatches = Boolean(input.category && input.category === candidate.category);

    let categoryAdjustment = 0;
    if (hasSpecificCategory) {
      categoryAdjustment = categoryMatches ? 0.16 : -0.22;
    }

    const combinedScore = Math.max(
      0,
      Math.min(1, 0.62 * textScore + 0.38 * geoScore + categoryAdjustment),
    );

    if (combinedScore >= BORDERLINE_LOW) {
      prelim.push({
        problem: candidate,
        distanceMeters,
        textScore,
        combinedScore,
        categoryMatches,
      });
    }
  }

  prelim.sort((a, b) => b.combinedScore - a.combinedScore);
  const topCandidates = prelim.slice(0, options.maxResults ?? 3);

  const verified: DuplicateCandidate[] = [];

  for (const item of topCandidates) {
    let finalScore = item.combinedScore;
    let reason = `Рядом (${item.distanceMeters} м) и схожее описание`;
    if (item.categoryMatches) {
      reason = `Совпадает категория и близкая точка (${item.distanceMeters} м)`;
    }

    // Only invoke Gemini on borderline cases when available & enabled
    if (
      !options.disableRemoteAi &&
      item.combinedScore >= BORDERLINE_LOW &&
      item.combinedScore < BORDERLINE_HIGH
    ) {
      const llmCheck = await verifyBorderlineDuplicateWithGemini(input, item.problem);
      if (llmCheck) {
        if (!llmCheck.isMatch) {
          continue;
        }
        finalScore = Math.max(finalScore, 0.62);
        if (llmCheck.reason) {
          reason = llmCheck.reason;
        }
      }
    }

    if (finalScore >= MIN_DUPLICATE_SCORE) {
      verified.push({
        problem: item.problem,
        distanceMeters: item.distanceMeters,
        score: Number(finalScore.toFixed(2)),
        reason,
      });
    }
  }

  return verified;
}
