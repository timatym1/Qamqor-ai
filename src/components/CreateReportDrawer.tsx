import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Crosshair,
  ExternalLink,
  Link2,
  MapPin,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {useEffect, useRef, useState, type ChangeEvent, type FormEvent} from 'react';
import {formatCoordinates, isWithinCampusRadius} from '../lib/geo.ts';
import {analyzeProblemInput, type DataSourceMode} from '../lib/problemsApi.ts';
import {
  PROBLEM_CATEGORIES,
  type AiCategorySuggestion,
  type AttachReportPayload,
  type CreateProblemPayload,
  type DuplicateCandidate,
  type Problem,
  type ProblemCategory,
  type PublicCampusConfig,
} from '../shared/types.ts';
import {StatusBadge} from './StatusBadge.tsx';

interface CreateReportDrawerProps {
  open: boolean;
  campusConfig: PublicCampusConfig;
  pickedCoords: {lat: number; lng: number} | null;
  onRequestCoords: (coords: {lat: number; lng: number}) => void;
  onClose: () => void;
  onSubmitReport: (payload: CreateProblemPayload) => Promise<Problem>;
  onAttachReport: (problemId: string, payload: AttachReportPayload) => Promise<Problem>;
  onOpenExistingProblem: (problem: Problem) => void;
  onViewCreated: (problem: Problem) => void;
  dataSource: DataSourceMode;
}

interface FormErrors {
  title?: string;
  description?: string;
  category?: string;
  location?: string;
  photo?: string;
  submit?: string;
}

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const CONFIDENCE_LABEL: Record<AiCategorySuggestion['confidence'], string> = {
  high: 'высокая уверенность',
  medium: 'средняя уверенность',
  low: 'низкая уверенность',
};

export function CreateReportDrawer({
  open,
  campusConfig,
  pickedCoords,
  onRequestCoords,
  onClose,
  onSubmitReport,
  onAttachReport,
  onOpenExistingProblem,
  onViewCreated,
  dataSource,
}: CreateReportDrawerProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ProblemCategory | ''>('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [attachingId, setAttachingId] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [mobileMapPicking, setMobileMapPicking] = useState(false);
  const [createdProblem, setCreatedProblem] = useState<Problem | null>(null);
  const [attachedProblem, setAttachedProblem] = useState<Problem | null>(null);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<AiCategorySuggestion | null>(null);
  const [similarProblems, setSimilarProblems] = useState<DuplicateCandidate[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  // Reset form if drawer is closed externally (e.g., navigation or marker selection)
  useEffect(() => {
    if (!open) {
      setTitle('');
      setDescription('');
      setCategory('');
      setPhotoFile(null);
      setPhotoPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setErrors({});
      setCreatedProblem(null);
      setAttachedProblem(null);
      setAiSuggestion(null);
      setSimilarProblems([]);
      setAttachingId(null);
      setMobileMapPicking(false);
    }
  }, [open]);

  // Non-blocking debounced AI categorization + duplicate proximity/text analysis
  useEffect(() => {
    if (!open || createdProblem || attachedProblem || dataSource === 'demo') {
      return;
    }

    const trimmedTitle = title.trim();
    const trimmedDesc = description.trim();
    if (trimmedTitle.length < 3 && trimmedDesc.length < 5) {
      setAiSuggestion(null);
      setSimilarProblems([]);
      setAiLoading(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setAiLoading(true);
      const validCoords =
        pickedCoords &&
        isWithinCampusRadius(pickedCoords.lat, pickedCoords.lng, campusConfig)
          ? pickedCoords
          : null;

      analyzeProblemInput({
        title: trimmedTitle,
        description: trimmedDesc,
        category: category || undefined,
        latitude: validCoords?.lat,
        longitude: validCoords?.lng,
      })
        .then((res) => {
          if (cancelled) return;
          setAiSuggestion(res.categorization);
          setSimilarProblems(res.similarProblems);
        })
        .catch(() => {
          if (cancelled) return;
          setAiSuggestion(null);
        })
        .finally(() => {
          if (!cancelled) {
            setAiLoading(false);
          }
        });
    }, 550);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    open,
    createdProblem,
    attachedProblem,
    dataSource,
    title,
    description,
    category,
    pickedCoords,
    campusConfig,
  ]);

  if (!open) {
    return null;
  }

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setCategory('');
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setErrors({});
    setCreatedProblem(null);
    setAttachedProblem(null);
    setAiSuggestion(null);
    setSimilarProblems([]);
    setAttachingId(null);
    setMobileMapPicking(false);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleUseGeolocation = () => {
    if (!navigator.geolocation) {
      setErrors((prev) => ({
        ...prev,
        location: 'Геолокация не поддерживается вашим браузером. Укажите точку на карте.',
      }));
      return;
    }

    setLocating(true);
    setErrors((prev) => ({...prev, location: undefined}));

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const {latitude, longitude} = position.coords;
        if (!isWithinCampusRadius(latitude, longitude, campusConfig)) {
          setErrors((prev) => ({
            ...prev,
            location: `Текущие координаты находятся за пределами кампуса (${campusConfig.campusName}). Укажите точку вручную на карте.`,
          }));
          return;
        }
        onRequestCoords({lat: latitude, lng: longitude});
      },
      () => {
        setLocating(false);
        setErrors((prev) => ({
          ...prev,
          location: 'Не удалось получить геолокацию. Выберите точку кликом по карте.',
        }));
      },
      {enableHighAccuracy: true, timeout: 7000},
    );
  };

  const handlePhotoChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      return;
    }

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setErrors((prev) => ({
        ...prev,
        photo: 'Допустимы только изображения JPG, PNG или WebP.',
      }));
      e.target.value = '';
      return;
    }

    const maxBytes = campusConfig.maxUploadMb * 1024 * 1024;
    if (file.size > maxBytes) {
      setErrors((prev) => ({
        ...prev,
        photo: `Размер файла превышает лимит ${campusConfig.maxUploadMb} МБ.`,
      }));
      e.target.value = '';
      return;
    }

    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }

    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
    setErrors((prev) => ({...prev, photo: undefined}));
  };

  const handleRemovePhoto = () => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const validate = (): FormErrors => {
    const nextErrors: FormErrors = {};
    const trimmedTitle = title.trim();
    const trimmedDesc = description.trim();

    if (trimmedTitle.length < 5) {
      nextErrors.title = 'Укажите короткий заголовок (минимум 5 символов).';
    } else if (trimmedTitle.length > 100) {
      nextErrors.title = 'Заголовок не должен превышать 100 символов.';
    }

    if (trimmedDesc.length < 10) {
      nextErrors.description = 'Опишите проблему подробнее (минимум 10 символов).';
    } else if (trimmedDesc.length > 1000) {
      nextErrors.description = 'Описание не должно превышать 1000 символов.';
    }

    if (!category) {
      nextErrors.category = 'Выберите категорию из списка.';
    }

    if (!pickedCoords) {
      nextErrors.location = 'Укажите точку на карте или используйте геолокацию.';
    } else if (!isWithinCampusRadius(pickedCoords.lat, pickedCoords.lng, campusConfig)) {
      nextErrors.location = `Выбранная точка выходит за границы территории (${campusConfig.radiusMeters} м от центра кампуса).`;
    }

    return nextErrors;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const nextErrors = validate();
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    if (!pickedCoords || !category) {
      return;
    }

    setSubmitting(true);
    setErrors({});

    try {
      const created = await onSubmitReport({
        title: title.trim(),
        description: description.trim(),
        category,
        latitude: pickedCoords.lat,
        longitude: pickedCoords.lng,
        photoFile,
      });
      setCreatedProblem(created);
    } catch (err) {
      setErrors({
        submit:
          err instanceof Error
            ? err.message
            : 'Не удалось отправить обращение. Попробуйте снова.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmExisting = async (candidate: DuplicateCandidate) => {
    const trimmedDesc = description.trim();
    const trimmedTitle = title.trim();
    const confirmText =
      trimmedDesc.length >= 10
        ? trimmedDesc
        : trimmedTitle.length >= 10
          ? trimmedTitle
          : '';

    const nextErrors: FormErrors = {};
    if (!confirmText) {
      nextErrors.description =
        'Для подтверждения добавьте описание (минимум 10 символов).';
    }
    if (!pickedCoords) {
      nextErrors.location = 'Укажите точку на карте или используйте геолокацию.';
    } else if (!isWithinCampusRadius(pickedCoords.lat, pickedCoords.lng, campusConfig)) {
      nextErrors.location = `Выбранная точка выходит за границы кампуса (${campusConfig.radiusMeters} м).`;
    }

    if (Object.keys(nextErrors).length > 0 || !pickedCoords) {
      setErrors((prev) => ({...prev, ...nextErrors}));
      return;
    }

    setAttachingId(candidate.problem.id);
    setErrors({});

    try {
      const updated = await onAttachReport(candidate.problem.id, {
        description: confirmText,
        category: category || candidate.problem.category,
        latitude: pickedCoords.lat,
        longitude: pickedCoords.lng,
        photoFile,
      });
      setAttachedProblem(updated);
    } catch (err) {
      setErrors({
        submit:
          err instanceof Error
            ? err.message
            : 'Не удалось прикрепить подтверждение. Попробуйте снова.',
      });
    } finally {
      setAttachingId(null);
    }
  };

  // Collapsed mobile map-picking floating card unobstructed by form
  if (mobileMapPicking) {
    return (
      <div className="md:hidden fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom,0px))] z-[700] bg-white border border-slate-200 rounded-2xl px-4 py-3.5 shadow-xl flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-900">
            Выбор точки на карте
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 truncate">
            {pickedCoords
              ? formatCoordinates(pickedCoords.lat, pickedCoords.lng)
              : 'Нажмите на карту'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMapPicking(false)}
          className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Check className="w-4 h-4" aria-hidden="true" />
          <span>Подтвердить</span>
        </button>
      </div>
    );
  }

  const completedProblem = attachedProblem ?? createdProblem;

  return (
    <div
      role="dialog"
      aria-label="Новое обращение"
      className="fixed inset-0 md:inset-x-auto md:top-14 md:right-0 md:bottom-0 md:w-[420px] z-[700] bg-white md:border-l border-slate-200 shadow-2xl flex flex-col"
    >
      <div className="h-14 px-4 md:px-5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-white">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleClose}
            aria-label="Назад к карте"
            className="md:hidden min-h-[44px] min-w-[44px] -ml-2 inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-base font-semibold text-slate-900 truncate">
            Новое обращение
          </h2>
        </div>

        <button
          type="button"
          onClick={handleClose}
          aria-label="Закрыть форму"
          className="hidden md:inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {completedProblem ? (
        <div className="flex-1 p-5 md:p-6 flex flex-col justify-center space-y-5 overflow-y-auto">
          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-2 text-emerald-700 text-sm font-semibold">
              <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>
                {attachedProblem
                  ? 'Подтверждение добавлено к существующей проблеме'
                  : 'Обращение зарегистрировано'}
              </span>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              {attachedProblem
                ? `Ваше сообщение прикреплено к «${completedProblem.title}». Всего подтверждений: ${completedProblem.report_count}. Новый дублирующий маркер не создавался.`
                : `Сообщение «${completedProblem.title}» добавлено со статусом «${completedProblem.status}».`}
              {dataSource === 'demo' &&
                ' Сейчас сохранено локально в демо-сессии до подключения серверной БД.'}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                const target = completedProblem;
                resetForm();
                onViewCreated(target);
              }}
              className="flex-1 min-h-[48px] px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 cursor-pointer"
            >
              Открыть на карте
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[48px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Закрыть
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto overscroll-contain p-4 md:p-5 space-y-4">
            {dataSource === 'demo' && (
              <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Режим предпросмотра: обращение будет добавлено в локальный демо-список.
              </div>
            )}

            <div>
              <label htmlFor="report-title" className="block text-xs font-medium text-slate-700 mb-1.5">
                Заголовок *
              </label>
              <input
                id="report-title"
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (errors.title) setErrors((prev) => ({...prev, title: undefined}));
                }}
                placeholder="Например: Не горит фонарь у корпуса B"
                disabled={submitting || attachingId !== null}
                maxLength={100}
                className={`w-full min-h-[44px] md:min-h-[40px] px-3 text-base md:text-sm bg-white border rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                  errors.title
                    ? 'border-red-600 focus:border-red-600 focus:ring-red-600/15'
                    : 'border-slate-300 focus:border-blue-700 focus:ring-blue-700/15'
                }`}
              />
              {errors.title && (
                <p className="mt-1 text-xs text-red-700">{errors.title}</p>
              )}
            </div>

            <div>
              <label htmlFor="report-description" className="block text-xs font-medium text-slate-700 mb-1.5">
                Описание *
              </label>
              <textarea
                id="report-description"
                rows={3}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  if (errors.description) {
                    setErrors((prev) => ({...prev, description: undefined}));
                  }
                }}
                placeholder="Кратко опишите проблему и ориентир на кампусе"
                disabled={submitting || attachingId !== null}
                maxLength={1000}
                className={`w-full p-3 text-base md:text-sm bg-white border rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 resize-y ${
                  errors.description
                    ? 'border-red-600 focus:border-red-600 focus:ring-red-600/15'
                    : 'border-slate-300 focus:border-blue-700 focus:ring-blue-700/15'
                }`}
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Не указывайте персональные данные, номера телефонов и обвинения в адрес конкретных лиц.
              </p>
              {errors.description && (
                <p className="mt-1 text-xs text-red-700">{errors.description}</p>
              )}
            </div>

            <div>
              <label htmlFor="report-category" className="block text-xs font-medium text-slate-700 mb-1.5">
                Категория *
              </label>
              <select
                id="report-category"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as ProblemCategory);
                  if (errors.category) setErrors((prev) => ({...prev, category: undefined}));
                }}
                disabled={submitting || attachingId !== null}
                className={`w-full min-h-[44px] md:min-h-[40px] px-3 text-base md:text-sm bg-white border rounded-xl text-slate-900 focus:outline-none focus:ring-2 ${
                  errors.category
                    ? 'border-red-600 focus:border-red-600 focus:ring-red-600/15'
                    : 'border-slate-300 focus:border-blue-700 focus:ring-blue-700/15'
                }`}
              >
                <option value="">Выберите категорию...</option>
                {PROBLEM_CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>

              {aiLoading && !aiSuggestion && (
                <p className="mt-1.5 text-[11px] text-slate-500 inline-flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3 text-slate-400" aria-hidden="true" />
                  <span>Анализ текста и поиск похожих обращений...</span>
                </p>
              )}

              {aiSuggestion && (
                <div className="mt-2 p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center flex-wrap gap-1.5 text-slate-700">
                      <Sparkles className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                      <span className="font-medium">
                        Подсказка: {aiSuggestion.suggestedCategory}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="text-[11px] text-slate-500">
                        {CONFIDENCE_LABEL[aiSuggestion.confidence]}
                      </span>
                    </div>
                    {aiSuggestion.confidence === 'low' && (
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {aiSuggestion.note ?? 'Недостаточно данных — предложено «Другое», можно выбрать вручную.'}
                      </p>
                    )}
                  </div>
                  {category !== aiSuggestion.suggestedCategory && (
                    <button
                      type="button"
                      onClick={() => {
                        setCategory(aiSuggestion.suggestedCategory);
                        setErrors((prev) => ({...prev, category: undefined}));
                      }}
                      className="min-h-[38px] px-3 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Применить
                    </button>
                  )}
                </div>
              )}

              {errors.category && (
                <p className="mt-1 text-xs text-red-700">{errors.category}</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-medium text-slate-700">
                  Местоположение на кампусе *
                </span>
                <button
                  type="button"
                  onClick={handleUseGeolocation}
                  disabled={submitting || locating || attachingId !== null}
                  className="min-h-[36px] px-2 -mr-2 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{locating ? 'Определение...' : 'Моё местоположение'}</span>
                </button>
              </div>

              <div
                className={`p-3 rounded-xl border text-xs space-y-2.5 md:space-y-0 md:flex md:items-center md:justify-between md:gap-2 ${
                  errors.location
                    ? 'border-red-600 bg-red-50/40'
                    : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <MapPin className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                  {pickedCoords ? (
                    <span className="font-mono tabular-nums text-slate-800 truncate">
                      {formatCoordinates(pickedCoords.lat, pickedCoords.lng)}
                    </span>
                  ) : (
                    <span className="text-slate-500">
                      Кликните по карте, чтобы поставить точку
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setMobileMapPicking(true)}
                  className="md:hidden w-full min-h-[44px] px-3 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                  <span>Указать точку на карте</span>
                </button>
              </div>

              {errors.location && (
                <p className="mt-1 text-xs text-red-700">{errors.location}</p>
              )}
            </div>

            {similarProblems.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/60 p-3.5 space-y-2.5">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900">
                    Похожие обращения поблизости ({similarProblems.length})
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-600 leading-relaxed">
                    Если это та же проблема, подтвердите её вместо создания дубля. Если другая — отправьте форму ниже.
                  </p>
                </div>

                <ul className="space-y-2">
                  {similarProblems.map((candidate) => (
                    <li
                      key={candidate.problem.id}
                      className="rounded-xl border border-amber-200 bg-white p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 leading-snug">
                            {candidate.problem.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                            ~{candidate.distanceMeters} м · {formatCoordinates(candidate.problem.latitude, candidate.problem.longitude)} · повторов: {candidate.problem.report_count}
                          </div>
                        </div>
                        <StatusBadge status={candidate.problem.status} />
                      </div>

                      <p className="text-xs text-slate-600 line-clamp-2">
                        {candidate.problem.description}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={submitting || attachingId !== null}
                          onClick={() => void handleConfirmExisting(candidate)}
                          className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {attachingId === candidate.problem.id
                              ? 'Сохранение...'
                              : 'Подтвердить эту же'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={submitting || attachingId !== null}
                          onClick={() => {
                            const target = candidate.problem;
                            resetForm();
                            onOpenExistingProblem(target);
                          }}
                          className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Открыть</span>
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Фото (необязательно, до {campusConfig.maxUploadMb} МБ)
              </span>

              {photoPreviewUrl ? (
                <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                  <img
                    src={photoPreviewUrl}
                    alt="Предпросмотр загруженного фото"
                    className="w-full aspect-[16/10] object-cover"
                  />
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    aria-label="Удалить фото"
                    className="absolute top-2 right-2 min-h-[40px] px-3 rounded-lg bg-white/95 border border-slate-300 text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Удалить</span>
                  </button>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center gap-1.5 min-h-[88px] p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer text-center">
                  <Upload className="w-4 h-4 text-slate-500" aria-hidden="true" />
                  <span className="text-xs font-medium text-slate-700">
                    Прикрепить одно изображение
                  </span>
                  <span className="text-[11px] text-slate-500">
                    JPG, PNG или WebP
                  </span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoChange}
                    disabled={submitting || attachingId !== null}
                    className="sr-only"
                  />
                </label>
              )}

              {errors.photo && (
                <p className="mt-1 text-xs text-red-700">{errors.photo}</p>
              )}
            </div>

            {errors.submit && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                {errors.submit}
              </div>
            )}
          </div>

          <div className="p-4 pb-[calc(16px+env(safe-area-inset-bottom,0px))] md:pb-4 border-t border-slate-200 bg-white flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleClose}
              disabled={submitting || attachingId !== null}
              className="min-h-[48px] md:min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              disabled={submitting || attachingId !== null}
              className="flex-1 min-h-[48px] md:min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              {submitting
                ? 'Отправка...'
                : similarProblems.length > 0
                  ? 'Отправить как новое'
                  : 'Отправить обращение'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
