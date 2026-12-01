import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  MapPin,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {useEffect, useRef, useState, type ChangeEvent, type FormEvent} from 'react';
import {formatCoordinates, isWithinCampusRadius} from '../lib/geo.ts';
import {getCategoryLabel} from '../lib/i18n.ts';
import {
  analyzeProblemInput,
  analyzeReportImage,
  type DataSourceMode,
} from '../lib/problemsApi.ts';
import {
  PROBLEM_CATEGORIES,
  type AiCategorySuggestion,
  type AiImageAnalysis,
  type AiSmartAnalysis,
  type AppLanguage,
  type AttachReportPayload,
  type CreateProblemPayload,
  type DuplicateCandidate,
  type Problem,
  type ProblemCategory,
  type PublicCampusConfig,
} from '../shared/types.ts';
import {PriorityBadge, StatusBadge} from './StatusBadge.tsx';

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
  onDirtyChange?: (dirty: boolean) => void;
  dataSource: DataSourceMode;
  lang?: AppLanguage;
}

interface FormErrors {
  description?: string;
  title?: string;
  location?: string;
  photo?: string;
  submit?: string;
}

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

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
  onDirtyChange,
  dataSource,
  lang = 'ru',
}: CreateReportDrawerProps) {
  const [description, setDescription] = useState('');
  const [manualTitle, setManualTitle] = useState('');
  const [manualCategory, setManualCategory] = useState<ProblemCategory | ''>('');
  const [manualOverrideOpen, setManualOverrideOpen] = useState(false);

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
  const [aiAssistant, setAiAssistant] = useState<AiSmartAnalysis | null>(null);
  const [similarProblems, setSimilarProblems] = useState<DuplicateCandidate[]>([]);

  const [imageAiLoading, setImageAiLoading] = useState(false);
  const [imageAnalysis, setImageAnalysis] = useState<AiImageAnalysis | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  useEffect(() => {
    if (!open) {
      setDescription('');
      setManualTitle('');
      setManualCategory('');
      setManualOverrideOpen(false);
      setPhotoFile(null);
      setPhotoPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setErrors({});
      setCreatedProblem(null);
      setAttachedProblem(null);
      setAiSuggestion(null);
      setAiAssistant(null);
      setSimilarProblems([]);
      setImageAnalysis(null);
      setAttachingId(null);
      setMobileMapPicking(false);
    }
  }, [open]);

  useEffect(() => {
    if (!onDirtyChange) return;
    const isDirty =
      open &&
      !createdProblem &&
      !attachedProblem &&
      (description.trim().length > 0 ||
        manualTitle.trim().length > 0 ||
        manualCategory !== '' ||
        photoFile !== null);
    onDirtyChange(isDirty);
  }, [
    open,
    createdProblem,
    attachedProblem,
    description,
    manualTitle,
    manualCategory,
    photoFile,
    onDirtyChange,
  ]);

  // Automatic debounced AI synthesis: title, category, structured summary, priority, duplicates
  useEffect(() => {
    if (!open || createdProblem || attachedProblem || dataSource === 'demo') {
      return;
    }

    const trimmedDesc = description.trim();
    const trimmedTitle = manualTitle.trim();
    if (trimmedDesc.length < 5 && trimmedTitle.length < 3) {
      setAiSuggestion(null);
      setAiAssistant(null);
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
        category: manualCategory || undefined,
        latitude: validCoords?.lat,
        longitude: validCoords?.lng,
      })
        .then((res) => {
          if (cancelled) return;
          setAiSuggestion(res.categorization);
          setAiAssistant(res.assistant ?? null);
          setSimilarProblems(res.similarProblems);
        })
        .catch(() => {
          if (cancelled) return;
          setAiSuggestion(null);
          setAiAssistant(null);
        })
        .finally(() => {
          if (!cancelled) {
            setAiLoading(false);
          }
        });
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    open,
    createdProblem,
    attachedProblem,
    dataSource,
    description,
    manualTitle,
    manualCategory,
    pickedCoords,
    campusConfig,
  ]);

  if (!open) {
    return null;
  }

  const resetForm = () => {
    setDescription('');
    setManualTitle('');
    setManualCategory('');
    setManualOverrideOpen(false);
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setErrors({});
    setCreatedProblem(null);
    setAttachedProblem(null);
    setAiSuggestion(null);
    setAiAssistant(null);
    setSimilarProblems([]);
    setImageAnalysis(null);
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
        location:
          lang === 'en'
            ? 'Geolocation is unavailable. Pick a point on the map.'
            : 'Геолокация не поддерживается браузером. Укажите точку на карте.',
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
            location:
              lang === 'en'
                ? `Your location is outside ${campusConfig.campusName}. Pick a point on the map.`
                : `Координаты находятся за пределами кампуса (${campusConfig.campusName}). Укажите точку на карте.`,
          }));
          return;
        }
        onRequestCoords({lat: latitude, lng: longitude});
      },
      () => {
        setLocating(false);
        setErrors((prev) => ({
          ...prev,
          location:
            lang === 'en'
              ? 'Could not detect location. Tap the map instead.'
              : 'Не удалось определить геопозицию. Выберите точку на карте.',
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
        photo:
          lang === 'en'
            ? 'Only JPG, PNG, or WebP images are supported.'
            : 'Допустимы только изображения JPG, PNG или WebP.',
      }));
      e.target.value = '';
      return;
    }

    const maxBytes = campusConfig.maxUploadMb * 1024 * 1024;
    if (file.size > maxBytes) {
      setErrors((prev) => ({
        ...prev,
        photo:
          lang === 'en'
            ? `File exceeds ${campusConfig.maxUploadMb} MB limit.`
            : `Размер файла превышает лимит ${campusConfig.maxUploadMb} МБ.`,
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

    if (dataSource !== 'demo') {
      setImageAiLoading(true);
      setImageAnalysis(null);
      analyzeReportImage(file, manualTitle || aiAssistant?.generatedTitle, description)
        .then((res) => setImageAnalysis(res))
        .catch(() => setImageAnalysis(null))
        .finally(() => setImageAiLoading(false));
    }
  };

  const handleRemovePhoto = () => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setImageAnalysis(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const resolvedTitlePreview = manualTitle.trim() || aiAssistant?.generatedTitle || '';
  const resolvedCategoryPreview: ProblemCategory | undefined =
    manualCategory ||
    (imageAnalysis?.aiAvailable && aiSuggestion?.confidence === 'low'
      ? imageAnalysis.suggestedCategory
      : aiSuggestion?.suggestedCategory);

  const validate = (): FormErrors => {
    const nextErrors: FormErrors = {};
    const trimmedDesc = description.trim();
    const trimmedManualTitle = manualTitle.trim();

    if (trimmedDesc.length < 10) {
      nextErrors.description =
        lang === 'en'
          ? 'Describe the issue in at least 10 characters.'
          : 'Опишите суть проблемы (минимум 10 символов).';
    } else if (trimmedDesc.length > 1000) {
      nextErrors.description =
        lang === 'en'
          ? 'Description must be under 1000 characters.'
          : 'Описание не должно превышать 1000 символов.';
    }

    if (trimmedManualTitle.length > 0 && trimmedManualTitle.length < 5) {
      nextErrors.title =
        lang === 'en'
          ? 'Custom title must be at least 5 characters (or leave blank for AI).'
          : 'Свой заголовок — от 5 символов (либо оставьте пустым для AI).';
    }

    if (!pickedCoords) {
      nextErrors.location =
        lang === 'en'
          ? 'Select a point on the map or use geolocation.'
          : 'Укажите место на карте или используйте геолокацию.';
    } else if (!isWithinCampusRadius(pickedCoords.lat, pickedCoords.lng, campusConfig)) {
      nextErrors.location =
        lang === 'en'
          ? `Selected point is outside campus bounds (${campusConfig.radiusMeters} m).`
          : `Выбранная точка выходит за границы кампуса (${campusConfig.radiusMeters} м).`;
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

    if (!pickedCoords) {
      return;
    }

    setSubmitting(true);
    setErrors({});

    try {
      const created = await onSubmitReport({
        title: resolvedTitlePreview || undefined,
        description: description.trim(),
        category: resolvedCategoryPreview,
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
            : lang === 'en'
              ? 'Failed to submit issue. Please try again.'
              : 'Не удалось отправить обращение. Попробуйте снова.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmExisting = async (candidate: DuplicateCandidate) => {
    const trimmedDesc = description.trim();
    const nextErrors: FormErrors = {};

    if (trimmedDesc.length < 10) {
      nextErrors.description =
        lang === 'en'
          ? 'Add at least 10 characters to confirm this issue.'
          : 'Для подтверждения напишите минимум 10 символов.';
    }
    if (!pickedCoords) {
      nextErrors.location =
        lang === 'en'
          ? 'Select a point on the map.'
          : 'Укажите точку на карте.';
    } else if (!isWithinCampusRadius(pickedCoords.lat, pickedCoords.lng, campusConfig)) {
      nextErrors.location =
        lang === 'en'
          ? `Selected point is outside campus bounds (${campusConfig.radiusMeters} m).`
          : `Точка выходит за границы кампуса (${campusConfig.radiusMeters} м).`;
    }

    if (Object.keys(nextErrors).length > 0 || !pickedCoords) {
      setErrors((prev) => ({...prev, ...nextErrors}));
      return;
    }

    setAttachingId(candidate.problem.id);
    setErrors({});

    try {
      const updated = await onAttachReport(candidate.problem.id, {
        description: trimmedDesc,
        category: resolvedCategoryPreview || candidate.problem.category,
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
            : lang === 'en'
              ? 'Failed to attach confirmation.'
              : 'Не удалось прикрепить подтверждение.',
      });
    } finally {
      setAttachingId(null);
    }
  };

  if (mobileMapPicking) {
    return (
      <div className="md:hidden fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom,0px))] z-[700] bg-white border border-slate-200 rounded-2xl px-4 py-3.5 shadow-xl flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-900">
            {lang === 'en' ? 'Pick point on map' : 'Выбор места на карте'}
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 truncate">
            {pickedCoords
              ? formatCoordinates(pickedCoords.lat, pickedCoords.lng)
              : lang === 'en'
                ? 'Tap map to place pin'
                : 'Нажмите на карту'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMapPicking(false)}
          className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Check className="w-4 h-4" aria-hidden="true" />
          <span>{lang === 'en' ? 'Done' : 'Готово'}</span>
        </button>
      </div>
    );
  }

  const completedProblem = attachedProblem ?? createdProblem;

  return (
    <div
      role="dialog"
      aria-label={lang === 'en' ? 'New Report' : 'Новое обращение'}
      className="fixed inset-0 md:inset-x-auto md:top-14 md:right-0 md:bottom-0 md:w-[430px] z-[700] bg-white md:border-l border-slate-200 shadow-2xl flex flex-col"
    >
      <div className="h-14 px-4 md:px-5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0 bg-white">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleClose}
            aria-label={lang === 'en' ? 'Back to map' : 'Назад к карте'}
            className="md:hidden min-h-[44px] min-w-[44px] -ml-2 inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-base font-semibold text-slate-900 truncate">
            {lang === 'en' ? 'Report an Issue' : 'Сообщить о проблеме'}
          </h2>
        </div>

        <button
          type="button"
          onClick={handleClose}
          aria-label={lang === 'en' ? 'Close' : 'Закрыть'}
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
                  ? lang === 'en'
                    ? 'Confirmation added'
                    : 'Подтверждение добавлено'
                  : lang === 'en'
                    ? 'Issue submitted'
                    : 'Обращение отправлено'}
              </span>
            </div>
            <h3 className="text-base font-semibold text-slate-900">
              {completedProblem.title}
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              {attachedProblem
                ? lang === 'en'
                  ? `Linked to the existing issue (${completedProblem.report_count} confirmations total).`
                  : `Сообщение прикреплено к существующей проблеме (всего подтверждений: ${completedProblem.report_count}).`
                : lang === 'en'
                  ? `Category: ${getCategoryLabel(completedProblem.category, lang)} · Status: ${completedProblem.status}.`
                  : `Категория «${completedProblem.category}» · Статус «${completedProblem.status}».`}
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
              {lang === 'en' ? 'View on map' : 'Открыть на карте'}
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[48px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {lang === 'en' ? 'Close' : 'Закрыть'}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto overscroll-contain p-4 md:p-5 space-y-5">
            {/* Step 1: Single freeform problem description */}
            <div>
              <label
                htmlFor="report-description"
                className="block text-xs font-semibold text-slate-800 mb-1.5"
              >
                {lang === 'en'
                  ? 'Describe the issue in your own words'
                  : 'Что произошло?'}
              </label>
              <textarea
                id="report-description"
                rows={4}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  if (errors.description) {
                    setErrors((prev) => ({...prev, description: undefined}));
                  }
                }}
                placeholder={
                  lang === 'en'
                    ? 'For example: street lamp near the library has been out for several days'
                    : 'Например: возле библиотеки уже несколько дней не работает фонарь'
                }
                disabled={submitting || attachingId !== null}
                maxLength={1000}
                className={`w-full p-3 text-base md:text-sm bg-white border rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 resize-y leading-relaxed ${
                  errors.description
                    ? 'border-red-600 focus:border-red-600 focus:ring-red-600/15'
                    : 'border-slate-300 focus:border-blue-700 focus:ring-blue-700/15'
                }`}
              />
              <p className="mt-1.5 text-[11px] text-slate-500">
                {lang === 'en'
                  ? 'AI automatically sets title, category, and priority from your text.'
                  : 'AI сам подберёт заголовок, категорию и приоритет по вашему тексту.'}
              </p>
              {errors.description && (
                <p className="mt-1 text-xs text-red-700">{errors.description}</p>
              )}
            </div>

            {/* Step 2: Map Location */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-semibold text-slate-800">
                  {lang === 'en' ? 'Location on campus' : 'Место на карте'}
                </span>
                <button
                  type="button"
                  onClick={handleUseGeolocation}
                  disabled={submitting || locating || attachingId !== null}
                  className="min-h-[36px] px-2 -mr-2 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {locating
                      ? lang === 'en'
                        ? 'Locating...'
                        : 'Определение...'
                      : lang === 'en'
                        ? 'Use my location'
                        : 'Моё местоположение'}
                  </span>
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
                      {lang === 'en'
                        ? 'Click the map to place a pin'
                        : 'Нажмите на карту, чтобы выбрать точку'}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setMobileMapPicking(true)}
                  className="md:hidden w-full min-h-[44px] px-3 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                  <span>{lang === 'en' ? 'Pick on map' : 'Выбрать на карте'}</span>
                </button>
              </div>

              {errors.location && (
                <p className="mt-1 text-xs text-red-700">{errors.location}</p>
              )}
            </div>

            {/* Step 3: Optional Photo */}
            <div>
              <span className="block text-xs font-semibold text-slate-800 mb-1.5">
                {lang === 'en'
                  ? `Photo (optional, up to ${campusConfig.maxUploadMb} MB)`
                  : `Фото (необязательно, до ${campusConfig.maxUploadMb} МБ)`}
              </span>

              {photoPreviewUrl ? (
                <div className="space-y-2">
                  <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                    <img
                      src={photoPreviewUrl}
                      alt={lang === 'en' ? 'Uploaded photo preview' : 'Предпросмотр фото'}
                      className="w-full aspect-[16/10] object-cover"
                    />
                    <button
                      type="button"
                      onClick={handleRemovePhoto}
                      aria-label={lang === 'en' ? 'Remove photo' : 'Удалить фото'}
                      className="absolute top-2 right-2 min-h-[40px] px-3 rounded-lg bg-white/95 border border-slate-300 text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{lang === 'en' ? 'Remove' : 'Удалить'}</span>
                    </button>
                  </div>

                  {imageAiLoading && (
                    <div className="text-[11px] text-slate-500 inline-flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                      <span>
                        {lang === 'en' ? 'Inspecting photo context...' : 'Проверка фото...'}
                      </span>
                    </div>
                  )}

                  {imageAnalysis && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {imageAnalysis.contextSummary}
                      </p>
                      {imageAnalysis.matchesDescription === false && (
                        <p className="text-[11px] text-amber-800">
                          {lang === 'en'
                            ? 'The photo may differ from your text description.'
                            : 'Фото может отличаться от описания — проверьте детали.'}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <label className="flex items-center justify-center gap-2 min-h-[52px] px-4 py-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer text-xs font-medium text-slate-700">
                  <Upload className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                  <span>
                    {lang === 'en' ? 'Attach a photo' : 'Прикрепить фото'}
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

            {/* Automatic AI Preview */}
            {(aiLoading || aiSuggestion || aiAssistant) && (
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <Sparkles className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                    <span>{lang === 'en' ? 'AI Draft Preview' : 'AI-предпросмотр'}</span>
                  </span>
                  {aiLoading ? (
                    <span className="text-[11px] text-slate-400">
                      {lang === 'en' ? 'Analyzing...' : 'Определение...'}
                    </span>
                  ) : aiAssistant ? (
                    <PriorityBadge level={aiAssistant.suggestedPriority} lang={lang} compact />
                  ) : null}
                </div>

                {(resolvedTitlePreview || resolvedCategoryPreview) && (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    {resolvedTitlePreview && (
                      <div>
                        <div className="text-[11px] text-slate-500">
                          {lang === 'en' ? 'Title' : 'Заголовок'}
                        </div>
                        <div className="mt-0.5 text-sm font-semibold text-slate-900 leading-snug">
                          {resolvedTitlePreview}
                        </div>
                      </div>
                    )}

                    {resolvedCategoryPreview && (
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80">
                        <span className="text-[11px] text-slate-500">
                          {lang === 'en' ? 'Category' : 'Категория'}
                        </span>
                        <span className="font-medium text-slate-800">
                          {getCategoryLabel(resolvedCategoryPreview, lang)}
                        </span>
                      </div>
                    )}

                    {aiAssistant?.structuredDescription &&
                      aiAssistant.structuredDescription !== description.trim() && (
                        <div className="pt-1.5 border-t border-slate-200/80">
                          <div className="text-[11px] text-slate-500">
                            {lang === 'en' ? 'Structured summary' : 'Формулировка'}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-700 leading-relaxed">
                            {aiAssistant.structuredDescription}
                          </p>
                        </div>
                      )}
                  </div>
                )}

                {aiAssistant && aiAssistant.missingInformation.length > 0 && (
                  <div className="flex items-start gap-2 text-[11px] text-amber-800 bg-amber-50/70 border border-amber-200/80 rounded-lg px-3 py-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {lang === 'en' ? 'Optional detail: ' : 'Можно уточнить: '}
                      {aiAssistant.missingInformation[0].toLowerCase()}
                    </span>
                  </div>
                )}

                {/* Discreet optional manual override */}
                <div>
                  <button
                    type="button"
                    onClick={() => setManualOverrideOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer py-1"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {lang === 'en'
                        ? 'Edit title or category manually'
                        : 'Изменить название или категорию вручную'}
                    </span>
                    {manualOverrideOpen ? (
                      <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>

                  {manualOverrideOpen && (
                    <div className="mt-2.5 space-y-3 p-3 rounded-xl border border-slate-200 bg-white">
                      <div>
                        <label
                          htmlFor="report-manual-title"
                          className="block text-[11px] font-medium text-slate-600 mb-1"
                        >
                          {lang === 'en' ? 'Custom title (optional)' : 'Заголовок (необязательно)'}
                        </label>
                        <input
                          id="report-manual-title"
                          type="text"
                          value={manualTitle}
                          onChange={(e) => {
                            setManualTitle(e.target.value);
                            if (errors.title) setErrors((prev) => ({...prev, title: undefined}));
                          }}
                          placeholder={aiAssistant?.generatedTitle || ''}
                          maxLength={100}
                          className="w-full min-h-[40px] px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                        />
                        {errors.title && (
                          <p className="mt-1 text-xs text-red-700">{errors.title}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="report-manual-category"
                          className="block text-[11px] font-medium text-slate-600 mb-1"
                        >
                          {lang === 'en' ? 'Category' : 'Категория'}
                        </label>
                        <select
                          id="report-manual-category"
                          value={manualCategory || resolvedCategoryPreview || ''}
                          onChange={(e) =>
                            setManualCategory(e.target.value as ProblemCategory | '')
                          }
                          className="w-full min-h-[40px] px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-blue-700"
                        >
                          <option value="">
                            {lang === 'en' ? 'Auto-detect with AI' : 'Определить автоматически'}
                          </option>
                          {PROBLEM_CATEGORIES.map((item) => (
                            <option key={item} value={item}>
                              {getCategoryLabel(item, lang)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Nearby Duplicates */}
            {similarProblems.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/60 p-3.5 space-y-2.5">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900">
                    {lang === 'en'
                      ? `Similar issues nearby (${similarProblems.length})`
                      : `Похожие обращения рядом (${similarProblems.length})`}
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-600 leading-relaxed">
                    {lang === 'en'
                      ? 'Confirm an existing issue instead of creating a duplicate.'
                      : 'Если это та же проблема — подтвердите её в один клик.'}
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
                            ~{candidate.distanceMeters} м ·{' '}
                            {lang === 'en' ? 'reports' : 'подтв.'}: {candidate.problem.report_count}
                          </div>
                        </div>
                        <StatusBadge status={candidate.problem.status} lang={lang} />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={submitting || attachingId !== null}
                          onClick={() => void handleConfirmExisting(candidate)}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {attachingId === candidate.problem.id
                              ? lang === 'en'
                                ? 'Saving...'
                                : 'Сохранение...'
                              : lang === 'en'
                                ? 'Confirm this issue'
                                : 'Подтвердить эту проблему'}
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
                          className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{lang === 'en' ? 'Open' : 'Открыть'}</span>
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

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
              {lang === 'en' ? 'Cancel' : 'Отмена'}
            </button>
            <button
              type="submit"
              disabled={submitting || attachingId !== null}
              className="flex-1 min-h-[48px] md:min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              {submitting
                ? lang === 'en'
                  ? 'Submitting...'
                  : 'Отправка...'
                : similarProblems.length > 0
                  ? lang === 'en'
                    ? 'Submit as new'
                    : 'Отправить как новое'
                  : lang === 'en'
                    ? 'Submit issue'
                    : 'Отправить'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
