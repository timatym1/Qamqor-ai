import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import {createApp} from '../server.ts';
import {closeDb} from '../server/db.ts';
import type {
  AdminProblemDetail,
  AdminStats,
  AiAnalyzeResponse,
  AiModeratorAssistResponse,
  DemoResetResponse,
  DemoSessionResponse,
  InsightsResponse,
  Problem,
  PublicCampusConfig,
  UserProfileResponse,
} from '../src/shared/types.ts';

test('Demo Mode security separation: production mode blocks demo endpoints and demo tokens', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevDemoFlag = process.env.ENABLE_DEMO_MODE;

  delete process.env.ENABLE_DEMO_MODE;
  process.env.NODE_ENV = 'development';

  const app = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Mint a valid demo admin token while demo mode is enabled
    const demoAdminRes = await fetch(`${baseUrl}/api/demo/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'QAMQOR',
      },
      body: JSON.stringify({role: 'admin'}),
    });
    assert.equal(demoAdminRes.status, 200);
    const demoAdminSession = (await demoAdminRes.json()) as DemoSessionResponse;
    assert.ok(demoAdminSession.adminToken);

    // Also create a real problem in non-demo scope
    const realCreateRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Реальное обращение кампуса вне демо',
        description: 'Проверка изоляции реального контура и режима продакшена.',
        category: 'Безопасность общественной среды',
        latitude: 43.208,
        longitude: 76.6699,
      }),
    });
    assert.equal(realCreateRes.status, 201);
    const realProblem = (await realCreateRes.json()) as Problem;

    // Switch runtime into strict production mode
    process.env.NODE_ENV = 'production';
    delete process.env.ENABLE_DEMO_MODE;

    const cfgRes = await fetch(`${baseUrl}/api/config`);
    assert.equal(cfgRes.status, 200);
    const cfg = (await cfgRes.json()) as PublicCampusConfig;
    assert.equal(cfg.demoModeEnabled, false);

    // Demo session & reset endpoints must return 403 in production
    for (const role of ['user', 'admin']) {
      const res = await fetch(`${baseUrl}/api/demo/session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'QAMQOR',
        },
        body: JSON.stringify({role}),
      });
      assert.equal(res.status, 403);
    }

    const resetRes = await fetch(`${baseUrl}/api/demo/reset`, {
      method: 'POST',
      headers: {'X-Requested-With': 'QAMQOR'},
    });
    assert.equal(resetRes.status, 403);

    // Even a previously minted demo admin token must be rejected in production
    const adminStatsRes = await fetch(`${baseUrl}/api/admin/stats`, {
      headers: {
        Authorization: `Bearer ${demoAdminSession.adminToken}`,
        'X-Qamqor-Demo': '1',
      },
    });
    assert.equal(adminStatsRes.status, 403);

    // Even with X-Qamqor-Demo header, production serves only real is_demo = 0 records
    const publicRes = await fetch(`${baseUrl}/api/problems`, {
      headers: {'X-Qamqor-Demo': '1'},
    });
    assert.equal(publicRes.status, 200);
    const list = (await publicRes.json()) as Problem[];
    assert.equal(list.length, 1);
    assert.equal(list[0].id, realProblem.id);
  } finally {
    if (prevNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = prevNodeEnv;
    }
    if (prevDemoFlag === undefined) {
      delete process.env.ENABLE_DEMO_MODE;
    } else {
      process.env.ENABLE_DEMO_MODE = prevDemoFlag;
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
  }
});

test('Demo Mode User + Admin full scenarios, strict DB isolation, and Demo Reset', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevDemoFlag = process.env.ENABLE_DEMO_MODE;
  process.env.NODE_ENV = 'development';
  process.env.ENABLE_DEMO_MODE = 'true';

  const app = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // 1. Seed a real (non-demo) problem to confirm strict isolation
    const realCreateRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Рабочее обращение кампуса без демо-флага',
        description: 'Это обращение не должно попадать в демонстрационный поток или сбрасываться.',
        category: 'Освещение',
        latitude: 43.2084,
        longitude: 76.6701,
      }),
    });
    assert.equal(realCreateRes.status, 201);
    const realProblem = (await realCreateRes.json()) as Problem;

    // 2. Enter User Demo session (Scenario A)
    const userSessionRes = await fetch(`${baseUrl}/api/demo/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'QAMQOR',
      },
      body: JSON.stringify({role: 'user'}),
    });
    assert.equal(userSessionRes.status, 200);
    const userSession = (await userSessionRes.json()) as DemoSessionResponse;
    assert.equal(userSession.role, 'user');
    assert.ok(userSession.userToken);

    const demoUserHeaders = {
      'X-Qamqor-Demo': '1',
      'X-Qamqor-User-Token': userSession.userToken!,
      'X-Requested-With': 'QAMQOR',
    };

    // Demo problems contain rich seeded dataset (11 visible public records; 12th is 'Отклонено' visible in Admin/Insights), none of them the real problem
    const demoProblemsRes = await fetch(`${baseUrl}/api/problems`, {
      headers: demoUserHeaders,
    });
    assert.equal(demoProblemsRes.status, 200);
    const demoProblems = (await demoProblemsRes.json()) as Problem[];
    assert.equal(demoProblems.length, 11);
    assert.ok(!demoProblems.some((p) => p.id === realProblem.id));
    assert.ok(demoProblems.some((p) => p.photo_url === '/demo/broken-lamp.svg'));

    // Non-demo problems still contain only the single real problem
    const realListRes = await fetch(`${baseUrl}/api/problems`);
    assert.equal(realListRes.status, 200);
    const realList = (await realListRes.json()) as Problem[];
    assert.equal(realList.length, 1);
    assert.equal(realList[0].id, realProblem.id);

    // Insights in Demo Mode has sufficient resolution sample (>= 3 resolved)
    const demoInsightsRes = await fetch(`${baseUrl}/api/insights?period=all`, {
      headers: demoUserHeaders,
    });
    assert.equal(demoInsightsRes.status, 200);
    const demoInsights = (await demoInsightsRes.json()) as InsightsResponse;
    assert.equal(demoInsights.overview.totalProblems, 12);
    assert.equal(demoInsights.overview.sufficientResolutionSample, true);
    assert.ok(demoInsights.overview.avgResolutionHours !== null);

    // Profile in Demo Mode returns pre-attributed Student reports & notifications
    const demoProfileRes = await fetch(`${baseUrl}/api/profile/me`, {
      headers: demoUserHeaders,
    });
    assert.equal(demoProfileRes.status, 200);
    const demoProfile = (await demoProfileRes.json()) as UserProfileResponse;
    assert.ok(demoProfile.stats.discoveredProblems >= 3);
    assert.ok(demoProfile.myProblems.length >= 3);

    // AI duplicate analysis detects seeded lamp issue nearby
    const analyzeRes = await fetch(`${baseUrl}/api/ai/analyze`, {
      method: 'POST',
      headers: {
        ...demoUserHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Не работает фонарь перед главным крыльцом корпуса A',
        description: 'Вечером темно у центрального входа учебного корпуса A.',
        latitude: 43.20796,
        longitude: 76.66966,
      }),
    });
    assert.equal(analyzeRes.status, 200);
    const analyzed = (await analyzeRes.json()) as AiAnalyzeResponse;
    assert.ok(analyzed.similarProblems.length >= 1);

    // Submit a new Demo problem
    const createDemoRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {
        ...demoUserHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Сломана скамейка в студенческом сквере',
        description: 'Деревянная рейка на скамейке у фонтана откололась, нужна починка.',
        category: 'Инфраструктура',
        latitude: 43.2077,
        longitude: 76.6694,
      }),
    });
    assert.equal(createDemoRes.status, 201);
    const createdDemoProblem = (await createDemoRes.json()) as Problem;
    assert.equal(createdDemoProblem.status, 'Новое');

    // Confirm real list is still untouched (still 1)
    const realAfterUserCreate = (await (await fetch(`${baseUrl}/api/problems`)).json()) as Problem[];
    assert.equal(realAfterUserCreate.length, 1);

    // 3. Enter Admin Demo session (Scenario B)
    const adminSessionRes = await fetch(`${baseUrl}/api/demo/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'QAMQOR',
      },
      body: JSON.stringify({role: 'admin'}),
    });
    assert.equal(adminSessionRes.status, 200);
    const adminSession = (await adminSessionRes.json()) as DemoSessionResponse;
    assert.equal(adminSession.role, 'admin');
    assert.ok(adminSession.adminToken);

    // Demo Admin token WITHOUT X-Qamqor-Demo header must be rejected
    const missingHeaderRes = await fetch(`${baseUrl}/api/admin/stats`, {
      headers: {
        Authorization: `Bearer ${adminSession.adminToken}`,
      },
    });
    assert.equal(missingHeaderRes.status, 403);

    const demoAdminHeaders = {
      Authorization: `Bearer ${adminSession.adminToken}`,
      'X-Qamqor-Demo': '1',
    };

    // Demo Admin cannot access real staff accounts table
    const staffListRes = await fetch(`${baseUrl}/api/admin/staff`, {
      headers: demoAdminHeaders,
    });
    assert.equal(staffListRes.status, 403);

    // Admin stats reflect 13 demo problems (12 seeded + 1 created)
    const statsRes = await fetch(`${baseUrl}/api/admin/stats`, {
      headers: demoAdminHeaders,
    });
    assert.equal(statsRes.status, 200);
    const stats = (await statsRes.json()) as AdminStats;
    assert.equal(stats.total, 13);
    assert.ok((stats.pendingModeration ?? 0) >= 3);

    // Pending moderation queue filter returns Новое + На проверке items
    const queueRes = await fetch(`${baseUrl}/api/admin/problems?status=pending_queue`, {
      headers: demoAdminHeaders,
    });
    assert.equal(queueRes.status, 200);
    const queueProblems = (await queueRes.json()) as Problem[];
    assert.ok(queueProblems.some((p) => p.id === createdDemoProblem.id));
    assert.ok(queueProblems.every((p) => p.status === 'Новое' || p.status === 'На проверке'));

    // Admin detail + AI moderator assist
    const detailRes = await fetch(`${baseUrl}/api/admin/problems/demo-p-1-dup`, {
      headers: demoAdminHeaders,
    });
    assert.equal(detailRes.status, 200);
    const detail = (await detailRes.json()) as AdminProblemDetail;
    assert.ok(detail.potentialDuplicates.some((c) => c.problem.id === 'demo-p-1'));

    const aiAssistRes = await fetch(`${baseUrl}/api/admin/problems/demo-p-1-dup/ai-assist`, {
      method: 'POST',
      headers: demoAdminHeaders,
    });
    assert.equal(aiAssistRes.status, 200);
    const aiAssist = (await aiAssistRes.json()) as AiModeratorAssistResponse;
    assert.ok(aiAssist.summary.length > 5);
    assert.ok(aiAssist.recommendedNextStep.length > 5);

    // Approve newly created demo problem (Новое -> Подтверждено)
    const approveRes = await fetch(`${baseUrl}/api/admin/problems/${createdDemoProblem.id}`, {
      method: 'PATCH',
      headers: {
        ...demoAdminHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({status: 'Подтверждено'}),
    });
    assert.equal(approveRes.status, 200);
    const approved = (await approveRes.json()) as Problem;
    assert.equal(approved.status, 'Подтверждено');

    // Merge duplicate demo-p-1-dup -> demo-p-1 and then unmerge
    const mergeRes = await fetch(`${baseUrl}/api/admin/problems/demo-p-1-dup/merge`, {
      method: 'POST',
      headers: {
        ...demoAdminHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({targetProblemId: 'demo-p-1'}),
    });
    assert.equal(mergeRes.status, 200);

    const unmergeRes = await fetch(`${baseUrl}/api/admin/problems/demo-p-1-dup/unmerge`, {
      method: 'POST',
      headers: demoAdminHeaders,
    });
    assert.equal(unmergeRes.status, 200);

    // 4. Reset Demo Environment -> restores exact 12 seeded issues, leaves real issue intact
    const resetRes = await fetch(`${baseUrl}/api/demo/reset`, {
      method: 'POST',
      headers: {'X-Requested-With': 'QAMQOR'},
    });
    assert.equal(resetRes.status, 200);
    const resetData = (await resetRes.json()) as DemoResetResponse;
    assert.equal(resetData.reset, true);
    assert.equal(resetData.seededProblems, 12);

    const demoAfterReset = (await (
      await fetch(`${baseUrl}/api/problems`, {headers: demoUserHeaders})
    ).json()) as Problem[];
    assert.equal(demoAfterReset.length, 11);
    assert.ok(!demoAfterReset.some((p) => p.id === createdDemoProblem.id));

    const realAfterReset = (await (await fetch(`${baseUrl}/api/problems`)).json()) as Problem[];
    assert.equal(realAfterReset.length, 1);
    assert.equal(realAfterReset[0].id, realProblem.id);
  } finally {
    if (prevNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = prevNodeEnv;
    }
    if (prevDemoFlag === undefined) {
      delete process.env.ENABLE_DEMO_MODE;
    } else {
      process.env.ENABLE_DEMO_MODE = prevDemoFlag;
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
  }
});

test('AI-first simplified report flow: auto-synthesizes title, category, and structured description from freeform text', async () => {
  const app = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // 1. Create a problem with ONLY freeform description + coordinates (no manual title or category)
    const createRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        description: 'возле библиотеки уже несколько дней не работает фонарь',
        latitude: 43.2081,
        longitude: 76.6699,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as Problem;
    assert.equal(created.title, 'Не работает фонарь возле библиотеки');
    assert.equal(created.category, 'Освещение');
    assert.equal(created.status, 'Новое');

    // 2. /api/ai/analyze with ONLY description + nearby coords generates draft title/description/category and finds duplicate
    const analyzeRes = await fetch(`${baseUrl}/api/ai/analyze`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        description: 'возле библиотеки уже несколько дней не работает фонарь',
        latitude: 43.20812,
        longitude: 76.66992,
      }),
    });
    assert.equal(analyzeRes.status, 200);
    const analyzed = (await analyzeRes.json()) as AiAnalyzeResponse;
    assert.equal(analyzed.categorization.suggestedCategory, 'Освещение');
    assert.ok(analyzed.assistant?.generatedTitle && analyzed.assistant.generatedTitle.length >= 5);
    assert.ok(
      analyzed.assistant?.structuredDescription &&
        analyzed.assistant.structuredDescription.length >= 10,
    );
    assert.ok(analyzed.similarProblems.some((c) => c.problem.id === created.id));

    // 3. Attaching confirmation without manual category succeeds using target problem category
    const attachRes = await fetch(`${baseUrl}/api/problems/${created.id}/reports`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        description: 'Подтверждаю, вечером возле входа в библиотеку совсем темно.',
        latitude: 43.20812,
        longitude: 76.66992,
      }),
    });
    assert.equal(attachRes.status, 201);
    const attached = (await attachRes.json()) as {problem: Problem};
    assert.equal(attached.problem.report_count, 2);

    // 4. Short description (< 10 chars) and explicit invalid category are still rejected with 400
    const shortRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        description: 'темно',
        latitude: 43.2081,
        longitude: 76.6699,
      }),
    });
    assert.equal(shortRes.status, 400);

    const invalidCatRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        description: 'Не работает фонарь возле корпуса',
        category: 'Несуществующая категория',
        latitude: 43.2081,
        longitude: 76.6699,
      }),
    });
    assert.equal(invalidCatRes.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
  }
});

