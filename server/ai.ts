import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import {
  ALLOWED_STATUS_TRANSITIONS,
  PROBLEM_CATEGORIES,
  type AiCampusInsightItem,
  type AiCampusInsightsResponse,
  type AiCategorySuggestion,
  type AiImageAnalysis,
  type AiModeratorAssistResponse,
  type AiSmartAnalysis,
  type DuplicateCandidate,
  type InsightsCategoryItem,
  type InsightsHotspot,
  type InsightsOverview,
  type InsightsPeriod,
  type InsightsStatusItem,
  type PriorityLevel,
  type Problem,
  type ProblemCategory,
  type ProblemReport,
  type ProblemStatus,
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
    'dark',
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
    'bin',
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
    'bench',
    'door',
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
    'ток',
    'искр',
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

// --- AI Priority Analysis (grounded & explainable) ---

const HIGH_URGENCY_KEYWORDS = [
  'оголен',
  'провод',
  'ток',
  'искр',
  'люк',
  'открытый люк',
  'гололед',
  'наледь',
  'скользк',
  'травм',
  'угроз',
  'обвал',
  'провал',
  'опасн',
  'пожар',
  'дым',
  'замок сломан',
  'нет света на всем',
  'hazard',
  'electric',
  'exposed wire',
  'slippery',
];

const MEDIUM_IMPACT_KEYWORDS = [
  'темно',
  'фонар',
  'светильник',
  'ламп',
  'плитк',
  'ступен',
  'лестниц',
  'перил',
  'пандус',
  'вход',
  'общежит',
  'библиотек',
  'корпус',
  'переполн',
  'яма',
  'dark',
  'stairs',
  'entrance',
];

const HIGH_TRAFFIC_LANDMARKS = [
  'главн',
  'вход',
  'крыльц',
  'библиотек',
  'общежит',
  'столов',
  'остановк',
  'алле',
  'корпус',
  'лестниц',
  'entrance',
  'library',
  'dorm',
];

export function analyzePriority(input: {
  title: string;
  description: string;
  category: ProblemCategory;
  reportCount?: number;
}): {level: PriorityLevel; reasons: string[]} {
  const text = `${input.title} ${input.description}`.toLowerCase();
  const reportCount = input.reportCount ?? 1;
  const reasons: string[] = [];
  let score = 0;

  const hasHighHazard = HIGH_URGENCY_KEYWORDS.some((kw) => text.includes(kw));
  const hasMediumImpact = MEDIUM_IMPACT_KEYWORDS.some((kw) => text.includes(kw));
  const hasHighTraffic = HIGH_TRAFFIC_LANDMARKS.some((kw) => text.includes(kw));

  if (input.category === 'Безопасность общественной среды' || hasHighHazard) {
    score += 2;
    reasons.push('Затрагивает безопасность передвижения или потенциальный риск травмы.');
  }

  if (input.category === 'Освещение' && (text.includes('темн') || text.includes('вечер') || text.includes('ноч'))) {
    score += 1;
    reasons.push('Снижена видимость в тёмное время суток.');
  }

  if (hasHighTraffic) {
    score += 1;
    reasons.push('Расположено в зоне регулярного студенческого потока или у ключевого входа.');
  } else if (hasMediumImpact) {
    score += 1;
    reasons.push('Влияет на повседневное пользование инфраструктурой кампуса.');
  }

  if (reportCount >= 3) {
    score += 2;
    reasons.push(`Несколько пользователей (${reportCount}) подтвердили аналогичную проблему.`);
  } else if (reportCount === 2) {
    score += 1;
    reasons.push('Имеется повторное подтверждение проблемы.');
  }

  if (reasons.length === 0) {
    reasons.push('Локальное обращение без признаков срочной угрозы; требует плановой проверки.');
  }

  let level: PriorityLevel = 'low';
  if (score >= 3 || (hasHighHazard && input.category === 'Безопасность общественной среды')) {
    level = 'high';
  } else if (score >= 1 || input.category !== 'Другое') {
    level = 'medium';
  }

  return {
    level,
    reasons: reasons.slice(0, 3),
  };
}

// --- AI Smart Title & Description Synthesis ---

const TIME_FILLER_REGEX =
  /(?:^|\s)(?:уже\s+несколько\s+дней|уже\s+\d+\s+(?:дня|дней|часа|часов|недел[ию])|несколько\s+дней|уже\s+давно|каждый\s+день|со\s+вчерашнего\s+дня|с\s+утра|по\s+вечерам|вчера|сегодня|постоянно|очень|сильно|просто|кстати)(?=\s|$|[.,!?;:])/gi;

const LOCATION_PHRASE_REGEX =
  /(?:^|\s)((?:возле|около|рядом\s+с|напротив|перед|у|вблизи|вдоль|near|by|in\s+front\s+of|at)\s+[a-zа-яёәіңғүұқөһ0-9«»"-]+(?:\s+(?:корпус[а-яё]*(?:\s+(?:[a-zа-яё]|\d{1,2}))?|вход[а-яё]*|библиотек[а-яё]*|общежити[а-яё]*(?:\s+\d{1,2})?|столов[а-яё]*|\d{1,2}))?)(?=\s|$|[.,!?;:])/i;

function capitalizeFirst(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function lowerFirst(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

export function synthesizeStructuredDescription(rawText: string): string {
  const normalized = rawText.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  const capitalized = capitalizeFirst(normalized);
  if (/[.!?]$/.test(capitalized)) {
    return capitalized;
  }
  return `${capitalized}.`;
}

export function synthesizeProblemTitle(
  rawText: string,
  category: ProblemCategory = 'Другое',
): string {
  const normalized = rawText.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return `Обращение: ${category}`;
  }

  // Extract first sentence/clause and strip temporal filler words BEFORE matching landmark phrase
  const rawClause = normalized.split(/[.!?\n]+/)[0]?.trim() || normalized;
  const cleanedClause = rawClause
    .replace(TIME_FILLER_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const locationMatch = cleanedClause.match(LOCATION_PHRASE_REGEX);
  const locationPhrase = locationMatch?.[1]?.trim() ?? '';

  let core = cleanedClause;
  if (locationPhrase) {
    core = core.replace(locationPhrase, ' ');
  }
  core = core
    .replace(/^[,;:\-–—\s]+|[,;:\-–—\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  let candidate = '';
  if (core.length >= 4 && locationPhrase) {
    candidate = `${capitalizeFirst(core)} ${lowerFirst(locationPhrase)}`;
  } else if (core.length >= 5) {
    candidate = capitalizeFirst(core);
  } else {
    candidate = capitalizeFirst(cleanedClause || rawClause);
  }

  candidate = candidate.replace(/[,;:\-–—\s.]+$/, '').trim();
  if (candidate.length > 90) {
    const cut = candidate.slice(0, 87);
    const lastSpace = cut.lastIndexOf(' ');
    candidate = `${(lastSpace > 30 ? cut.slice(0, lastSpace) : cut).trim()}...`;
  }

  if (candidate.length < 5) {
    return `Обращение: ${category}`.slice(0, 100);
  }

  return candidate;
}

export function prepareAiAutoReportFields(input: {
  title?: string;
  description: string;
  category?: ProblemCategory;
}): {title: string; description: string; category: ProblemCategory} {
  const cleanDescription = input.description.trim();
  const cleanTitle = (input.title ?? '').trim();

  const resolvedCategory: ProblemCategory = input.category
    ? input.category
    : heuristicCategorize(cleanTitle, cleanDescription).category;

  const resolvedTitle =
    cleanTitle.length > 0
      ? cleanTitle
      : cleanDescription.length >= 10
        ? synthesizeProblemTitle(cleanDescription, resolvedCategory)
        : '';

  return {
    title: resolvedTitle,
    description: cleanDescription,
    category: resolvedCategory,
  };
}

// --- AI Smart Report Assistant ---

function buildDeterministicSmartAnalysis(
  title: string,
  description: string,
  categorization: AiCategorySuggestion,
  hasCoords: boolean,
  similarProblems: DuplicateCandidate[],
): AiSmartAnalysis {
  const generatedTitle =
    title.trim().length >= 5
      ? title.trim()
      : synthesizeProblemTitle(description, categorization.suggestedCategory);
  const structuredDescription = synthesizeStructuredDescription(description || title);
  const combined = `${generatedTitle} ${description}`.trim();
  const lower = combined.toLowerCase();
  const priority = analyzePriority({
    title: generatedTitle,
    description,
    category: categorization.suggestedCategory,
    reportCount: similarProblems[0]?.problem.report_count
      ? similarProblems[0].problem.report_count + 1
      : 1,
  });

  const importantDetails: string[] = [];
  if (HIGH_TRAFFIC_LANDMARKS.some((kw) => lower.includes(kw))) {
    importantDetails.push('Упомянут ориентир или проходная зона кампуса');
  }
  if (lower.includes('вечер') || lower.includes('ноч') || lower.includes('утр') || lower.includes('дожд')) {
    importantDetails.push('Указаны условия или время проявления проблемы');
  }
  if (importantDetails.length === 0 && combined.length >= 25) {
    importantDetails.push(`Предварительная тематика: ${categorization.suggestedCategory}`);
  }

  const missingInformation: string[] = [];
  if (!HIGH_TRAFFIC_LANDMARKS.some((kw) => lower.includes(kw)) && description.length < 70) {
    missingInformation.push('Точный ориентир (корпус, вход, этаж или ближайший объект)');
  }
  if (!hasCoords) {
    missingInformation.push('Точка на карте кампуса');
  }
  if (description.trim().length < 25) {
    missingInformation.push('Краткое уточнение масштаба или характера неисправности');
  }

  const cleanSource = structuredDescription || description.trim() || generatedTitle;
  const summary =
    cleanSource.length > 130 ? `${cleanSource.slice(0, 127).trim()}...` : cleanSource;

  return {
    generatedTitle,
    structuredDescription,
    summary: summary || 'Заполнено краткое описание проблемы.',
    importantDetails,
    missingInformation,
    suggestedPriority: priority.level,
    priorityReasons: priority.reasons,
    clarificationTip:
      missingInformation.length > 0
        ? `Можно уточнить: ${missingInformation[0].toLowerCase()}.`
        : undefined,
    source: 'heuristic',
  };
}

export async function analyzeSmartReport(
  input: {
    title: string;
    description: string;
    category?: ProblemCategory;
    hasCoords: boolean;
  },
  categorization: AiCategorySuggestion,
  similarProblems: DuplicateCandidate[],
  options: AiCategorizeOptions = {},
): Promise<AiSmartAnalysis> {
  const fallback = buildDeterministicSmartAnalysis(
    input.title,
    input.description,
    categorization,
    input.hasCoords,
    similarProblems,
  );

  const client = options.disableRemoteAi ? null : getGeminiClient();
  const combinedLength = `${input.title} ${input.description}`.trim().length;
  if (!client || combinedLength < 12) {
    return fallback;
  }

  try {
    const response = await withTimeout(
      client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents:
          `Черновик заголовка (если задан): "${input.title}"\n` +
          `Текст от пользователя: "${input.description}"\n` +
          `Определённая категория: "${input.category ?? categorization.suggestedCategory}"\n` +
          `Координаты указаны: ${input.hasCoords ? 'да' : 'нет'}\n` +
          `Похожих обращений рядом: ${similarProblems.length}`,
        config: {
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          systemInstruction:
            'Ты AI-ассистент студенческой платформы QAMQOR AI. ' +
            'На основе свободного текста пользователя сформируй: ' +
            '1) краткий точный заголовок (generatedTitle, 5–80 символов, на языке обращения, без лишних слов); ' +
            '2) аккуратно структурированное описание (structuredDescription, без выдумывания новых фактов); ' +
            '3) краткое резюме (summary, до 160 символов); ' +
            '4) до 2 важных фактов из текста (importantDetails); ' +
            '5) до 2 недостающих деталей, которые полезно уточнить (missingInformation — пустой массив, если всё понятно); ' +
            '6) предварительный приоритет (low, medium, high) и 1–2 причины (priorityReasons). ' +
            'Строго запрещено выдумывать факты, которых нет в сообщении пользователя.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              generatedTitle: {type: Type.STRING},
              structuredDescription: {type: Type.STRING},
              summary: {type: Type.STRING},
              importantDetails: {type: Type.ARRAY, items: {type: Type.STRING}},
              missingInformation: {type: Type.ARRAY, items: {type: Type.STRING}},
              suggestedPriority: {type: Type.STRING, enum: ['low', 'medium', 'high']},
              priorityReasons: {type: Type.ARRAY, items: {type: Type.STRING}},
              clarificationTip: {type: Type.STRING},
            },
            required: [
              'generatedTitle',
              'structuredDescription',
              'summary',
              'importantDetails',
              'missingInformation',
              'suggestedPriority',
              'priorityReasons',
            ],
          },
        },
      }),
      AI_TIMEOUT_MS,
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<AiSmartAnalysis>;
    const priority: PriorityLevel =
      parsed.suggestedPriority === 'high' ||
      parsed.suggestedPriority === 'medium' ||
      parsed.suggestedPriority === 'low'
        ? parsed.suggestedPriority
        : fallback.suggestedPriority;

    const generatedTitle =
      typeof parsed.generatedTitle === 'string' && parsed.generatedTitle.trim().length >= 5
        ? parsed.generatedTitle.trim().slice(0, 100)
        : fallback.generatedTitle;

    const structuredDescription =
      typeof parsed.structuredDescription === 'string' &&
      parsed.structuredDescription.trim().length >= 10
        ? parsed.structuredDescription.trim().slice(0, 1000)
        : fallback.structuredDescription;

    return {
      generatedTitle,
      structuredDescription,
      summary:
        typeof parsed.summary === 'string' && parsed.summary.trim().length > 4
          ? parsed.summary.trim().slice(0, 200)
          : fallback.summary,
      importantDetails: Array.isArray(parsed.importantDetails)
        ? parsed.importantDetails.filter((s): s is string => typeof s === 'string').slice(0, 3)
        : fallback.importantDetails,
      missingInformation: Array.isArray(parsed.missingInformation)
        ? parsed.missingInformation.filter((s): s is string => typeof s === 'string').slice(0, 3)
        : fallback.missingInformation,
      suggestedPriority: priority,
      priorityReasons:
        Array.isArray(parsed.priorityReasons) && parsed.priorityReasons.length > 0
          ? parsed.priorityReasons.filter((s): s is string => typeof s === 'string').slice(0, 3)
          : fallback.priorityReasons,
      clarificationTip:
        typeof parsed.clarificationTip === 'string' && parsed.clarificationTip.trim()
          ? parsed.clarificationTip.trim().slice(0, 180)
          : fallback.clarificationTip,
      source: 'gemini',
    };
  } catch {
    return fallback;
  }
}

// --- Optional AI Image Context Analysis ---

export async function analyzeReportImage(
  buffer: Buffer,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  title: string,
  description: string,
): Promise<AiImageAnalysis> {
  const client = getGeminiClient();
  const heuristic = heuristicCategorize(title, description);

  if (!client) {
    return {
      contextSummary: 'AI-анализ изображения недоступен без настроенного GEMINI_API_KEY.',
      suggestedCategory: heuristic.category,
      matchesDescription: null,
      details: [],
      note: 'Изображение прикреплено как визуальное подтверждение; анализ текста сохранён.',
      aiAvailable: false,
    };
  }

  try {
    const response = await withTimeout(
      client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: buffer.toString('base64'),
              },
            },
            {
              text:
                `Заголовок: "${title}"\nОписание: "${description}"\n` +
                `Опиши общий контекст фото кампуса, выбери наиболее подходящую категорию из (${PROBLEM_CATEGORIES.join(', ')}), ` +
                `укажи, согласуется ли фото с описанием, и перечисли до 3 видимых деталей. Не утверждай точную техническую диагностику.`,
            },
          ],
        },
        config: {
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          systemInstruction:
            'Ты вспомогательный модуль визуального контекста для обращений кампуса. ' +
            'Описывай только то, что явно видно на фото. Не ставь категоричных диагнозов.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              contextSummary: {type: Type.STRING},
              suggestedCategory: {type: Type.STRING, enum: [...PROBLEM_CATEGORIES]},
              matchesDescription: {type: Type.BOOLEAN},
              details: {type: Type.ARRAY, items: {type: Type.STRING}},
            },
            required: ['contextSummary', 'suggestedCategory', 'matchesDescription', 'details'],
          },
        },
      }),
      6000,
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      contextSummary?: string;
      suggestedCategory?: string;
      matchesDescription?: boolean;
      details?: string[];
    };

    return {
      contextSummary:
        typeof parsed.contextSummary === 'string' && parsed.contextSummary.trim()
          ? parsed.contextSummary.trim().slice(0, 220)
          : 'Контекст изображения обработан.',
      suggestedCategory: isValidCategory(parsed.suggestedCategory)
        ? parsed.suggestedCategory
        : heuristic.category,
      matchesDescription:
        typeof parsed.matchesDescription === 'boolean' ? parsed.matchesDescription : null,
      details: Array.isArray(parsed.details)
        ? parsed.details.filter((d): d is string => typeof d === 'string').slice(0, 3)
        : [],
      note: 'Визуальный анализ носит вспомогательный характер и не заменяет осмотр.',
      aiAvailable: true,
    };
  } catch {
    return {
      contextSummary: 'Не удалось проанализировать изображение; фото прикреплено к обращению.',
      suggestedCategory: heuristic.category,
      matchesDescription: null,
      details: [],
      note: 'Загрузка фото работает без AI-оценки.',
      aiAvailable: false,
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

const CONCEPT_GROUPS: Array<[string, string[]]> = [
  ['CONCEPT_LIGHT', ['фонар', 'светильник', 'ламп', 'прожектор', 'освещ', 'темно', 'свет', 'погас']],
  ['CONCEPT_PAVEMENT', ['плитк', 'брусчат', 'тротуар', 'дорожк', 'асфальт', 'покрыт', 'яма']],
  ['CONCEPT_STAIRS', ['ступен', 'лестниц', 'перил', 'поруч', 'пандус']],
  ['CONCEPT_TRASH', ['мусор', 'урн', 'контейнер', 'свалк', 'гряз', 'бак', 'отход', 'переполн']],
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
    sharedConcepts: number;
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

    if (distanceMeters > DUPLICATE_RADIUS_METERS) {
      continue;
    }

    const candidateText = `${candidate.title} ${candidate.description}`;
    const candidateTokens = extractNormalizedTokens(candidateText);
    const tokenSim = jaccardSimilarity(inputTokens, candidateTokens);
    const trigramSim = jaccardSimilarity(inputTrigrams, buildTrigrams(candidateText));
    const textScore = 0.65 * tokenSim + 0.35 * trigramSim;

    let sharedConcepts = 0;
    for (const token of inputTokens) {
      if (
        token.startsWith('CONCEPT_') &&
        token !== 'CONCEPT_BROKEN' &&
        candidateTokens.has(token)
      ) {
        sharedConcepts += 1;
      }
    }

    if (textScore < 0.16 && sharedConcepts === 0) {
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
      categoryAdjustment = categoryMatches ? 0.16 : -0.25;
    }

    const conceptBonus = Math.min(0.16, sharedConcepts * 0.08);
    const combinedScore = Math.max(
      0,
      Math.min(1, 0.68 * textScore + 0.32 * geoScore + categoryAdjustment + conceptBonus),
    );

    if (combinedScore >= BORDERLINE_LOW) {
      prelim.push({
        problem: candidate,
        distanceMeters,
        textScore,
        combinedScore,
        categoryMatches,
        sharedConcepts,
      });
    }
  }

  prelim.sort((a, b) => b.combinedScore - a.combinedScore);
  const topCandidates = prelim.slice(0, options.maxResults ?? 3);

  const verified: DuplicateCandidate[] = [];

  for (const item of topCandidates) {
    let finalScore = item.combinedScore;
    let reason = `Близкое расположение (${item.distanceMeters} м) и пересечение ключевых признаков`;
    if (item.categoryMatches && item.sharedConcepts > 0) {
      reason = `Совпадает категория, тип объекта и точка (${item.distanceMeters} м)`;
    } else if (item.categoryMatches) {
      reason = `Совпадает категория и близкая точка (${item.distanceMeters} м)`;
    }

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

// --- AI Campus Insights (grounded in real database statistics) ---

export async function generateCampusInsights(params: {
  period: InsightsPeriod;
  overview: InsightsOverview;
  categoryDistribution: InsightsCategoryItem[];
  statusDistribution: InsightsStatusItem[];
  hotspots: InsightsHotspot[];
  oldActiveCount: number;
  disableRemoteAi?: boolean;
}): Promise<AiCampusInsightsResponse> {
  const {period, overview, categoryDistribution, hotspots, oldActiveCount} = params;
  const sampleSize = overview.totalProblems;
  const sufficientData = sampleSize >= 3;

  const periodLabel =
    period === '7d' ? 'за последние 7 дней' : period === '30d' ? 'за последние 30 дней' : 'за всё время';

  if (sampleSize === 0) {
    return {
      period,
      sufficientData: false,
      sampleSize: 0,
      source: 'statistical',
      notice: `В выбранном периоде (${periodLabel}) пока нет зарегистрированных обращений для формирования аналитических выводов.`,
      insights: [],
    };
  }

  if (!sufficientData) {
    return {
      period,
      sufficientData: false,
      sampleSize,
      source: 'statistical',
      notice: `Выборка слишком мала (${sampleSize} из минимум 3 проблем ${periodLabel}). Статистические тренды не формируются во избежание искажений.`,
      insights: [
        {
          id: 'sample-insufficient',
          kind: 'fact',
          title: 'Недостаточно данных для трендов',
          body: `Зафиксировано ${sampleSize} обращ. (${overview.totalReports} подтвержд.) ${periodLabel}. По мере поступления новых сигналов появятся выводы по категориям и зонам.`,
          confidenceNote: 'Факт по базе данных',
        },
      ],
    };
  }

  const insights: AiCampusInsightItem[] = [];
  const topCat = [...categoryDistribution].sort((a, b) => b.count - a.count)[0];
  if (topCat && topCat.count > 0) {
    insights.push({
      id: 'top-category',
      kind: 'fact',
      title: `Лидирующая категория — ${topCat.category}`,
      body: `На категорию «${topCat.category}» приходится ${topCat.count} из ${sampleSize} проблем (${topCat.sharePercent}%) ${periodLabel}.`,
      category: topCat.category,
      confidenceNote: `Факт · выборка ${sampleSize} проблем`,
    });
  }

  if (overview.periodDeltaPercent !== null && period !== 'all') {
    const dir = overview.periodDeltaPercent >= 0 ? 'увеличение' : 'снижение';
    insights.push({
      id: 'period-trend',
      kind: 'trend',
      title: `Динамика обращений ${periodLabel}`,
      body: `По сравнению с предыдущим аналогичным периодом зафиксировано ${dir} числа проблем на ${Math.abs(overview.periodDeltaPercent)}%.`,
      confidenceNote: 'Сравнение с прошлым периодом',
    });
  }

  const biggestUnresolved = [...categoryDistribution]
    .filter((c) => c.activeCount > 0)
    .sort((a, b) => b.activeCount - a.activeCount)[0];
  if (biggestUnresolved && biggestUnresolved.activeCount >= 2) {
    insights.push({
      id: 'unresolved-category',
      kind: 'attention',
      title: `Нерешённые обращения в категории «${biggestUnresolved.category}»`,
      body: `Сейчас в работе или на проверке находится ${biggestUnresolved.activeCount} активных проблем этой категории.`,
      category: biggestUnresolved.category,
      confidenceNote: 'Фактический статус базы',
    });
  }

  if (hotspots.length > 0) {
    const topZone = hotspots[0];
    insights.push({
      id: 'hotspot-zone',
      kind: 'attention',
      title: 'Обнаружен участок концентрации проблем',
      body: `В одном радиусе (~80 м) зафиксировано ${topZone.problemCount} проблем (${topZone.reportCount} обращений), преобладает «${topZone.dominantCategory}». Рекомендуется выездная проверка участка.`,
      category: topZone.dominantCategory,
      confidenceNote: 'Пространственный кластер · рекомендация',
    });
  }

  if (oldActiveCount > 0) {
    insights.push({
      id: 'aging-issues',
      kind: 'attention',
      title: 'Длительно открытые проблемы',
      body: `${oldActiveCount} проблем остаются нерешёнными более 7 дней и требуют актуализации статуса.`,
      confidenceNote: 'По дате создания',
    });
  }

  const client = params.disableRemoteAi ? null : getGeminiClient();
  if (!client || insights.length === 0) {
    return {
      period,
      sufficientData: true,
      sampleSize,
      source: 'statistical',
      insights: insights.slice(0, 4),
    };
  }

  try {
    const response = await withTimeout(
      client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: JSON.stringify({
          period: periodLabel,
          overview,
          categories: categoryDistribution,
          hotspotsCount: hotspots.length,
          topHotspot: hotspots[0] ?? null,
          oldActiveCount,
        }),
        config: {
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          systemInstruction:
            'Ты аналитик городской/кампусной среды QAMQOR AI. На основе переданных агрегатов сформируй 3–4 точных вывода на русском языке. ' +
            'СТРОГИЕ ПРАВИЛА: используй ТОЛЬКО числа из входного JSON, не выдумывай новые метрики или причины, отделяй факт (kind: "fact" или "trend") от рекомендации (kind: "attention").',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              insights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    kind: {type: Type.STRING, enum: ['fact', 'trend', 'attention']},
                    title: {type: Type.STRING},
                    body: {type: Type.STRING},
                    category: {type: Type.STRING},
                    confidenceNote: {type: Type.STRING},
                  },
                  required: ['kind', 'title', 'body', 'confidenceNote'],
                },
              },
            },
            required: ['insights'],
          },
        },
      }),
      AI_TIMEOUT_MS,
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      insights?: Array<{
        kind?: 'fact' | 'trend' | 'attention';
        title?: string;
        body?: string;
        category?: string;
        confidenceNote?: string;
      }>;
    };

    if (Array.isArray(parsed.insights) && parsed.insights.length > 0) {
      const normalized: AiCampusInsightItem[] = parsed.insights
        .filter((item) => item.title && item.body)
        .slice(0, 4)
        .map((item, idx) => ({
          id: `gemini-insight-${idx}`,
          kind:
            item.kind === 'fact' || item.kind === 'trend' || item.kind === 'attention'
              ? item.kind
              : 'fact',
          title: String(item.title).slice(0, 100),
          body: String(item.body).slice(0, 260),
          category: isValidCategory(item.category) ? item.category : undefined,
          confidenceNote: String(item.confidenceNote || 'AI-анализ агрегатов').slice(0, 60),
        }));

      if (normalized.length > 0) {
        return {
          period,
          sufficientData: true,
          sampleSize,
          source: 'gemini',
          insights: normalized,
        };
      }
    }
  } catch {
    // Fall back to deterministic statistical insights cleanly
  }

  return {
    period,
    sufficientData: true,
    sampleSize,
    source: 'statistical',
    insights: insights.slice(0, 4),
  };
}

// --- AI Moderator Assistant ---

function recommendNextModerationStep(
  status: ProblemStatus,
  potentialDuplicates: DuplicateCandidate[],
  reportCount: number,
): string {
  if (potentialDuplicates.length > 0 && !potentialDuplicates[0].problem.merged_into_id) {
    return `Сначала проверьте возможный дубль поблизости (${potentialDuplicates[0].distanceMeters} м, совпадение ${Math.round(potentialDuplicates[0].score * 100)}%) и при необходимости объедините обращения.`;
  }
  const allowed = ALLOWED_STATUS_TRANSITIONS[status];
  if (status === 'Новое') {
    return reportCount >= 2
      ? 'Обращение имеет несколько подтверждений; переведите в «Подтверждено» или «На проверке».'
      : 'Переведите обращение в «На проверке» или «Подтверждено» после осмотра описания.';
  }
  if (status === 'На проверке') {
    return 'Если проблема подтверждена на месте, переведите в «Подтверждено» или «Передано».';
  }
  if (status === 'Подтверждено' && allowed.includes('Передано')) {
    return 'Передайте проблему ответственной службе кампуса («Передано») или отметьте «Решено» после устранения.';
  }
  if (status === 'Передано') {
    return 'После фактического устранения переведите статус в «Решено».';
  }
  return 'Обращение находится в финальном статусе; дополнительных действий не требуется.';
}

export async function generateModeratorAssist(
  problem: Problem,
  reports: ProblemReport[],
  potentialDuplicates: DuplicateCandidate[],
  options: AiCategorizeOptions = {},
): Promise<AiModeratorAssistResponse> {
  const catSuggestion = heuristicCategorize(problem.title, problem.description);
  const suggestedCategory =
    catSuggestion.confidence !== 'low' ? catSuggestion.category : problem.category;
  const priority = analyzePriority({
    title: problem.title,
    description: problem.description,
    category: problem.category,
    reportCount: problem.report_count,
  });

  const duplicateInsight =
    potentialDuplicates.length > 0
      ? `Найдено ${potentialDuplicates.length} похож. обращ. в радиусе ${DUPLICATE_RADIUS_METERS} м. Ближайшее: «${potentialDuplicates[0].problem.title}» (${potentialDuplicates[0].distanceMeters} м).`
      : null;

  const fallback: AiModeratorAssistResponse = {
    summary:
      problem.description.length > 140
        ? `${problem.description.slice(0, 137).trim()}...`
        : problem.description,
    suggestedCategory,
    suggestedPriority: priority.level,
    priorityReasons: priority.reasons,
    duplicateInsight,
    recommendedNextStep: recommendNextModerationStep(
      problem.status,
      potentialDuplicates,
      problem.report_count,
    ),
    source: 'heuristic',
  };

  const client = options.disableRemoteAi ? null : getGeminiClient();
  if (!client) {
    return fallback;
  }

  try {
    const response = await withTimeout(
      client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: JSON.stringify({
          title: problem.title,
          description: problem.description,
          currentCategory: problem.category,
          currentStatus: problem.status,
          allowedNextStatuses: ALLOWED_STATUS_TRANSITIONS[problem.status],
          reportCount: problem.report_count,
          reportsCountFetched: reports.length,
          potentialDuplicates: potentialDuplicates.map((d) => ({
            title: d.problem.title,
            distanceMeters: d.distanceMeters,
            score: d.score,
          })),
        }),
        config: {
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          systemInstruction:
            'Ты AI-помощник модератора кампуса QAMQOR AI. Составь краткое резюме проблемы (до 150 символов), ' +
            'подскажи категорию строго из списка (' +
            PROBLEM_CATEGORIES.join(', ') +
            '), оцени приоритет (low/medium/high) с причинами и предложи следующий шаг строго среди допустимых переходов статуса. ' +
            'Не принимай решение за модератора — давай краткую рекомендацию.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {type: Type.STRING},
              suggestedCategory: {type: Type.STRING, enum: [...PROBLEM_CATEGORIES]},
              suggestedPriority: {type: Type.STRING, enum: ['low', 'medium', 'high']},
              priorityReasons: {type: Type.ARRAY, items: {type: Type.STRING}},
              recommendedNextStep: {type: Type.STRING},
            },
            required: [
              'summary',
              'suggestedCategory',
              'suggestedPriority',
              'priorityReasons',
              'recommendedNextStep',
            ],
          },
        },
      }),
      AI_TIMEOUT_MS,
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<AiModeratorAssistResponse>;
    return {
      summary:
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim().slice(0, 180)
          : fallback.summary,
      suggestedCategory: isValidCategory(parsed.suggestedCategory)
        ? parsed.suggestedCategory
        : fallback.suggestedCategory,
      suggestedPriority:
        parsed.suggestedPriority === 'high' ||
        parsed.suggestedPriority === 'medium' ||
        parsed.suggestedPriority === 'low'
          ? parsed.suggestedPriority
          : fallback.suggestedPriority,
      priorityReasons:
        Array.isArray(parsed.priorityReasons) && parsed.priorityReasons.length > 0
          ? parsed.priorityReasons.filter((s): s is string => typeof s === 'string').slice(0, 3)
          : fallback.priorityReasons,
      duplicateInsight,
      recommendedNextStep:
        typeof parsed.recommendedNextStep === 'string' && parsed.recommendedNextStep.trim()
          ? parsed.recommendedNextStep.trim().slice(0, 220)
          : fallback.recommendedNextStep,
      source: 'gemini',
    };
  } catch {
    return fallback;
  }
}
