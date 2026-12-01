import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import {createApp} from '../server.ts';
import {closeDb} from '../server/db.ts';
import type {
  AdminAuthResponse,
  AiAnalyzeResponse,
  AiCampusInsightsResponse,
  AiModeratorAssistResponse,
  InsightsResponse,
  Problem,
  ProblemWithReports,
  StaffMember,
  UserProfile,
  UserProfileResponse,
} from '../src/shared/types.ts';

test('User profile isolation, CSRF origin protection, real contribution stats, and problem_events timeline', async () => {
  const app = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // 1. Two distinct users receive separate anonymous campus identities
    const p1Res = await fetch(`${baseUrl}/api/profile/me`);
    assert.equal(p1Res.status, 200);
    const user1Data = (await p1Res.json()) as UserProfileResponse & {userToken: string};
    assert.ok(user1Data.user.id.length > 10);
    assert.ok(user1Data.user.display_name.startsWith('Студент #'));
    assert.equal(user1Data.user.anonymous_mode, true);
    assert.equal(user1Data.user.preferred_language, 'ru');

    const p2Res = await fetch(`${baseUrl}/api/profile/me`);
    assert.equal(p2Res.status, 200);
    const user2Data = (await p2Res.json()) as UserProfileResponse & {userToken: string};
    assert.notEqual(user1Data.user.id, user2Data.user.id);

    // 2. Cross-origin PATCH without custom header must be rejected with 403
    const crossOriginPatch = await fetch(`${baseUrl}/api/profile/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil-site.example',
        'X-Qamqor-User-Token': user1Data.userToken,
      },
      body: JSON.stringify({anonymous_mode: false, display_name: 'Hacker'}),
    });
    assert.equal(crossOriginPatch.status, 403);

    // 3. Valid PATCH with custom header updates display name & language
    const validPatch = await fetch(`${baseUrl}/api/profile/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'QAMQOR',
        'X-Qamqor-User-Token': user1Data.userToken,
      },
      body: JSON.stringify({
        anonymous_mode: false,
        display_name: 'Campus Observer',
        preferred_language: 'en',
      }),
    });
    assert.equal(validPatch.status, 200);
    const updatedUser1 = (await validPatch.json()) as UserProfile;
    assert.equal(updatedUser1.anonymous_mode, false);
    assert.equal(updatedUser1.display_name, 'Campus Observer');
    assert.equal(updatedUser1.preferred_language, 'en');

    // 4. User 1 submits a safety issue -> attributed only to User 1, with high priority + created event
    const createRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Qamqor-User-Token': user1Data.userToken,
      },
      body: JSON.stringify({
        title: 'Оголённый провод возле главного входа в общежитие',
        description:
          'Около ступеней у центрального входа висит повреждённый кабель с искрами, опасный участок.',
        category: 'Безопасность общественной среды',
        latitude: 43.2079,
        longitude: 76.6697,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdProblem = (await createRes.json()) as Problem;
    assert.equal(createdProblem.priority_level, 'high');
    assert.ok((createdProblem.priority_reasons?.length ?? 0) >= 1);

    // Verify User 1 sees the issue in profile, User 2 does not
    const u1After = (await (
      await fetch(`${baseUrl}/api/profile/me`, {
        headers: {'X-Qamqor-User-Token': user1Data.userToken},
      })
    ).json()) as UserProfileResponse;
    assert.equal(u1After.stats.submittedReports, 1);
    assert.equal(u1After.stats.discoveredProblems, 1);
    assert.equal(u1After.myProblems.length, 1);
    assert.equal(u1After.activity.length, 1);
    assert.equal(u1After.activity[0].event_type, 'created');

    const u2After = (await (
      await fetch(`${baseUrl}/api/profile/me`, {
        headers: {'X-Qamqor-User-Token': user2Data.userToken},
      })
    ).json()) as UserProfileResponse;
    assert.equal(u2After.stats.submittedReports, 0);
    assert.equal(u2After.myProblems.length, 0);

    // Verify problem detail includes events timeline
    const detailRes = await fetch(`${baseUrl}/api/problems/${createdProblem.id}`);
    assert.equal(detailRes.status, 200);
    const detail = (await detailRes.json()) as ProblemWithReports;
    assert.equal(detail.events?.length, 1);
    assert.equal(detail.events?.[0].event_type, 'created');
  } finally {
    server.close();
    closeDb();
  }
});

test('RBAC (admin vs moderator), Insights analytics, AI Smart Report Assistant, and AI sample sufficiency', async () => {
  const app = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // 1. Bootstrap first admin
    const bootRes = await fetch(`${baseUrl}/api/admin/auth/bootstrap`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({login: 'root_admin', password: 'StrongPassword123!'}),
    });
    assert.equal(bootRes.status, 201);
    const adminAuth = (await bootRes.json()) as AdminAuthResponse;
    assert.equal(adminAuth.admin.role, 'admin');

    // 2. Admin creates a moderator account
    const createModRes = await fetch(`${baseUrl}/api/admin/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAuth.token}`,
      },
      body: JSON.stringify({
        login: 'campus_mod',
        password: 'ModPassword123!',
        role: 'moderator',
      }),
    });
    assert.equal(createModRes.status, 201);
    const createdMod = (await createModRes.json()) as StaffMember;
    assert.equal(createdMod.role, 'moderator');

    // 3. Moderator logs in and is blocked from /api/admin/staff (403 Forbidden)
    const modLoginRes = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({login: 'campus_mod', password: 'ModPassword123!'}),
    });
    assert.equal(modLoginRes.status, 200);
    const modAuth = (await modLoginRes.json()) as AdminAuthResponse;
    assert.equal(modAuth.admin.role, 'moderator');

    const modStaffListRes = await fetch(`${baseUrl}/api/admin/staff`, {
      headers: {Authorization: `Bearer ${modAuth.token}`},
    });
    assert.equal(modStaffListRes.status, 403);

    // 4. Create 2 problems first -> AI Campus Insights must honestly note insufficient sample (< 3)
    const seedPayloads = [
      {
        title: 'Не горит фонарь у корпуса B',
        description: 'Вечером у входа в корпус B полностью погасло освещение.',
        category: 'Освещение',
        latitude: 43.2079,
        longitude: 76.6697,
      },
      {
        title: 'Просела брусчатка возле библиотеки',
        description: 'На дорожке перед библиотекой образовалась яма из-за просевшей плитки.',
        category: 'Инфраструктура',
        latitude: 43.2082,
        longitude: 76.6701,
      },
    ];

    const createdIds: string[] = [];
    for (const p of seedPayloads) {
      const r = await fetch(`${baseUrl}/api/problems`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(p),
      });
      assert.equal(r.status, 201);
      const data = (await r.json()) as Problem;
      createdIds.push(data.id);
    }

    const lowSampleAiRes = await fetch(`${baseUrl}/api/ai/insights`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({period: '30d'}),
    });
    assert.equal(lowSampleAiRes.status, 200);
    const lowSampleAi = (await lowSampleAiRes.json()) as AiCampusInsightsResponse;
    assert.equal(lowSampleAi.sufficientData, false);
    assert.equal(lowSampleAi.sampleSize, 2);

    // 5. Add a 3rd problem and let moderator transition problem #1 to Подтверждено -> Решено
    const thirdRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Переполнены урны у остановки',
        description: 'Возле северного выхода у остановки переполнены все мусорные урны.',
        category: 'Чистота / мусор',
        latitude: 43.2085,
        longitude: 76.6692,
      }),
    });
    assert.equal(thirdRes.status, 201);

    // Moderator can use AI Moderator Assistant
    const aiAssistRes = await fetch(
      `${baseUrl}/api/admin/problems/${createdIds[0]}/ai-assist`,
      {
        method: 'POST',
        headers: {Authorization: `Bearer ${modAuth.token}`},
      },
    );
    assert.equal(aiAssistRes.status, 200);
    const aiAssist = (await aiAssistRes.json()) as AiModeratorAssistResponse;
    assert.ok(aiAssist.summary.length > 5);
    assert.ok(aiAssist.recommendedNextStep.length > 5);

    // Moderator advances status to Подтверждено then Решено
    const confirmRes = await fetch(`${baseUrl}/api/admin/problems/${createdIds[0]}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${modAuth.token}`,
      },
      body: JSON.stringify({status: 'Подтверждено'}),
    });
    assert.equal(confirmRes.status, 200);

    const resolveRes = await fetch(`${baseUrl}/api/admin/problems/${createdIds[0]}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${modAuth.token}`,
      },
      body: JSON.stringify({status: 'Решено'}),
    });
    assert.equal(resolveRes.status, 200);
    const resolvedProblem = (await resolveRes.json()) as Problem;
    assert.ok(resolvedProblem.resolved_at);

    // 6. Insights endpoint returns real aggregates, hotspots, and sufficient AI insights (>= 3)
    const insightsRes = await fetch(`${baseUrl}/api/insights?period=30d`);
    assert.equal(insightsRes.status, 200);
    const insights = (await insightsRes.json()) as InsightsResponse;
    assert.equal(insights.overview.totalProblems, 3);
    assert.equal(insights.overview.resolvedProblems, 1);
    assert.equal(insights.overview.sufficientResolutionSample, false); // needs >= 2 resolved
    assert.ok(insights.hotspots.length >= 1);

    const goodSampleAiRes = await fetch(`${baseUrl}/api/ai/insights`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({period: '30d'}),
    });
    assert.equal(goodSampleAiRes.status, 200);
    const goodSampleAi = (await goodSampleAiRes.json()) as AiCampusInsightsResponse;
    assert.equal(goodSampleAi.sufficientData, true);
    assert.ok(goodSampleAi.insights.length >= 1);

    // 7. /api/ai/analyze returns smart assistant details + priority
    const analyzeRes = await fetch(`${baseUrl}/api/ai/analyze`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Сломан фонарь у общежития',
        description: 'Очень темно вечером перед входом в общежитие.',
        latitude: 43.2079,
        longitude: 76.6697,
      }),
    });
    assert.equal(analyzeRes.status, 200);
    const analyze = (await analyzeRes.json()) as AiAnalyzeResponse;
    assert.equal(analyze.categorization.suggestedCategory, 'Освещение');
    assert.ok(analyze.assistant);
    assert.ok(analyze.assistant.summary.length > 5);
    assert.ok(analyze.assistant.priorityReasons.length >= 1);
  } finally {
    server.close();
    closeDb();
  }
});
