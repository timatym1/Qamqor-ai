# QAMQOR AI — Smart Campus & Civic Problem Intelligence (MVP)

Платформа регистрации, визуализации на карте, дедупликации и модерации проблем общественной среды в пределах одного университетского кампуса.

## Выбранная техническая основа (Foundation)

В текущем окружении выполнения (Node.js 22 + Vite, единый порт `3000`, без Docker и локального PostgreSQL) используется **Full-Stack TypeScript** архитектура:

- **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS v4 + `lucide-react`
- **Карта:** `leaflet@1.9.4` + `react-leaflet@5.0.0` + `react-leaflet-cluster@4.1.3` (OpenStreetMap тайлы)
- **Backend:** Express (`server.ts`, порт `3000`, `vite.middlewares` в dev и статика `dist/` в production)
- **База данных:** встроенный `node:sqlite` (локальный файл `./data/qamqor.db` в WAL-режиме; сущности `problems`, `reports`, `admins` с `CHECK`-ограничениями, внешними ключами и индексами)
- **Загрузка фото:** `multer` + проверка magic bytes (`JPG`, `PNG`, `WebP`) + изоляция имён (`UUID`) и пути сохранения
- **Безопасность:** `scrypt`-хеширование паролей, одноразовая первичная настройка администратора (`/api/admin/auth/bootstrap`) или `ADMIN_PASSCODE`, Bearer HMAC-SHA256 сессии, rate limiting
- **AI-модуль и дедупликация:** гибридный движок (`server/ai.ts`: локальная эвристика + геофильтр 120 м + синонимы/триграммы + `@google/genai` для неясных случаев с fallback на `«Другое»`)

## Структура проекта

```text
├── server.ts                  # Единая точка входа Express + Vite middleware + /uploads
├── server/
│   ├── config.ts              # Валидация конфигурации окружения
│   ├── db.ts                  # SQLite-схема, миграции, транзакции
│   ├── auth.ts                # scrypt-хеширование, Bearer HMAC-токены, requireAdmin
│   ├── upload.ts              # Multer + проверка magic bytes + безопасное удаление
│   ├── validation.ts          # Валидация обращений, координат и переходов статусов
│   ├── rateLimit.ts           # Sliding-window rate limiter
│   ├── ai.ts                  # AI-классификация и гибридный поиск дублей
│   └── routes/
│       ├── public.ts          # /api/problems, /api/problems/:id/reports, /api/ai/analyze
│       └── admin.ts           # /api/admin/* (auth, stats, moderation, merge/unmerge, dismiss)
├── scripts/
│   └── seed.ts                # Заполнение начальных тестовых данных кампуса
├── src/
│   ├── shared/types.ts        # Общие типы, категории, статусы и переходы
│   ├── components/            # Header, FilterSidebar, CampusMap, IssueDetailsDrawer, CreateReportDrawer, AdminPanel, ProblemsListView
│   ├── lib/                   # geo.ts, problemsApi.ts
│   └── App.tsx
└── tests/                     # Unit- и интеграционные тесты
```

## API Endpoints

- `GET /api/health` — статус сервера, БД и готовность API
- `GET /api/config` — публичная конфигурация карты кампуса и лимитов загрузки
- `GET /api/problems` — список публичных обращений (`?category=...&status=...&search=...`)
- `GET /api/problems/:id` — карточка проблемы и связанные сообщения (`reports`)
- `POST /api/ai/analyze` — подсказка категории и поиск похожих обращений поблизости
- `POST /api/problems` — создание обращения (`application/json` или `multipart/form-data` с полем `photo`)
- `POST /api/problems/:id/reports` — добавление подтверждающего `Report` к существующей проблеме
- `GET /api/admin/auth/status`, `POST /api/admin/auth/bootstrap`, `POST /api/admin/auth/login`
- `GET /api/admin/stats` (Bearer) — статистика по базе
- `GET /api/admin/problems`, `GET /api/admin/problems/:id` (Bearer)
- `PATCH /api/admin/problems/:id` (Bearer) — смена статуса/категории/скрытие
- `POST /api/admin/problems/:id/merge` и `POST /api/admin/problems/:id/unmerge` (Bearer) — объединение и разъединение дублей
- `POST /api/admin/duplicates/dismiss` (Bearer) — отклонение ложного совпадения дублей

## Локальный запуск

```bash
# 1. Установка зависимостей
npm install

# 2. Заполнение начальных тестовых данных кампуса (опционально)
npm run seed

# 3. Проверка типов, сборка и тесты
npm run lint
npm run build
npm test

# 4. Запуск в режиме разработки (http://localhost:3000)
npm run dev

# 5. Запуск production-сборки (после npm run build)
NODE_ENV=production npm start
```
