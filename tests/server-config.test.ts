import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import {createApp} from '../server.ts';
import {closeDb} from '../server/db.ts';

test('GET /api/config returns valid campus coordinates and OSM tile URL', async () => {
  const app = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const configRes = await fetch(`${baseUrl}/api/config`);
    assert.equal(configRes.status, 200);
    const config = (await configRes.json()) as {
      campusName: string;
      centerLat: number;
      centerLng: number;
      defaultZoom: number;
      radiusMeters: number;
      tileUrl: string;
      maxUploadMb: number;
    };

    assert.ok(config.campusName.length >= 2);
    assert.ok(config.centerLat > 40 && config.centerLat < 50);
    assert.ok(config.centerLng > 70 && config.centerLng < 85);
    assert.ok(config.defaultZoom >= 10 && config.defaultZoom <= 20);
    assert.ok(config.radiusMeters >= 100);
    assert.ok(config.tileUrl.startsWith('https://'));
    assert.ok(config.tileUrl.includes('{z}/{x}/{y}'));
    assert.ok(config.maxUploadMb >= 1);

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as {
      status: string;
      problemsApiReady: boolean;
    };
    assert.equal(health.status, 'ok');
    assert.equal(health.problemsApiReady, true);
  } finally {
    server.close();
    closeDb();
  }
});
