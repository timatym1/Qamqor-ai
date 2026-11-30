import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import {createApp} from '../server.ts';
import {closeDb} from '../server/db.ts';
import {deleteUploadedPhoto} from '../server/upload.ts';
import type {
  AdminAuthResponse,
  AdminStats,
  Problem,
  ProblemWithReports,
} from '../src/shared/types.ts';

// Minimal valid 1x1 PNG binary buffer (passes magic-byte verification)
const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde,
]);

test('Full backend integration: CRUD, photo upload, validation, permissions, moderation, and duplicate merge', async () => {
  const app = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const uploadedUrls: string[] = [];

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // 1. Reject invalid problem input (short title, invalid category, out-of-campus coords)
    const badInputRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Шум',
        description: 'Слишком короткий тест',
        category: 'Несуществующая',
        latitude: 43.2078,
        longitude: 76.6698,
      }),
    });
    assert.equal(badInputRes.status, 400);

    const outOfCampusRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Проблема далеко от кампуса',
        description: 'Координаты находятся в центре города Алматы, а не в кампусе.',
        category: 'Освещение',
        latitude: 43.2389,
        longitude: 76.8897,
      }),
    });
    assert.equal(outOfCampusRes.status, 400);

    // 2. Reject spoofed image upload (text masquerading as PNG)
    const fakeForm = new FormData();
    fakeForm.append('title', 'Повреждённый фонарь у корпуса');
    fakeForm.append('description', 'Фонарь не горит возле северного входа в учебный корпус.');
    fakeForm.append('category', 'Освещение');
    fakeForm.append('latitude', '43.2079');
    fakeForm.append('longitude', '76.6699');
    fakeForm.append(
      'photo',
      new Blob(['<svg onload=alert(1)>'], {type: 'image/png'}),
      'evil.png',
    );
    const spoofedPhotoRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      body: fakeForm,
    });
    assert.equal(spoofedPhotoRes.status, 400);

    // 3. Create problem with valid multipart PNG upload
    const validForm = new FormData();
    validForm.append('title', 'Не работает фонарь на центральной аллее');
    validForm.append(
      'description',
      'Освещение отключено на участке между главным корпусом и библиотекой.',
    );
    validForm.append('category', 'Освещение');
    validForm.append('latitude', '43.2080');
    validForm.append('longitude', '76.6697');
    validForm.append('photo', new Blob([VALID_PNG_BYTES], {type: 'image/png'}), 'lamp.png');

    const createPhotoRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      body: validForm,
    });
    assert.equal(createPhotoRes.status, 201);
    const primaryProblem = (await createPhotoRes.json()) as Problem;
    assert.equal(primaryProblem.status, 'Новое');
    assert.equal(primaryProblem.report_count, 1);
    assert.ok(primaryProblem.photo_url?.startsWith('/uploads/'));
    if (primaryProblem.photo_url) {
      uploadedUrls.push(primaryProblem.photo_url);
    }

    // Verify uploaded file is served safely
    const imageFetch = await fetch(`${baseUrl}${primaryProblem.photo_url}`);
    assert.equal(imageFetch.status, 200);
    assert.equal(imageFetch.headers.get('x-content-type-options'), 'nosniff');

    // 4. Create second duplicate problem via JSON
    const createDupRes = await fetch(`${baseUrl}/api/problems`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: 'Темно у библиотеки вечером',
        description: 'На дорожке рядом с библиотекой не горит уличный светильник.',
        category: 'Другое',
        latitude: 43.20805,
        longitude: 76.66975,
      }),
    });
    assert.equal(createDupRes.status, 201);
    const duplicateProblem = (await createDupRes.json()) as Problem;

    // 5. Public read & filtering
    const listRes = await fetch(`${baseUrl}/api/problems?category=${encodeURIComponent('Освещение')}`);
    assert.equal(listRes.status, 200);
    const listData = (await listRes.json()) as Problem[];
    assert.equal(listData.length, 1);
    assert.equal(listData[0].id, primaryProblem.id);

    const detailRes = await fetch(`${baseUrl}/api/problems/${primaryProblem.id}`);
    assert.equal(detailRes.status, 200);
    const detailData = (await detailRes.json()) as ProblemWithReports;
    assert.equal(detailData.reports.length, 1);

    // 6. Protected admin routes must reject unauthenticated & tampered requests
    const unauthStats = await fetch(`${baseUrl}/api/admin/stats`);
    assert.equal(unauthStats.status, 401);

    const badTokenPatch = await fetch(`${baseUrl}/api/admin/problems/${primaryProblem.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid.token',
      },
      body: JSON.stringify({status: 'Подтверждено'}),
    });
    assert.equal(badTokenPatch.status, 401);

    // 7. Admin first-run bootstrap + lock + login
    const bootstrapRes = await fetch(`${baseUrl}/api/admin/auth/bootstrap`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({login: 'campus_admin', password: 'StrongPassword123!'}),
    });
    assert.equal(bootstrapRes.status, 201);
    const bootstrapData = (await bootstrapRes.json()) as AdminAuthResponse;
    assert.ok(bootstrapData.token.length > 20);

    // Second bootstrap must fail with 409
    const secondBootstrap = await fetch(`${baseUrl}/api/admin/auth/bootstrap`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({login: 'attacker', password: 'StrongPassword123!'}),
    });
    assert.equal(secondBootstrap.status, 409);

    // Wrong password rejected
    const wrongLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({login: 'campus_admin', password: 'WrongPassword'}),
    });
    assert.equal(wrongLogin.status, 401);

    // Valid login succeeds
    const validLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({login: 'campus_admin', password: 'StrongPassword123!'}),
    });
    assert.equal(validLogin.status, 200);
    const {token} = (await validLogin.json()) as AdminAuthResponse;

    // 8. Enforce allowed status transitions (Новое -> Решено directly is forbidden)
    const invalidTransition = await fetch(
      `${baseUrl}/api/admin/problems/${primaryProblem.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({status: 'Решено'}),
      },
    );
    assert.equal(invalidTransition.status, 400);

    // Allowed transition: Новое -> Подтверждено
    const confirmRes = await fetch(
      `${baseUrl}/api/admin/problems/${primaryProblem.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({status: 'Подтверждено'}),
      },
    );
    assert.equal(confirmRes.status, 200);
    const confirmed = (await confirmRes.json()) as Problem;
    assert.equal(confirmed.status, 'Подтверждено');

    // 9. Merge duplicate problem into primaryProblem
    const mergeRes = await fetch(
      `${baseUrl}/api/admin/problems/${duplicateProblem.id}/merge`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({targetProblemId: primaryProblem.id}),
      },
    );
    assert.equal(mergeRes.status, 200);
    const mergeData = (await mergeRes.json()) as {
      mergedSourceId: string;
      targetProblem: Problem;
    };
    assert.equal(mergeData.targetProblem.report_count, 2);

    // Merged duplicate must no longer appear on public map
    const publicAfterMerge = (await (
      await fetch(`${baseUrl}/api/problems`)
    ).json()) as Problem[];
    assert.equal(publicAfterMerge.length, 1);
    assert.equal(publicAfterMerge[0].report_count, 2);

    // 10. Hide primary problem and verify stats & public map
    const hideRes = await fetch(
      `${baseUrl}/api/admin/problems/${primaryProblem.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({is_hidden: true}),
      },
    );
    assert.equal(hideRes.status, 200);

    const publicAfterHide = (await (
      await fetch(`${baseUrl}/api/problems`)
    ).json()) as Problem[];
    assert.equal(publicAfterHide.length, 0);

    const statsRes = await fetch(`${baseUrl}/api/admin/stats`, {
      headers: {Authorization: `Bearer ${token}`},
    });
    assert.equal(statsRes.status, 200);
    const stats = (await statsRes.json()) as AdminStats;
    assert.equal(stats.total, 1);
    assert.equal(stats.confirmed, 1);
    assert.equal(stats.hidden, 1);
  } finally {
    for (const url of uploadedUrls) {
      deleteUploadedPhoto(url);
    }
    server.close();
    closeDb();
  }
});
