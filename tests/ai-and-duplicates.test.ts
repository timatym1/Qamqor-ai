import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import {createApp} from '../server.ts';
import {
  findPotentialDuplicates,
  heuristicCategorize,
  suggestCategory,
} from '../server/ai.ts';
import {closeDb} from '../server/db.ts';
import type {
  AdminAuthResponse,
  AdminProblemDetail,
  AiAnalyzeResponse,
  Problem,
  ProblemReport,
  ProblemWithReports,
} from '../src/shared/types.ts';

function makeProblem(overrides: Partial<Problem>): Problem {
  return {
    id: 'p-1',
    title: 'Не горит фонарь у библиотеки',
    description: 'Фонарь отключён на дорожке перед входом в библиотеку.',
    category: 'Освещение',
    latitude: 43.2078,
    longitude: 76.6698,
    status: 'Новое',
    photo_url: null,
    report_count: 1,
    merged_into_id: null,
    is_hidden: false,
    created_at: '2026-11-30T10:00:00.000Z',
    updated_at: '2026-11-30T10:00:00.000Z',
    ...overrides,
  };
}

test('AI categorization: keyword confidence, low-confidence fallback to "Другое", and offline resilience', async () => {
  const lighting = heuristicCategorize(
    'Не горит уличный фонарь',
    'Светильник погас у входа в корпус, вечером очень темно.',
  );
  assert.equal(lighting.category, 'Освещение');
  assert.equal(lighting.confidence, 'high');

  const trash = heuristicCategorize(
    'Переполнена урна и мусор на газоне',
    'Контейнер не вывозится, отходы лежат вокруг.',
  );
  assert.equal(trash.category, 'Чистота / мусор');
  assert.equal(trash.confidence, 'high');

  const ambiguous = await suggestCategory(
    'Странная ситуация',
    'Возле здания что-то непонятное происходит, нужно посмотреть.',
    {disableRemoteAi: true},
  );
  assert.equal(ambiguous.suggestedCategory, 'Другое');
  assert.equal(ambiguous.confidence, 'low');
  assert.equal(ambiguous.aiAvailable, false);
});

test('Duplicate detection: obvious, paraphrased, nearby-different, far-apart, identical-far, and dismissed cases', async () => {
  const existingLamp = makeProblem({
    id: 'lamp-1',
    title: 'Не горит фонарь у библиотеки',
    description: 'Вечером темно возле входа в библиотеку, лампа не работает.',
    category: 'Освещение',
    latitude: 43.2078,
    longitude: 76.6698,
  });

  const existingBench = makeProblem({
    id: 'bench-1',
    title: 'Сломана скамейка у главного входа',
    description: 'Деревянная доска на лавочке треснула, сидеть неудобно.',
    category: 'Инфраструктура',
    latitude: 43.20785,
    longitude: 76.66985,
  });

  // 1. Obvious duplicate nearby (~12m)
  const obvious = await findPotentialDuplicates(
    {
      title: 'Не работает фонарь рядом с библиотекой',
      description: 'Возле входа в библиотеку не горит фонарь, темно.',
      category: 'Освещение',
      latitude: 43.20788,
      longitude: 76.6699,
    },
    [existingLamp, existingBench],
    {disableRemoteAi: true},
  );
  assert.equal(obvious.length, 1);
  assert.equal(obvious[0].problem.id, 'lamp-1');

  // 2. Different wording of the same problem nearby (~18m)
  const paraphrased = await findPotentialDuplicates(
    {
      title: 'Темно перед входом в читальный зал',
      description: 'Сломан уличный светильник на дорожке у библиотеки.',
      category: 'Освещение',
      latitude: 43.20792,
      longitude: 76.66995,
    },
    [existingLamp, existingBench],
    {disableRemoteAi: true},
  );
  assert.ok(paraphrased.some((item) => item.problem.id === 'lamp-1'));

  // 3. Nearby (~10m) but different physical problem (trash bin vs lamp/bench)
  const nearbyDifferent = await findPotentialDuplicates(
    {
      title: 'Переполнен мусорный контейнер',
      description: 'Возле корпуса переполнены урны, мусор рассыпан рядом.',
      category: 'Чистота / мусор',
      latitude: 43.20782,
      longitude: 76.66982,
    },
    [existingLamp, existingBench],
    {disableRemoteAi: true},
  );
  assert.equal(nearbyDifferent.length, 0);

  // 4. Identical text, but far away (~250m > 120m threshold) -> NOT duplicate
  const identicalFar = await findPotentialDuplicates(
    {
      title: 'Не горит фонарь у библиотеки',
      description: 'Вечером темно возле входа в библиотеку, лампа не работает.',
      category: 'Освещение',
      latitude: 43.2101,
      longitude: 76.6698,
    },
    [existingLamp],
    {disableRemoteAi: true},
  );
  assert.equal(identicalFar.length, 0);

  // 5. Dismissed pair excluded
  const dismissedResult = await findPotentialDuplicates(
    {
      title: 'Не горит фонарь у библиотеки',
      description: 'Вечером темно возле входа в библиотеку, лампа не работает.',
      category: 'Освещение',
      latitude: 43.20782,
      longitude: 76.66982,
      dismissedIds: new Set(['lamp-1']),
    },
    [existingLamp],
    {disableRemoteAi: true},
  );
  assert.equal(dismissedResult.length, 0);
});

test('API integration: /api/ai/analyze, report grouping, invalid coords, admin dismiss, merge & unmerge', async () => {
  const app = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // Create two problems: primary + duplicate
    const p1Res = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Разбита плитка у главного входа',
        description: 'На тротуаре перед главным крыльцом просела и шатается плитка.',
        category: 'Инфраструктура',
        latitude: 43.2078,
        longitude: 76.6698,
      }),
    });
    assert.equal(p1Res.status, 201);
    const p1 = (await p1Res.json()) as Problem;

    const p2Res = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Сломанная тротуарная плитка у крыльца',
        description: 'Дорожка перед главным входом повреждена, плитка болтается.',
        category: 'Инфраструктура',
        latitude: 43.20786,
        longitude: 76.66988,
      }),
    });
    assert.equal(p2Res.status, 201);
    const p2 = (await p2Res.json()) as Problem;

    // 1. Invalid coordinates on /api/ai/analyze -> 400
    const badAnalyze = await fetch(`${baseUrl}/api/ai/analyze`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Разбита плитка у входа',
        description: 'На дорожке перед корпусом сломана плитка.',
        latitude: 43.25,
        longitude: 76.9,
      }),
    });
    assert.equal(badAnalyze.status, 400);

    // 2. Valid /api/ai/analyze returns categorization + nearby similarProblems
    const analyzeRes = await fetch(`${baseUrl}/api/ai/analyze`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Повреждена плитка перед крыльцом',
        description: 'Около входа просела тротуарная плитка.',
        latitude: 43.20783,
        longitude: 76.66984,
      }),
    });
    assert.equal(analyzeRes.status, 200);
    const analyzeData = (await analyzeRes.json()) as AiAnalyzeResponse;
    assert.equal(analyzeData.categorization.suggestedCategory, 'Инфраструктура');
    assert.ok(analyzeData.similarProblems.some((c) => c.problem.id === p1.id));

    // 3. Attach confirming Report onto p1 without creating a duplicate marker
    const badAttach = await fetch(`${baseUrl}/api/problems/${p1.id}/reports`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        description: 'Подтверждаю проблему с плиткой у крыльца.',
        category: 'Инфраструктура',
        latitude: 43.3,
        longitude: 76.9,
      }),
    });
    assert.equal(badAttach.status, 400);

    const attachRes = await fetch(`${baseUrl}/api/problems/${p1.id}/reports`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        description: 'Подтверждаю, сегодня утром чуть не споткнулся о плитку.',
        category: 'Инфраструктура',
        latitude: 43.20782,
        longitude: 76.66982,
      }),
    });
    assert.equal(attachRes.status, 201);
    const attachData = (await attachRes.json()) as {
      problem: Problem;
      report: ProblemReport;
    };
    assert.equal(attachData.problem.report_count, 2);

    const detailPublic = (await (
      await fetch(`${baseUrl}/api/problems/${p1.id}`)
    ).json()) as ProblemWithReports;
    assert.equal(detailPublic.reports.length, 2);

    // 4. Bootstrap admin and inspect potential duplicates
    const bootRes = await fetch(`${baseUrl}/api/admin/auth/bootstrap`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({login: 'admin', password: 'StrongPassword123!'}),
    });
    assert.equal(bootRes.status, 201);
    const {token} = (await bootRes.json()) as AdminAuthResponse;

    const adminDetailRes = await fetch(`${baseUrl}/api/admin/problems/${p1.id}`, {
      headers: {Authorization: `Bearer ${token}`},
    });
    assert.equal(adminDetailRes.status, 200);
    const adminDetail = (await adminDetailRes.json()) as AdminProblemDetail;
    assert.ok(adminDetail.potentialDuplicates.some((d) => d.problem.id === p2.id));

    // 5. Merge p2 into p1 -> public map shows only p1 with report_count = 3
    const mergeRes = await fetch(`${baseUrl}/api/admin/problems/${p2.id}/merge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({targetProblemId: p1.id}),
    });
    assert.equal(mergeRes.status, 200);

    const publicMerged = (await (await fetch(`${baseUrl}/api/problems`)).json()) as Problem[];
    assert.equal(publicMerged.length, 1);
    assert.equal(publicMerged[0].report_count, 3);

    // 6. Unmerge p2 -> both p1 (report_count = 2) and p2 (report_count = 1) appear on map again
    const unmergeRes = await fetch(`${baseUrl}/api/admin/problems/${p2.id}/unmerge`, {
      method: 'POST',
      headers: {Authorization: `Bearer ${token}`},
    });
    assert.equal(unmergeRes.status, 200);

    const publicRestored = (await (await fetch(`${baseUrl}/api/problems`)).json()) as Problem[];
    assert.equal(publicRestored.length, 2);
    const restoredP1 = publicRestored.find((p) => p.id === p1.id);
    const restoredP2 = publicRestored.find((p) => p.id === p2.id);
    assert.equal(restoredP1?.report_count, 2);
    assert.equal(restoredP2?.report_count, 1);

    // 7. Dismiss duplicate pair (p1, p2) -> no longer flagged in admin potentialDuplicates
    const dismissRes = await fetch(`${baseUrl}/api/admin/duplicates/dismiss`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({problemAId: p1.id, problemBId: p2.id}),
    });
    assert.equal(dismissRes.status, 200);

    const afterDismissDetail = (await (
      await fetch(`${baseUrl}/api/admin/problems/${p1.id}`, {
        headers: {Authorization: `Bearer ${token}`},
      })
    ).json()) as AdminProblemDetail;
    assert.equal(
      afterDismissDetail.potentialDuplicates.some((d) => d.problem.id === p2.id),
      false,
    );
  } finally {
    server.close();
    closeDb();
  }
});
