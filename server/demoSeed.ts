import crypto from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import type {Request} from 'express';
import type {ProblemCategory, ProblemStatus} from '../src/shared/types.ts';
import {analyzePriority} from './ai.ts';
import {serverConfig} from './config.ts';
import {runInTransaction} from './db.ts';

export const DEMO_STUDENT_USER_ID = 'demo-student-user';

export function isDemoRequest(req: Request): boolean {
  return serverConfig.demoModeEnabled && req.headers['x-qamqor-demo'] === '1';
}

interface DemoSeedSpec {
  id: string;
  title: string;
  description: string;
  category: ProblemCategory;
  latitude: number;
  longitude: number;
  status: ProblemStatus;
  photo_url: string | null;
  report_count: number;
  createdHoursAgo: number;
  updatedHoursAgo: number;
  resolvedHoursAfterCreate?: number;
  byDemoStudent?: boolean;
  extraNotes?: string[];
}

function buildDemoSpecs(): DemoSeedSpec[] {
  return [
    {
      id: 'demo-p-1',
      title: 'Не работает уличный фонарь у главного входа',
      description:
        'Вечером перед центральным крыльцом учебного корпуса A не горит основной уличный фонарь. Подход к ступеням остаётся тёмным после 18:00.',
      category: 'Освещение',
      latitude: 43.20795,
      longitude: 76.66965,
      status: 'Подтверждено',
      photo_url: '/demo/broken-lamp.svg',
      report_count: 3,
      createdHoursAgo: 52,
      updatedHoursAgo: 18,
      byDemoStudent: true,
      extraNotes: [
        'Вчера вечером здесь снова было полностью темно, студенты светят телефонами.',
        'Подтверждаю: лампа мигала пару дней и окончательно погасла.',
      ],
    },
    {
      id: 'demo-p-1-dup',
      title: 'Погасло освещение перед центральным крыльцом корпуса A',
      description:
        'У главного входа в корпус A перегорел уличный фонарь, участок перед лестницей совсем без освещения в вечернее время.',
      category: 'Освещение',
      latitude: 43.20799,
      longitude: 76.66971,
      status: 'Новое',
      photo_url: null,
      report_count: 1,
      createdHoursAgo: 4,
      updatedHoursAgo: 4,
    },
    {
      id: 'demo-p-2',
      title: 'Просела тротуарная плитка возле библиотеки',
      description:
        'На пешеходной дорожке у входа в библиотеку образовалась яма из-за просевшей брусчатки. После дождя здесь стоит глубокая лужа.',
      category: 'Инфраструктура',
      latitude: 43.20825,
      longitude: 76.67035,
      status: 'Передано',
      photo_url: '/demo/damaged-pavement.svg',
      report_count: 4,
      createdHoursAgo: 96,
      updatedHoursAgo: 26,
      extraNotes: [
        'После дождя невозможно пройти к библиотеке, не наступив в воду.',
        'Край плитки шатается, легко споткнуться.',
        'Подтверждаю проблему на дорожке перед библиотекой.',
      ],
    },
    {
      id: 'demo-p-2-dup',
      title: 'Яма на дорожке из брусчатки у входа в библиотеку',
      description:
        'Перед библиотекой провалилась тротуарная плитка на ширину половины дорожки, собирается вода.',
      category: 'Инфраструктура',
      latitude: 43.20829,
      longitude: 76.67041,
      status: 'На проверке',
      photo_url: null,
      report_count: 1,
      createdHoursAgo: 9,
      updatedHoursAgo: 7,
    },
    {
      id: 'demo-p-3',
      title: 'Скользкие ступени на лестнице к общежитию',
      description:
        'На внешней лестнице между учебным блоком и общежитием образовалась наледь, отсутствует противоскользящее покрытие.',
      category: 'Безопасность общественной среды',
      latitude: 43.20715,
      longitude: 76.67055,
      status: 'На проверке',
      photo_url: null,
      report_count: 2,
      createdHoursAgo: 14,
      updatedHoursAgo: 10,
      byDemoStudent: true,
      extraNotes: ['Утром уже поскользнулся студент, срочно нужна посыпка или накладки.'],
    },
    {
      id: 'demo-p-4',
      title: 'Переполнены урны рядом с северной остановкой кампуса',
      description:
        'Возле северного выхода у остановочного павильона мусорные контейнеры полностью заполнены, отходы разносит ветер.',
      category: 'Чистота / мусор',
      latitude: 43.20865,
      longitude: 76.6691,
      status: 'Новое',
      photo_url: null,
      report_count: 2,
      createdHoursAgo: 6,
      updatedHoursAgo: 5,
      extraNotes: ['Обе урны у остановки переполнены с утра.'],
    },
    {
      id: 'demo-p-5',
      title: 'Не работает кнопка вызова охраны на южных воротах',
      description:
        'Домофон и переговорная панель на калитке со стороны парковки не реагируют на нажатие, индикатор питания не горит.',
      category: 'Безопасность общественной среды',
      latitude: 43.20695,
      longitude: 76.6699,
      status: 'Подтверждено',
      photo_url: null,
      report_count: 3,
      createdHoursAgo: 74,
      updatedHoursAgo: 32,
      extraNotes: [
        'Вечером калитка осталась заблокированной без связи с постом.',
        'Подтверждаю, кнопка вызова по-прежнему не отвечает.',
      ],
    },
    {
      id: 'demo-p-6',
      title: 'Протекает питьевой фонтанчик на первом этаже корпуса C',
      description:
        'Под кулером и краном у аудитории C104 постоянно капает вода на кафель, образуется скользкий участок.',
      category: 'Инфраструктура',
      latitude: 43.2076,
      longitude: 76.66985,
      status: 'Передано',
      photo_url: null,
      report_count: 2,
      createdHoursAgo: 120,
      updatedHoursAgo: 44,
      extraNotes: ['Положили бумажные полотенца, но вода продолжает течь.'],
    },
    {
      id: 'demo-p-7',
      title: 'Сломана скамейка во внутреннем дворе кампуса',
      description:
        'У деревянной скамейки на центральной аллее ослаблены крепления и треснула одна из досок сиденья.',
      category: 'Инфраструктура',
      latitude: 43.20755,
      longitude: 76.66925,
      status: 'Решено',
      photo_url: null,
      report_count: 2,
      createdHoursAgo: 150,
      updatedHoursAgo: 132,
      resolvedHoursAfterCreate: 18,
      byDemoStudent: true,
      extraNotes: ['Подтверждаю, болты справа полностью выкручены.'],
    },
    {
      id: 'demo-p-8',
      title: 'Тусклое освещение в переходе между корпусами B и C',
      description:
        'В крытой галерее перегорели три потолочных светильника, вечером видимость сильно снижена.',
      category: 'Освещение',
      latitude: 43.20778,
      longitude: 76.67005,
      status: 'Решено',
      photo_url: null,
      report_count: 1,
      createdHoursAgo: 210,
      updatedHoursAgo: 204,
      resolvedHoursAfterCreate: 6,
    },
    {
      id: 'demo-p-9',
      title: 'Скопились картонные коробки за точкой питания',
      description:
        'Возле служебного входа столовой оставлены пустые коробки и мешки с отходами вне контейнерной площадки.',
      category: 'Чистота / мусор',
      latitude: 43.20838,
      longitude: 76.66945,
      status: 'Решено',
      photo_url: null,
      report_count: 2,
      createdHoursAgo: 280,
      updatedHoursAgo: 244,
      resolvedHoursAfterCreate: 36,
      extraNotes: ['Коробки перекрывают часть прохода к велопарковке.'],
    },
    {
      id: 'demo-p-10',
      title: 'Нечитаемая табличка с расписанием автобусов на остановке',
      description:
        'Информационный стенд у кампуса выцвел на солнце, маршруты и время отправления шаттлов почти не видны.',
      category: 'Другое',
      latitude: 43.20872,
      longitude: 76.66922,
      status: 'Отклонено',
      photo_url: null,
      report_count: 1,
      createdHoursAgo: 240,
      updatedHoursAgo: 216,
    },
  ];
}

function seedDemoRows(db: DatabaseSync): {seededProblems: number; seededReports: number} {
  const nowMs = Date.now();
  const specs = buildDemoSpecs();

  // Ensure Demo Student user exists in is_demo = 1 scope
  const userCreatedAt = new Date(nowMs - 14 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO users (id, display_name, anonymous_mode, preferred_language, is_demo, created_at)
     VALUES (?, ?, 1, 'ru', 1, ?)`,
  ).run(DEMO_STUDENT_USER_ID, 'Студент #DEMO', userCreatedAt);

  const insertProblem = db.prepare(
    `INSERT INTO problems (
      id, title, description, category, latitude, longitude, status,
      photo_url, report_count, merged_into_id, is_hidden,
      creator_user_id, ai_summary, priority_level, priority_reasons, resolved_at,
      is_demo, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  );

  const insertReport = db.prepare(
    `INSERT INTO reports (
      id, problem_id, original_problem_id, description, category, latitude, longitude,
      user_reference, user_id, photo_url, moderation_status, is_demo, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
  );

  const insertEvent = db.prepare(
    `INSERT INTO problem_events (
      id, problem_id, event_type, actor_role, actor_id, old_status, new_status, note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  let totalReports = 0;

  for (const item of specs) {
    const createdAt = new Date(nowMs - item.createdHoursAgo * 60 * 60 * 1000).toISOString();
    const updatedAt = new Date(nowMs - item.updatedHoursAgo * 60 * 60 * 1000).toISOString();
    const resolvedAt =
      item.status === 'Решено'
        ? new Date(
            Date.parse(createdAt) + (item.resolvedHoursAfterCreate ?? 12) * 60 * 60 * 1000,
          ).toISOString()
        : null;

    const priority = analyzePriority({
      title: item.title,
      description: item.description,
      category: item.category,
      reportCount: item.report_count,
    });

    const aiSummary =
      item.description.length > 130
        ? `${item.description.slice(0, 127).trim()}...`
        : item.description;

    const creatorUserId = item.byDemoStudent ? DEMO_STUDENT_USER_ID : null;

    insertProblem.run(
      item.id,
      item.title,
      item.description,
      item.category,
      item.latitude,
      item.longitude,
      item.status,
      item.photo_url,
      item.report_count,
      null,
      0,
      creatorUserId,
      aiSummary,
      priority.level,
      JSON.stringify(priority.reasons),
      resolvedAt,
      createdAt,
      resolvedAt ?? updatedAt,
    );

    for (let i = 0; i < item.report_count; i++) {
      const reportTime = new Date(Date.parse(createdAt) + i * 90 * 60 * 1000).toISOString();
      const extraDesc =
        item.extraNotes?.[i - 1] ?? `Подтверждаю актуальность проблемы: ${item.title}.`;
      const modStatus =
        item.status === 'Отклонено'
          ? 'hidden'
          : item.status === 'Новое' || item.status === 'На проверке'
            ? 'pending'
            : 'approved';

      insertReport.run(
        crypto.randomUUID(),
        item.id,
        item.id,
        i === 0 ? item.description : extraDesc,
        item.category,
        item.latitude,
        item.longitude,
        'DEMO',
        i === 0 ? creatorUserId : null,
        i === 0 ? item.photo_url : null,
        modStatus,
        reportTime,
      );
      totalReports += 1;
    }

    insertEvent.run(
      crypto.randomUUID(),
      item.id,
      'created',
      'user',
      creatorUserId,
      null,
      'Новое',
      'Обращение зарегистрировано на карте кампуса',
      createdAt,
    );

    if (item.report_count > 1) {
      insertEvent.run(
        crypto.randomUUID(),
        item.id,
        'report_attached',
        'user',
        null,
        'Новое',
        'Новое',
        `Добавлены подтверждения участников (всего: ${item.report_count})`,
        new Date(Date.parse(createdAt) + 60 * 60 * 1000).toISOString(),
      );
    }

    if (item.status !== 'Новое') {
      const transitionAt = resolvedAt ?? updatedAt;
      const transitionNote =
        item.status === 'Отклонено'
          ? 'Статус обновлён: «Новое» → «Отклонено» (требуется уточнение у транспортной службы)'
          : `Статус обновлён: «Новое» → «${item.status}»`;

      insertEvent.run(
        crypto.randomUUID(),
        item.id,
        'status_changed',
        'moderator',
        'demo-admin',
        'Новое',
        item.status,
        transitionNote,
        transitionAt,
      );
    }
  }

  return {seededProblems: specs.length, seededReports: totalReports};
}

export function ensureDemoSeeded(db: DatabaseSync): void {
  const row = db
    .prepare('SELECT COUNT(*) AS cnt FROM problems WHERE is_demo = 1')
    .get() as {cnt: number};
  if (row.cnt > 0) {
    return;
  }

  runInTransaction(db, () => {
    const again = db
      .prepare('SELECT COUNT(*) AS cnt FROM problems WHERE is_demo = 1')
      .get() as {cnt: number};
    if (again.cnt === 0) {
      seedDemoRows(db);
    }
  });
}

export function resetDemoDataset(db: DatabaseSync): {
  seededProblems: number;
  seededReports: number;
} {
  return runInTransaction(db, () => {
    db.exec(`
      DELETE FROM problem_events
      WHERE problem_id IN (SELECT id FROM problems WHERE is_demo = 1);

      DELETE FROM duplicate_dismissals
      WHERE problem_a_id IN (SELECT id FROM problems WHERE is_demo = 1)
         OR problem_b_id IN (SELECT id FROM problems WHERE is_demo = 1);

      DELETE FROM reports WHERE is_demo = 1;
      DELETE FROM problems WHERE is_demo = 1;
      DELETE FROM users WHERE is_demo = 1;
    `);

    return seedDemoRows(db);
  });
}
