import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import {createApp} from '../server.ts';
import {findPotentialDuplicates} from '../server/ai.ts';
import {closeDb} from '../server/db.ts';
import type {
  AdminAuthResponse,
  AdminProblemDetail,
  AdminStats,
  Problem,
} from '../src/shared/types.ts';

test('Audit regression: resolved problems are excluded from duplicate suggestions', async () => {
  const resolvedLamp: Problem = {
    id: 'resolved-1',
    title: 'Не горит фонарь у главного входа',
    description: 'Светильник возле входа отключён вечером.',
    category: 'Освещение',
    latitude: 43.2078,
    longitude: 76.6698,
    status: 'Решено',
    photo_url: null,
    report_count: 2,
    merged_into_id: null,
    is_hidden: false,
    created_at: '2026-11-20T10:00:00.000Z',
    updated_at: '2026-11-21T10:00:00.000Z',
  };

  const results = await findPotentialDuplicates(
    {
      title: 'Не горит фонарь у главного входа',
      description: 'Снова отключён светильник возле входа.',
      category: 'Освещение',
      latitude: 43.20781,
      longitude: 76.66981,
    },
    [resolvedLamp],
    {disableRemoteAi: true},
  );

  assert.equal(results.length, 0);
});

test('Audit regression: empty DB, unauthorized admin endpoints, upload path confinement, and nested merge flattening', async () => {
  const app = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // 1. Empty DB check
    const emptyList = await fetch(`${baseUrl}/api/problems`);
    assert.equal(emptyList.status, 200);
    assert.deepEqual(await emptyList.json(), []);

    // 2. Protected routes must reject unauthenticated requests
    const unauthDismiss = await fetch(`${baseUrl}/api/admin/duplicates/dismiss`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({problemAId: 'a', problemBId: 'b'}),
    });
    assert.equal(unauthDismiss.status, 401);

    const unauthUnmerge = await fetch(`${baseUrl}/api/admin/problems/a/unmerge`, {
      method: 'POST',
    });
    assert.equal(unauthUnmerge.status, 401);

    // 3. Path traversal / non-image extension blocked on /uploads/:filename
    const badUploadName = await fetch(`${baseUrl}/uploads/evil.svg`);
    assert.equal(badUploadName.status, 400);

    // 4. Nested merge flattening (C -> B, then B -> A => C.merged_into_id === A)
    const createProblem = async (title: string): Promise<Problem> => {
      const res = await fetch(`${baseUrl}/api/problems`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          title,
          description: `${title} — подробное описание проблемы на кампусе.`,
          category: 'Инфраструктура',
          latitude: 43.2078,
          longitude: 76.6698,
        }),
      });
      assert.equal(res.status, 201);
      return (await res.json()) as Problem;
    };

    const pA = await createProblem('Проблема А на крыльце');
    const pB = await createProblem('Проблема Б на крыльце');
    const pC = await createProblem('Проблема В на крыльце');

    const boot = await fetch(`${baseUrl}/api/admin/auth/bootstrap`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({login: 'admin', password: 'StrongPassword123!'}),
    });
    assert.equal(boot.status, 201);
    const {token} = (await boot.json()) as AdminAuthResponse;

    // Empty/non-empty stats sanity
    const statsRes = await fetch(`${baseUrl}/api/admin/stats`, {
      headers: {Authorization: `Bearer ${token}`},
    });
    assert.equal(statsRes.status, 200);
    const stats = (await statsRes.json()) as AdminStats;
    assert.equal(stats.total, 3);

    // Merge C -> B
    const mergeCB = await fetch(`${baseUrl}/api/admin/problems/${pC.id}/merge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({targetProblemId: pB.id}),
    });
    assert.equal(mergeCB.status, 200);

    // Merge B -> A
    const mergeBA = await fetch(`${baseUrl}/api/admin/problems/${pB.id}/merge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({targetProblemId: pA.id}),
    });
    assert.equal(mergeBA.status, 200);

    const detailA = (await (
      await fetch(`${baseUrl}/api/admin/problems/${pA.id}`, {
        headers: {Authorization: `Bearer ${token}`},
      })
    ).json()) as AdminProblemDetail;

    assert.equal(detailA.problem.report_count, 3);
    assert.equal(detailA.mergedChildren.length, 2);
    assert.ok(detailA.mergedChildren.some((c) => c.id === pB.id));
    assert.ok(detailA.mergedChildren.some((c) => c.id === pC.id));
  } finally {
    server.close();
    closeDb();
  }
});
