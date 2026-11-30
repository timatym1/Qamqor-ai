# Changelog

## v0.5.0 — Mobile-First UX/UI Redesign & Product Polish (2026-11-30)

- Переосмыслена мобильная и планшетная архитектура экрана карты (`< 1024px`):
  - Убрано верхнее hamburger-меню в `Header.tsx`; добавлена компактная нижняя панель навигации `MobileBottomNav.tsx` (`Карта`, `Список`, `Модерация`) с поддержкой `safe-area-inset-bottom` и touch-зонами `>= 44px`.
  - Внедрён интерактивный Bottom Sheet `MobileIssuesSheet.tsx` с тремя состояниями (`PEEK / HALF / FULL`), поддержкой drag-жестов и кнопкой быстрого раскрытия списка прямо поверх карты.
  - Перенесён плавающий поиск и кнопка фильтров карты на компактную верхнюю панель (`App.tsx`) и добавлен `MobileFilterSheet.tsx` на базе `vaul` (`MIT`).
  - Размещена единственная основная кнопка `«Сообщить о проблеме»` в thumb-зоне над Bottom Sheet и нижней навигацией, автоматически скрывающаяся при раскрытии списка или открытии карточки.
- Переработаны контролы карты (`CampusMap.tsx`) по паттерну `shadcn-map`: отключён дефолтный Leaflet zoom в левом верхнем углу (устранена коллизия с фильтрами), добавлены стилизованные кнопки `+ / −` и «Центр кампуса» справа с автоматическим сдвигом при открытии правой панели на desktop (`1024px+`) и `44x44px` hit-зонами на mobile.
- Адаптированы `CreateReportDrawer.tsx` (полноэкранный mobile-сценарий создания обращения, `16px` поля без iOS auto-zoom, компактный режим выбора точки на карте) и `IssueDetailsDrawer.tsx` (свайпаемый `vaul` bottom sheet на mobile/tablet, `420px` инспектор на desktop).
- Оптимизированы `FilterSidebar.tsx` (компактные селекты для большего пространства под список), `ProblemsListView.tsx` (встроенные поиск и фильтры) и `AdminPanel.tsx` (карточный вид без горизонтального скролла на `< 768px` и мобильный экран инспектора с кнопкой возврата).
- Проведена инструментальная проверка в headless Chromium на всех 7 целевых разрешениях (`320px`, `360px`, `390px`, `430px`, `768px`, `1024px`, `1440px`) без переполнений и пересечений элементов.

## v0.4.1 — Pre-Demo Technical Audit & Stability Fixes (2026-11-30)

- Исправлен `z-index` мобильного фильтра (`FilterSidebar.tsx`: `z-[700]` вместо `z-40`), чтобы боковая панель не перекрывалась контролами карты Leaflet.
- Исправлен сброс состояния формы создания обращения (`CreateReportDrawer.tsx`) при внешнем закрытии окна (`mobileMapPicking` и экран подтверждения больше не «залипают» между открытиями).
- Добавлена корректная обработка истёкшей админ-сессии (`401` через `ApiError` в `src/lib/problemsApi.ts` и `AdminPanel.tsx`) и защита от гонки запросов при быстром переключении строк в инспекторе.
- Разделены empty-состояния при пустой БД и при активных фильтрах (`FilterSidebar.tsx`, `ProblemsListView.tsx`).
- Усилена проверка `env-admin` в `server/auth.ts`, исключены решённые проблемы (`«Решено»`) из активных дублей в `server/ai.ts`, добавлено выравнивание вложенных `merged_into_id` в `server/routes/admin.ts` и регрессионные тесты (`tests/audit-regressions.test.ts`).

## v0.4.0 — AI Categorization & Duplicate Detection (2026-11-30)

- Реализована двухэтапная AI-классификация обращений (`server/ai.ts`): быстрая локальная эвристика по ключевым словам + вспомогательный вызов Gemini (`gemini-4-hydrogen`, таймаут 4.5 с, строгая JSON-схема), с обязательным fallback на `«Другое»` при низкой уверенности или недоступности API.
- Реализован гибридный поиск потенциальных дублей (`findPotentialDuplicates`): геофильтр (радиус `120 м`), нормализация и синонимические концепт-группы (RU/KZ/EN), триграммное сходство, учёт категории и точечная проверка пограничных случаев.
- Добавлены эндпоинты `POST /api/ai/analyze`, `POST /api/problems/:id/reports` (группировка подтверждающих `Report` внутри существующей `Problem` без дублирования маркера на карте), `POST /api/admin/problems/:id/unmerge` и `POST /api/admin/duplicates/dismiss`.
- Обновлены `CreateReportDrawer`, `IssueDetailsDrawer` и `AdminPanel`: неблокирующие подсказки категории и похожих проблем, подтверждение существующей проблемы в один клик, просмотр связанных сообщений и панель модерации потенциальных дублей с объединением, разъединением и отклонением ложных срабатываний.
- Добавлены unit- и интеграционные тесты (`tests/ai-and-duplicates.test.ts`).

## v0.3.0 — Backend, Database & Moderation API (2026-11-30)

- Расширена SQLite-схема (`server/db.ts`): таблицы `problems`, `reports` (включая `category`, `latitude`, `longitude`) и `admins` с `CHECK`-ограничениями, внешними ключами и индексами.
- Реализована валидация (`server/validation.ts`): обязательные поля, георадиус кампуса, допустимые переходы статусов и проверка изображений по magic bytes (`JPG`/`PNG`/`WebP`).
- Реализована защита административных маршрутов (`server/auth.ts`): `scrypt`-хеширование паролей, одноразовый bootstrap первого администратора (или `ADMIN_PASSCODE`), Bearer HMAC-сессии и rate limiting (`server/rateLimit.ts`).
- Реализованы публичные и административные маршруты (`server/routes/public.ts`, `server/routes/admin.ts`), загрузка фото (`server/upload.ts`) и транзакционное объединение дублей.
- Frontend подключён к реальному REST API (`src/lib/problemsApi.ts`, `src/components/AdminPanel.tsx`, `src/App.tsx`); добавлен `scripts/seed.ts` (`npm run seed`) и интеграционные тесты (`tests/backend-api.test.ts`).

## v0.2.0 — Frontend MVP UI (2026-11-30)

- Реализован адаптивный layout (desktop / tablet / mobile) с 3-зонным Header и mobile bottom sheet.
- Реализована интерактивная карта кампуса (`CampusMap`) на Leaflet + React-Leaflet + `react-leaflet-cluster` с маркерами по категориям и статусам, кластеризацией, popup и выбором точки на карте.
- Реализована панель фильтрации и поиска (`FilterSidebar`) и список обращений (`ProblemsListView`) со всеми состояниями (`loading`, `empty`, `error`).
- Реализована форма создания обращения (`CreateReportDrawer`) с валидацией полей, радиусом кампуса, геолокацией, загрузкой фото и состоянием успешной отправки.
- Реализованы карточка проблемы (`IssueDetailsDrawer`) и предпросмотр админ-панели (`AdminPanelPreview`) поверх изолированного демо-слоя данных.
- Добавлены unit-тесты (`tests/frontend-logic.test.ts`).

## v0.1.0 — Technical Foundation (2026-11-30)

- Выбрана и адаптирована техническая основа: React 19 + TypeScript + Vite + Tailwind CSS v4 + Express (`server.ts`) + `node:sqlite`.
- Установлены совместимые картографические и AI-зависимости: `leaflet@1.9.4`, `react-leaflet@5.0.0`, `react-leaflet-cluster@4.1.3`, `@types/leaflet`, `@google/genai@3.6.1`.
- Создана минимальная структура `server/` (`config.ts`, `db.ts`, `ai.ts`) и `src/shared/types.ts` со схемой `problems`, `reports`, `admins`.
- Настроены `.env.example`, `.gitignore`, `metadata.json`, `index.html`, `README.md`.
- Реализована стартовая оболочка карты кампуса и эндпоинты `/api/health` и `/api/config`.
